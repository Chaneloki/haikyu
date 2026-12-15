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
import { parseTimedText, contextAt, type Cue, type Interval } from "../shared/media-context.ts";
import type { GeminiMedia } from "./gemini.ts";

export function installPlayback(
  app: Express,
  e: CharacterEngine,
  g: Gateway,
  dir: string,
  online = new OnlineSearch(),
  gemini?: GeminiMedia,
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
  const cuesFor = (id: string, track: number) => db.prepare("select start,end,text,translation,speaker,source,uncertain from media_cues where item=? and track=? order by start").all(id, track) as unknown as Cue[];
  const rangesFor = (id: string, track: number) => db.prepare("select start,end from media_watched where item=? and track=? order by start").all(id, track) as Interval[];
  app.get("/api/media/context/:id", (req, res) => {
    const item = get(z.uuid().parse(req.params.id));
    const track = z.coerce.number().int().min(0).max(100000).parse(req.query.track || 0);
    res.json({ cues: cuesFor(item.id, track), watched: rangesFor(item.id, track), analysis: db.prepare("select start,end,summary,source,uncertain from media_analysis where item=? order by start").all(item.id), diagnostic: db.prepare("select * from media_diagnostics where item=?").get(item.id) || null });
  });
  app.post("/api/media/transcript", (req, res) => {
    const { id, track, text } = z.strictObject({ id: z.uuid(), track: z.number().int().min(0).max(100000).default(0), text: z.string().min(1).max(1000000) }).parse(req.body);
    get(id);
    const cues = parseTimedText(text);
    if (!cues.length || cues.length > 10000) throw new ApiError(400, "INVALID_TRANSCRIPT");
    e.atomic(() => {
      db.prepare("delete from media_cues where item=? and track=? and source='imported'").run(id, track);
      const insert = db.prepare("insert or ignore into media_cues(item,track,start,end,text,translation,speaker,source,uncertain) values(?,?,?,?,?,?,?,?,?)");
      for (const cue of cues) insert.run(id, track, cue.start, cue.end, cue.text, null, null, cue.source, 0);
    });
    res.json({ count: cues.length });
  });
  app.post(["/api/media/analyze", "/api/media/prepare"], async (req, res) => {
    const preparing = req.path.endsWith("/prepare");
    const { id, start, end, confirmExternal } = z.strictObject({ id: z.uuid(), start: z.number(), end: z.number(), confirmExternal: z.literal(true) }).parse(req.body);
    const item = get(id);
    if (item.mode !== "youtube" || !gemini) throw new ApiError(409, "GEMINI_SOURCE_UNAVAILABLE");
    if (!preparing && !rangesFor(id, 0).some((range) => range.start <= start + 0.5 && range.end >= end - 0.5)) throw new ApiError(409, "UNWATCHED_INTERVAL");
    if (preparing && !(item.kind === "music" ? gemini.config.enabled.lyrics : gemini.config.enabled.transcript)) throw new ApiError(409, "GEMINI_LAYER_DISABLED");
    const result = await gemini.analyzeYouTube(item.url, start, end, confirmExternal, item.kind as "video" | "music", preparing);
    const parsed = z.object({ cues: z.array(z.object({ start: z.number(), end: z.number(), text: z.string().min(1).max(1000), uncertain: z.boolean().optional() })).max(500), summary: z.string().max(4000) }).parse(JSON.parse(result.text.replace(/^```(?:json)?\s*|\s*```$/g, "")));
    const cues = parsed.cues.filter((cue) => cue.start >= start && cue.end <= end && cue.end > cue.start);
    if (preparing) db.prepare("insert or replace into media_analysis(item,start,end,summary,source,uncertain,created) values(?,?,?,?,?,?,?)").run(id, start, end, "", "gemini-transcript", 1, Date.now());
    else if ((item.kind === "music" ? gemini.config.enabled.audio : gemini.config.enabled.plot) && parsed.summary.trim()) db.prepare("insert or replace into media_analysis(item,start,end,summary,source,uncertain,created) values(?,?,?,?,?,?,?)").run(id, start, end, parsed.summary, "gemini", 1, Date.now());
    const saveCues = item.kind === "music" ? gemini.config.enabled.lyrics : gemini.config.enabled.transcript;
    if (saveCues) e.atomic(() => {
      const insert = db.prepare("insert or ignore into media_cues(item,track,start,end,text,translation,speaker,source,uncertain) values(?,?,?,?,?,?,?,?,?)");
      for (const cue of cues) insert.run(id, 0, cue.start, cue.end, cue.text, null, null, "gemini", 1);
    });
    // AI output remains attributed to Gemini and is gated by watched intervals before reaching Hinata.
    db.prepare("insert into media_diagnostics(item,context,lastAnalysis,reason) values(?,?,?,?) on conflict(item) do update set context=excluded.context,lastAnalysis=excluded.lastAnalysis,reason=excluded.reason").run(id, JSON.stringify({ analysis: parsed.summary, clip: { start, end }, model: result.model, estimatedHKD: result.estimatedHKD }), Date.now(), "AI generated; not independently verified");
    res.json({ summary: parsed.summary, source: "gemini", transcriptCount: saveCues ? cues.length : 0, ...result, text: undefined });
  });
  app.post("/api/media/prepare-whole", async (req, res) => {
    const { id, duration, confirmExternal } = z.strictObject({ id: z.uuid(), duration: z.number().min(0).max(10800).default(0), confirmExternal: z.literal(true) }).parse(req.body);
    const item = get(id);
    if (item.mode !== "youtube" || !gemini) throw new ApiError(409, "GEMINI_SOURCE_UNAVAILABLE");
    const result = await gemini.transcribeWholeYouTube(item.url, confirmExternal, item.kind as "video" | "music", duration);
    const parsed = z.object({ cues: z.array(z.object({ start: z.number(), end: z.number(), text: z.string().min(1).max(1000), uncertain: z.boolean().optional() })).max(10000) }).parse(JSON.parse(result.text.replace(/^```(?:json)?\s*|\s*```$/g, "")));
    const cues = parsed.cues.filter((cue) => Number.isFinite(cue.start) && Number.isFinite(cue.end) && cue.start >= 0 && cue.end > cue.start && (!duration || cue.end <= duration + 2)).sort((a, b) => a.start - b.start);
    const coverageEnd = Math.max(0, ...cues.map((cue) => cue.end));
    e.atomic(() => {
      db.prepare("delete from media_cues where item=? and source='gemini'").run(id);
      const insert = db.prepare("insert or ignore into media_cues(item,track,start,end,text,translation,speaker,source,uncertain) values(?,?,?,?,?,?,?,?,?)");
      for (const cue of cues) insert.run(id, 0, cue.start, cue.end, cue.text, null, null, "gemini", 1);
      db.prepare("delete from media_analysis where item=? and source in ('gemini-transcript','gemini-full-transcript')").run(id);
      db.prepare("insert into media_analysis(item,start,end,summary,source,uncertain,created) values(?,?,?,?,?,?,?)").run(id, 0, Math.max(1, duration, coverageEnd), "", "gemini-full-transcript", 1, Date.now());
      db.prepare("insert into media_diagnostics(item,context,lastAnalysis,reason) values(?,?,?,?) on conflict(item) do update set context=excluded.context,lastAnalysis=excluded.lastAnalysis,reason=excluded.reason").run(id, JSON.stringify({ transcript: "whole-video", cues: cues.length, coverageEnd, duration, model: result.model, estimatedHKD: result.estimatedHKD }), Date.now(), "AI generated; not independently verified");
    });
    res.json({ transcriptCount: cues.length, coverageEnd, duration, model: result.model, estimatedHKD: result.estimatedHKD });
  });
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
    const { id, session, seconds, track, watched } = schema["media/progress"].parse(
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
      if (watched?.length) {
        const put = db.prepare("insert or ignore into media_watched(item,track,start,end) values(?,?,?,?)");
        for (const range of watched) if (range.end > range.start && range.end - range.start <= 604800) put.run(id, track, range.start, range.end);
      }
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
    const mediaContext = contextAt(cuesFor(id, track), rangesFor(id, track), seconds);
    const observedScenes = (db.prepare("select start,end,summary,source from media_analysis where item=? and end<=? and summary<>'' order by end desc limit 8").all(id, seconds) as unknown as {start:number;end:number;summary:string;source:string}[]).filter((scene) => rangesFor(id, track).some((range) => range.start <= scene.start + 0.5 && range.end >= scene.end - 0.5));
    if (automatic && !preview) {
      if (
        seconds < 15 ||
        Date.now() - Number(e.get("mediaRemark:" + id)) < 90000
      ) {
        res.json({ quiet: true, reason: "cooldown" });
        return;
      }
    }
    if (preview) {
      if (!automatic) throw new ApiError(400, "INVALID_INPUT");
      if (Date.now() - Number(e.get("mediaPreview:" + id)) < 30000) {
        res.json({ quiet: true, reason: "cooldown" });
        return;
      }
      e.set("mediaPreview:" + id, String(Date.now()));
    }
    if (automatic && !preview && !scene && !frame && !subtitle && !audio && !mediaContext.recent.some((cue) => cue.end >= seconds - 20) && !observedScenes.some((part) => part.end >= seconds - 20)) {
      res.json({ quiet: true, reason: "no_new_moment" });
      return;
    }
    if (automatic && !preview) e.set("mediaRemark:" + id, String(Date.now()));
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
      const observed = mediaContext.recent.map((cue) => ({ at: cue.start, text: cue.text, source: cue.source, uncertain: cue.uncertain }));
      db.prepare("insert into media_diagnostics(item,context,lastAnalysis,reason) values(?,?,?,?) on conflict(item) do update set context=excluded.context,reason=excluded.reason").run(id, JSON.stringify({ seconds, current: mediaContext.current, recent: observed, scenes: observedScenes, watched: rangesFor(id, track), model }), null, observed.length || observedScenes.length ? null : "No watched media evidence at current position");
      const result = model.startsWith("mock")
        ? {
            ja: "『" + item.title + "』、ここで少し話そうか。",
            zh: "《" + item.title + "》，我哋喺呢度傾兩句吖。",
          }
        : z.union([pair, z.object({ quiet: z.literal(true) })]).parse(
            await g.media(
              model,
              '你同朋友並肩睇緊或聽緊，唔係上堂、寫觀後感或向朋友解說。按照已實際感知的內容，用日向自己的性格即時反應：可以笑、低聲吐槽、驚訝、改變頭先猜測，或者只講半句；冇新感受就安靜。每次最多一兩句自然日語口語，繁中忠實譯出語氣。唔好逐句覆述字幕、總結劇情、分析人物動機成篇文章，亦唔好每次都反問。朋友開口時先接住佢此刻嘅感受或問題，再講你自己真正在意嘅一點；可以有唔同睇法。只根據實際提供嘅字幕、轉寫、畫面或朋友描述。朋友描述要當作朋友所講，唔好扮自己看到或聽到；只有標題同時間就唔知道情節。唔好劇透未睇過嘅部分。自動發言而冇合適一句時回 {"quiet":true}。輸出 JSON {"ja":"日文","zh":"繁中"}。',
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
                早前看過的對白線索: observed.slice(0, -8).slice(-12),
                剛才看過的對白: observed.slice(-8),
                此刻剛聽到的對白: mediaContext.current.map((cue) => cue.text),
                實際看過的場景摘要: observedScenes,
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
