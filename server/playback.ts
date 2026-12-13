import { searchYouTubeMusic } from "./youtube.ts";
import type { Express } from "express";
import {
  createWriteStream,
  mkdirSync,
  rmSync,
  openSync,
  readSync,
  closeSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { playbackWrites as schema } from "./playback-schema.ts";
import { resolveMedia, type Item } from "../shared/playback.ts";
import type { CharacterEngine, EventInput } from "./engine.ts";
import { ApiError, models, type Gateway } from "./gateway.ts";
import { OnlineSearch } from "./search.ts";
import { choice, keyword } from "./discovery.ts";
import { pair } from "./rhythm.ts";
import { transcribeSegment, binary } from "./media.ts";

export function installPlayback(
  app: Express,
  e: CharacterEngine,
  g: Gateway,
  dir: string,
  online = new OnlineSearch(),
) {
  const db = e.db,
    folder = resolve(dir, "media");
  mkdirSync(folder, { recursive: true });
  const get = (id: string) => {
    const row = db.prepare("select * from media_items where id=?").get(id);
    if (!row) throw new ApiError(404, "NOT_FOUND");
    return row as unknown as Item;
  };
  function add(
    kind: string,
    title: string,
    url: string,
    actor: string,
    source: Pick<Item, "mode" | "video" | "playlist">,
    id: string = randomUUID(),
    mime: string | null = null,
  ) {
    db.prepare(
      "insert into media_items(id,kind,title,url,mode,video,playlist,actor,created,mime) values(?,?,?,?,?,?,?,?,?,?) on conflict(kind,url) do nothing",
    ).run(
      id,
      kind,
      title,
      url,
      source.mode,
      source.video,
      source.playlist,
      actor,
      Date.now(),
      mime,
    );
    return db
      .prepare("select * from media_items where kind=? and url=?")
      .get(kind, url)!;
  }
  const event = (content: string, actor = "user"): EventInput => ({
    content,
    actor,
    scope: "private",
    source: "media",
  });
  app.get("/api/media/library", (_, res) =>
    res.json({
      items: db
        .prepare("select * from media_items order by created desc")
        .all(),
      notes: db
        .prepare(
          "select n.*,e.actor,e.content,e.created from media_notes n join events e using(id) order by e.created",
        )
        .all(),
      history: db
        .prepare(
          "select h.*,e.created from media_history h join events e using(id) order by e.created desc limit 200",
        )
        .all(),
    }),
  );
  app.post("/api/media/resolve", (req, res) =>
    res.json(resolveMedia(schema["media/resolve"].parse(req.body).url)),
  );
  app.post("/api/media/add", (req, res) => {
    const { kind, title, url } = schema["media/add"].parse(req.body);
    const u = new URL(url);
    res.json(
      add(
        kind,
        title || u.hostname + u.pathname,
        url,
        "user",
        resolveMedia(url),
      ),
    );
  });
  app.post("/api/media/search", async (req, res) => {
    const { query } = schema["media/search"].parse(req.body);
    const key = process.env.YOUTUBE_DATA_API_KEY;
    res.json(
      key
        ? { source: "YouTube", items: await searchYouTubeMusic(query, key) }
        : {
            source: "Apple Music 日本區",
            items: await online.search({ source: "music", query, limit: 8 }),
          },
    );
  });
  app.post("/api/media/favorite", (req, res) => {
    const { id, saved } = schema["media/favorite"].parse(req.body);
    get(id);
    db.prepare("update media_items set saved=? where id=?").run(
      Number(saved),
      id,
    );
    res.json({});
  });
  app.post("/api/media/progress", (req, res) => {
    const { id, session, seconds, track } = schema["media/progress"].parse(
      req.body,
    );
    const item = get(id);
    e.atomic(() => {
      const existing = db
        .prepare("select item from media_history where id=?")
        .get(session);
      if (existing && existing.item !== id)
        throw new ApiError(409, "SESSION_CONFLICT");
      if (!existing) {
        const activity = event(
          "一起" +
            (item.kind === "music" ? "聽" : "睇") +
            "《" +
            item.title +
            "》",
        );
        const now = Date.now();
        db.prepare("insert into events values(?,?,?,?,?,?,?)").run(
          session,
          activity.actor,
          activity.source,
          activity.scope,
          activity.content,
          now,
          now,
        );
        db.prepare("insert into media_history values(?,?,?,?)").run(
          session,
          id,
          seconds,
          track,
        );
        e.memory.add(activity, session, "共同娛樂", 6);
      } else
        db.prepare("update media_history set seconds=?,track=? where id=?").run(
          seconds,
          track,
          session,
        );
      db.prepare(
        "update media_items set seconds=?,track=?,played=? where id=?",
      ).run(seconds, track, Date.now(), id);
    });
    res.json({});
  });
  app.post("/api/media/upload", async (req, res) => {
    const title = z.string().trim().min(1).max(200).parse(req.query.title);
    const limit = 2 * 1024 ** 3,
      id = randomUUID(),
      path = join(folder, id);
    let size = 0;
    if (Number(req.headers["content-length"]) > limit)
      throw new ApiError(413, "TOO_LARGE");
    try {
      await pipeline(
        req,
        new Transform({
          transform(chunk, _, cb) {
            size += chunk.length;
            cb(size > limit ? new ApiError(413, "TOO_LARGE") : null, chunk);
          },
        }),
        createWriteStream(path, { flags: "wx" }),
      );
      const header = Buffer.alloc(16),
        fd = openSync(path, "r");
      try {
        readSync(fd, header);
      } finally {
        closeSync(fd);
      }
      const mime =
        header.toString("ascii", 4, 8) === "ftyp" ||
        ["moov", "mdat", "wide"].includes(header.toString("ascii", 4, 8))
          ? /\.mov$/i.test(title)
            ? "video/quicktime"
            : "video/mp4"
          : header.readUInt32BE(0) === 0x1a45dfa3
            ? "video/webm"
            : "";
      if (!mime) throw new ApiError(415, "INVALID_VIDEO");
      res.json(
        add(
          "video",
          title,
          "/api/v1/media/file/" + id,
          "user",
          { mode: "upload", video: "", playlist: "" },
          id,
          mime,
        ),
      );
    } catch (err) {
      rmSync(path, { force: true });
      throw err;
    }
  });
  app.get("/api/media/file/:id", (req, res) => {
    const id = z.uuid().parse(req.params.id),
      item = get(id);
    if (item.mode !== "upload") throw new ApiError(404, "NOT_FOUND");
    const { mime } = db
      .prepare("select mime from media_items where id=?")
      .get(id)!;
    res.type(String(mime)).sendFile(join(folder, id));
  });
  const busy = new Set<string>();
  app.post("/api/media/recommend", async (req, res) => {
    schema["media/recommend"].parse(req.body);
    const model = models.parse(e.get("model"));
    if (model.startsWith("mock")) throw new ApiError(409, "DISCOVERY_MODEL");
    if (busy.has("music")) throw new ApiError(409, "BUSY");
    busy.add("music");
    try {
      const past = db
        .prepare(
          "select title,actor,saved from media_items where kind='music' order by created desc limit 12",
        )
        .all();
      const { query } = z.object({ query: keyword }).parse(
        await g.media(
          model,
          '依你自己的音樂好奇心和過往選曲，選一個公開歌曲搜尋詞。不可傳私人資料。輸出 JSON {"query":"搜尋詞"}',
          {
            最近選曲: past,
            選曲回憶: e.memory
              .retrieve("hinata", "private", "翔陽的選曲")
              .filter((m) => m.kind === "翔陽的選曲")
              .map((m) => m.content),
          },
        ),
      );
      const articles = (
        await online.search({ source: "music", query, limit: 8 })
      ).filter(
        (a) =>
          !db
            .prepare("select 1 from media_items where kind='music' and url=?")
            .get(a.url),
      );
      if (!articles.length) throw new ApiError(404, "NO_RESULTS");
      const pick = await g.explore(model, choice, { query, articles }, true);
      if (pick.pick === null || !articles[pick.pick])
        throw new ApiError(404, "NO_RESULTS");
      const a = articles[pick.pick];
      const out = e.atomic(() => {
        const item = add(
          "music",
          a.title + " · " + a.snippet.split(" · ")[0],
          a.url,
          "hinata",
          resolveMedia(a.url),
        );
        const act = event("我想推薦《" + a.title + "》：" + pick.zh, "hinata"),
          id = e.memory.record(act);
        e.memory.add(act, id, "翔陽的選曲", 6);
        db.prepare("insert into media_notes values(?,?,?,?,?)").run(
          e.memory.record(event(pick.ja, "hinata")),
          item.id,
          0,
          0,
          pick.zh,
        );
        return item;
      });
      res.json(out);
    } finally {
      busy.delete("music");
    }
  });
  app.post("/api/media/react", async (req, res) => {
    const {
      id,
      seconds,
      track,
      text,
      scene,
      subtitle,
      frame,
      audio,
      authorized,
      automatic,
      preview,
    } = schema["media/react"].parse(req.body);
    const item = get(id),
      model = models.parse(e.get("model"));
    if (automatic && !preview) {
      if (
        seconds < 15 ||
        Date.now() - Number(e.get("mediaRemark:" + id)) < 90000
      ) {
        res.json({ quiet: true, reason: "cooldown" });
        return;
      }
      e.set("mediaRemark:" + id, String(Date.now()));
    }
    if (preview) {
      if (!automatic) throw new ApiError(400, "INVALID_INPUT");
      if (Date.now() - Number(e.get("mediaPreview:" + id)) < 30000) {
        res.json({ quiet: true, reason: "cooldown" });
        return;
      }
      e.set("mediaPreview:" + id, String(Date.now()));
    }
    if ((frame || audio || subtitle) && (!authorized || item.mode !== "upload"))
      throw new ApiError(403, "PERCEPTION_DISABLED");
    if (frame) {
      binary({ kind: "image", vision: true, data: frame });
      if (model !== "qwen3.7-plus") throw new ApiError(409, "VISION_MODEL");
    }
    if (busy.has(id)) throw new ApiError(409, "BUSY");
    busy.add(id);
    try {
      const speech =
        audio && seconds >= 1
          ? await transcribeSegment(join(folder, id), seconds)
          : undefined;
      const history = db
        .prepare(
          "select actor,content from media_notes join events using(id) where item=? and track=? and seconds<=? order by created desc limit 4",
        )
        .all(id, track, seconds)
        .reverse();
      const result = model.startsWith("mock")
        ? {
            ja: "『" + item.title + "』、ここで少し話そうか。",
            zh: "《" + item.title + "》，我哋喺呢度傾兩句吖。",
          }
        : z.union([pair, z.object({ quiet: z.literal(true) })]).parse(
            await g.media(
              model,
              '你同朋友一齊觀看或聆聽。只根據實際提供嘅字幕、轉寫、畫面、朋友描述或對話回應。朋友提供嘅描述要當作朋友所講，唔好扮自己看到或聽到。若只有標題同時間，你唔知道影片對白、情節或歌曲聲音；可從共同陪伴、自己生活或已知記憶自然講一句，否則回 {"quiet":true}。避免重複講標題、問泛泛問題或劇透。朋友開口時請回答。輸出 JSON {"ja":"日文","zh":"繁中"}。',
              {
                自動反應: automatic,
                資料來源:
                  frame || subtitle || speech
                    ? "已授權感知資料"
                    : scene
                      ? "朋友提供的片段描述"
                      : "只有標題及播放位置，未感知影片內容",
                標題: item.title,
                秒數: seconds,
                朋友留言: text,
                朋友提供的片段描述: scene,
                已播放字幕: subtitle,
                剛才轉寫: speech,
                剛才交流: history,
                相關記憶: e.memory
                  .retrieve("hinata", "private", item.title + " " + text)
                  .map((m) => m.content),
              },
              frame,
            ),
          );
      if ("quiet" in result) {
        if (automatic) {
          res.json({ quiet: true, reason: "chose_quiet" });
          return;
        }
        throw new ApiError(502, "INVALID_TRANSLATION");
      }
      e.atomic(() => {
        if (text) {
          const act = event(text),
            note = e.memory.record(act);
          db.prepare("insert into media_notes values(?,?,?,?,?)").run(
            note,
            id,
            seconds,
            track,
            "",
          );
          const experience = event(
            "一齊" +
              (item.kind === "music" ? "聽" : "睇") +
              "《" +
              item.title +
              "》時，我話：「" +
              text +
              "」",
          );
          e.memory.add(experience, note, "娛樂對話", 7);
        }
        const note = e.memory.record(event(result.ja, "hinata"));
        db.prepare("insert into media_notes values(?,?,?,?,?)").run(
          note,
          id,
          seconds,
          track,
          result.zh,
        );
      });
      res.json(result);
    } finally {
      busy.delete(id);
    }
  });
}
