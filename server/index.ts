import { installPlayback } from "./playback.ts";
import { GeminiMedia } from "./gemini.ts";
import { Social } from "./social.ts";
import { OnlineSearch } from "./search.ts";
import { transcribe, localSpeech, fishSpeech, modelPath } from "./media.ts";
import { existsSync } from "node:fs";
import { erase, revision } from "./history.ts";
import { Conversation } from "./conversation.ts";
import { Credentials } from "./credentials.ts";
import { ApiError, Gateway, models } from "./gateway.ts";
import {
  socialWrites,
  services,
  openapi,
  planned,
  writes,
  type Action,
} from "./contracts.ts";
import express from "express";
import { mkdirSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { CharacterEngine, type EventInput } from "./engine.ts";
process.umask(0o077);
const port = Number(process.env.PORT || 4317),
  dir = process.env.DATA_DIR || "data",
  password = process.env.APP_PASSWORD;
if (
  process.env.NODE_ENV === "production" &&
  (!password || password.length < 16)
)
  throw new Error("APP_PASSWORD must be at least 16 characters in production");
mkdirSync(dir, { recursive: true });
const engine = new CharacterEngine(dir + "/world.sqlite"),
  db = engine.db,
  app = express();
app.set("trust proxy", 1);
const secrets = new Credentials(dir);
const gateway = new Gateway(engine, secrets.load());
const gemini = new GeminiMedia(gateway);
function providerInfo() {
  return {
    ...gateway.info(),
    lastDiscovery: JSON.parse(engine.get("lastDiscovery") || "null"),
    credentials: {
      deepseek: secrets.status("deepseek"),
      qwen: secrets.status("qwen"),
      fish: secrets.status("fish"),
      gemini: secrets.status("gemini"),
    },
    blocked: !!process.env.ALLOW_PAID_AI && process.env.ALLOW_PAID_AI !== "yes",
  };
}
const sessions = new Map<string, number>();
let failures = 0,
  until = 0;
app.use((req, res, next) => {
  res.set({
    "Cache-Control": "no-store",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy":
      "default-src 'self'; img-src 'self' data: blob:; media-src 'self' https: blob: data:; script-src 'self' https://www.youtube.com https://s.ytimg.com; frame-src https://www.youtube.com; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  });
  const host = req.headers.host?.toLowerCase();
  const allowedHosts = [
    "localhost:" + port,
    "127.0.0.1:" + port,
    process.env.RENDER_EXTERNAL_HOSTNAME,
    process.env.APP_HOST,
  ]
    .filter((value): value is string => !!value)
    .map((value) => value.toLowerCase());
  if (
    !host ||
    !allowedHosts.includes(host) ||
    (req.headers["sec-fetch-site"] === "cross-site" &&
      req.path.startsWith("/api")) ||
    (req.method === "POST" &&
      (req.headers.origin !== req.protocol + "://" + host ||
        (!req.is("application/json") &&
          !(
            ["/api/v1/media/upload", "/api/media/upload"].includes(req.path) &&
            req.is("application/octet-stream")
          ))))
  )
    return res.sendStatus(403);
  next();
});
app.get("/healthz", (_, res) => res.sendStatus(200));
app.use((req, res, next) => {
  if (req.path.startsWith("/api/v1/"))
    req.url = req.url.replace("/api/v1/", "/api/");
  next();
});
app.use(express.json({ limit: "5mb" }));
app.use("/api", (req, res, next) => {
  if (!password)
    return ["/login", "/logout"].includes(req.path) ? res.json({}) : next();
  const sid = req.headers.cookie?.match(/(?:^|; )aw=([a-f0-9]+)/)?.[1] || "";
  if (req.path === "/login" && req.method === "POST") {
    if (Date.now() < until) return res.sendStatus(429);
    if (req.body.password !== password) {
      if (++failures >= 5) {
        until = Date.now() + 60000;
        failures = 0;
      }
      return res.sendStatus(401);
    }
    failures = 0;
    const token = randomBytes(32).toString("hex");
    sessions.set(token, Date.now() + 86400000);
    res.cookie("aw", token, {
      httpOnly: true,
      sameSite: "strict",
      secure: req.secure,
    });
    return res.json({});
  }
  if ((sessions.get(sid) || 0) < Date.now()) return res.sendStatus(401);
  if (req.path === "/logout" && req.method === "POST") {
    sessions.delete(sid);
    res.clearCookie("aw");
    return res.json({});
  }
  next();
});
installPlayback(app, engine, gateway, dir, undefined, gemini);
app.get("/api/gemini/settings", (_, res) => res.json({ ...gemini.settings(), credential: secrets.status("gemini") }));
app.post("/api/gemini/settings", (req, res) => res.json({ ...gemini.update(req.body), credential: secrets.status("gemini") }));
app.post("/api/gemini/test", async (req, res) =>
  res.json(await gemini.test(z.object({ confirmExternal: z.literal(true) }).parse(req.body).confirmExternal)),
);
const online = new OnlineSearch();
app.post("/api/search", async (req, res) => {
  const input = services.search.parse(req.body);
  res.json({ items: await online.search(input) });
});
app.get("/api/attachments/:id", (req, res) => {
  const row = db
    .prepare("select * from attachments where id=?")
    .get(z.uuid().parse(req.params.id));
  if (!row) throw new ApiError(404, "NOT_FOUND");
  res.type(String(row.mime)).send(Buffer.from(row.bytes as Uint8Array));
});
let recognizing = false;
app.post("/api/audio/transcribe", async (req, res) => {
  const { data, language } = services["audio/transcribe"].parse(req.body);
  if (recognizing) throw new ApiError(409, "BUSY");
  recognizing = true;
  try {
    res.json({ text: await transcribe(data, language) });
  } finally {
    recognizing = false;
  }
});
let speaking = false;
function fishReady() {
  return !!gateway.env.FISH_API_KEY && gateway.env.ALLOW_FISH_AUDIO !== "no";
}
app.post("/api/audio/preview", async (req, res) => {
  services["audio/preview"].parse(req.body);
  if (speaking) throw new ApiError(409, "BUSY");
  speaking = true;
  try {
    const sample = await fishSpeech(
      "あ、もしもし？ おれ、日向翔陽！ 今、練習終わったとこ。そっちは？",
      gateway.env,
    );
    res.type("audio/mpeg").send(sample);
  } finally {
    speaking = false;
  }
});
app.post("/api/audio/speech", async (req, res) => {
  const { id, voice, confirmExternal } = services["audio/speech"].parse(
    req.body,
  );
  const row = db
    .prepare(
      "select japanese,'speech_cache' cache from messages join events using(id) where id=? and actor='hinata' union all select content,'media_speech_cache' cache from media_notes join events using(id) where id=? and actor='hinata'",
    )
    .get(id, id);
  if (!row?.japanese) throw new ApiError(404, "NOT_FOUND");
  if (voice === "fish" && (!confirmExternal || !fishReady()))
    throw new ApiError(403, "FISH_DISABLED");
  const cached = db
    .prepare("select bytes from " + row.cache + " where id=? and voice=?")
    .get(id, voice);
  if (cached) {
    res.type("audio/mpeg").send(Buffer.from(cached.bytes as Uint8Array));
    return;
  }
  if (speaking) throw new ApiError(409, "BUSY");
  speaking = true;
  try {
    const text = String(row.japanese).slice(0, 1200);
    const bytes =
      voice === "fish"
        ? await fishSpeech(text, gateway.env)
        : await localSpeech(text);
    if (!db.prepare("select 1 from events where id=?").get(id))
      throw new ApiError(404, "NOT_FOUND");
    db.prepare("insert or replace into " + row.cache + " values(?,?,?)").run(
      id,
      voice,
      bytes,
    );
    res.type("audio/mpeg").send(bytes);
  } finally {
    speaking = false;
  }
});

const social = new Social(gateway);
app.get("/api/social/posts", (_, res) => res.json(social.feed()));
app.get("/api/social/photo/:id", (req, res) => {
  const photo = db
    .prepare("select photo from social_items where id=?")
    .get(z.uuid().parse(req.params.id))?.photo;
  if (!photo) throw new ApiError(404, "SOCIAL_MISSING");
  res.type("image/jpeg").send(Buffer.from(photo as Uint8Array));
});
for (const path of Object.keys(socialWrites) as (keyof typeof socialWrites)[]) {
  app.post("/api/" + path, async (req, res) => {
    res.json(await social.write(path, req.body));
  });
}
const conversation = new Conversation(gateway);
function chatStatus() {
  return { ...conversation.status(), socialLatest: engine.get("socialLatest") };
}
app.get("/api/messages/status", (_, res) => res.json(chatStatus()));
function state() {
  return {
    conversation: chatStatus(),
    revision: revision(db),
    ...engine.profile(),
    autoTranslate: engine.get("autoTranslate") !== "false",
    providers: providerInfo(),
    speech: {
      recognition: existsSync(modelPath()),
      fish: fishReady(),
      voiceId: gateway.env.FISH_VOICE_ID || "",
      preferred: fishReady() && engine.get("voiceDefault") === "fish",
      blocked: gateway.env.ALLOW_FISH_AUDIO === "no",
    },
    secured: Boolean(password),
    model: engine.get("model"),
    draft: JSON.parse(engine.get("draft") || "null"),
    versions: db.prepare("select * from profiles order by version desc").all(),
    messages: db
      .prepare(
        "select * from events join messages using(id) order by events.rowid",
      )
      .all(),
    memories: db
      .prepare(
        "select m.*,e.content original from memories m left join events e on e.id=m.event where replaced is null order by m.rowid desc",
      )
      .all(),
    usage: db.prepare("select * from usage order by id desc limit 100").all(),
    count: db.prepare("select count(*) n from usage").get()?.n,
  };
}
app.get("/api/openapi.json", (_, res) => res.json(openapi()));
app.get("/api/session", (_, res) => res.json({ secured: !!password }));
app.get("/api/capabilities", (_, res) =>
  res.json({
    available: [...Object.keys(writes), ...Object.keys(services)],
    planned: Object.keys(planned),
    models: gateway.info().models,
  }),
);
app.get("/api/providers", (_, res) => res.json(providerInfo()));
app.get("/api/profiles", (_, res) =>
  res.json({
    ...engine.profile(),
    draft: JSON.parse(engine.get("draft") || "null"),
    versions: db.prepare("select * from profiles order by version desc").all(),
  }),
);
for (const [key, sql] of Object.entries({
  messages:
    "select * from events join messages using(id) order by events.rowid desc",
  events: "select * from events order by rowid desc",
  memories:
    "select m.*,e.content original from memories m left join events e on e.id=m.event where replaced is null order by m.rowid desc",
  usage: "select * from usage order by id desc",
})) {
  app.get("/api/" + key, (req, res) => {
    const { limit, offset } = z
      .object({
        limit: z.coerce.number().int().min(1).max(200).default(50),
        offset: z.coerce.number().int().nonnegative().default(0),
      })
      .parse(req.query);
    res.json({
      items: db.prepare(sql + " limit ? offset ?").all(limit, offset),
      limit,
      offset,
    });
  });
}
for (const key of Object.keys(planned))
  app.post("/api/" + key, (_, res) =>
    res.status(501).json({ error: "NOT_IMPLEMENTED" }),
  );
app.get("/api/state", (_, res) => res.json(state()));
app.get("/api/export", (_, res) =>
  res
    .attachment("across-worlds.json")
    .json(
      Object.fromEntries(
        [
          "settings",
          "profiles",
          "messages",
          "events",
          "memories",
          "usage",
          "provider_calls",
          "social_items",
          "social_likes",
          "social_jobs",
          "media_items",
          "media_history",
          "media_notes",
          "media_cues",
          "media_watched",
          "media_diagnostics",
        ].map((k) => [k, db.prepare("select * from " + k).all()]),
      ),
    ),
);
app.get("/api/image/:key", (req, res) => {
  const k = z.enum(["avatar", "background"]).parse(req.params.key);
  const value = engine.get(k);
  if (!value)
    return res.redirect(k === "avatar" ? "/hinata.jpg" : "/river.jpg");
  res
    .type(value.split(";")[0].slice(5))
    .send(Buffer.from(value.split(",")[1], "base64"));
});
let writing = false;
let wake: NodeJS.Timeout | undefined;
function schedule() {
  if (wake || conversation.processing || !conversation.status().pending) return;
  wake = setTimeout(async () => {
    wake = undefined;
    try {
      if (!writing) await conversation.tick();
    } catch {
      console.error("Chat queue unavailable");
    } finally {
      schedule();
    }
  }, 200);
  wake.unref();
}
schedule();
setInterval(() => {
  if (!writing && !conversation.processing)
    void social.tick().catch(() => console.error("Social queue unavailable"));
}, 10000).unref();
setInterval(() => {
  if (!writing)
    void conversation
      .surprise()
      .catch(() => console.error("Discovery unavailable"));
}, 60000).unref();
for (const [path, [kind, schema]] of Object.entries(writes)) {
  app.post("/api/" + path, async (req, res) => {
    const a = { ...schema.parse(req.body), type: kind } as Action;
    await execute(a, req, res);
  });
}
app.post("/api/action", async (req, res) => {
  const { type, ...body } = req.body;
  const route = Object.values(writes).find(([kind]) => type === kind);
  if (!route) throw new ApiError(400, "INVALID_ACTION");
  await execute({ ...route[1].parse(body), type } as Action, req, res);
});
async function execute(a: Action, req: express.Request, res: express.Response) {
  if (a.type === "typing") {
    conversation.typing();
    res.json({});
    return;
  }
  if (a.type === "send") {
    if (writing) throw new ApiError(409, "BUSY");
    if (
      a.attachment?.kind === "image" &&
      a.attachment.vision &&
      engine.get("model") !== "deepseek-flash"
    )
      throw new ApiError(409, "VISION_UNAVAILABLE");
    conversation.enqueue(
      a.content,
      a.reply,
      a.requestKey,
      Date.now(),
      a.attachment,
    );
    schedule();
    res.json(state());
    return;
  }
  if (a.type === "voiceDefault") {
    if (a.fish && (!fishReady() || !gateway.env.FISH_VOICE_ID))
      throw new ApiError(409, "FISH_DISABLED");
    engine.set("voiceDefault", a.fish ? "fish" : "local");
    res.json(state());
    return;
  }
  if (a.type === "discoverNow") {
    if (writing) throw new ApiError(409, "BUSY");
    const preview = await conversation.discoverNow();
    res.json({ ...state(), preview });
    return;
  }
  if (a.type === "discovery") {
    const selected = models.parse(engine.get("model"));
    if (
      a.enabled &&
      (selected.startsWith("mock-") ||
        !a.confirmExternal ||
        !gateway.connection(selected).enabled)
    )
      throw new ApiError(403, "DISCOVERY_MODEL");
    engine.set("discoveryConsent", a.enabled ? selected : "");
    if (!a.enabled) db.exec("delete from outbox where topic is not null");
    res.json(state());
    return;
  }
  if (a.type === "followups") {
    engine.set("followups", a.enabled ? "on" : "off");
    if (!a.enabled) db.exec("delete from outbox where later=1");
    res.json(state());
    return;
  }
  if (
    writing ||
    ((conversation.processing || conversation.waiting) &&
      !["translation", "save", "draft", "image"].includes(a.type) &&
      !(
        !conversation.processing &&
        (a.type === "removeMessage" ||
          (a.type === "clear" && a.target !== "memories"))
      ))
  )
    throw new ApiError(409, "BUSY");
  if (
    ["publish", "model", "chat"].includes(a.type) ||
    (a.type === "credentials" && a.provider !== "fish")
  )
    db.exec("delete from outbox");
  writing = true;
  try {
    if (a.type === "credentials") {
      if (secrets.status(a.provider) === "environment")
        throw new ApiError(409, "ENV_MANAGED");
      if (engine.get("model").startsWith(a.provider)) {
        social.disable();
        engine.set("discoveryConsent", "");
        engine.set("model", "mock-local");
      }
      if (a.provider === "fish" && speaking) throw new ApiError(409, "BUSY");
      secrets.update(a);
      if (a.provider === "fish") engine.set("voiceDefault", "local");
      if (a.provider === "fish")
        db.exec(
          "delete from speech_cache where voice='fish';delete from media_speech_cache where voice='fish'",
        );
      gateway.env = secrets.load();
    } else if (a.type === "model" || a.type === "probe") {
      if (
        !a.model.startsWith("mock-") &&
        (!a.confirmExternal || !gateway.connection(a.model).enabled)
      )
        throw new ApiError(403, "PROVIDER_DISABLED");
      if (a.type === "probe") {
        res.json(await gateway.run(a.model, "你好", true));
        return;
      }
      if (engine.get("model") !== a.model)
        db.exec(
          "update dialogue set boundary=(select coalesce(max(rowid),0) from events)",
        );
      if (engine.get("model") !== a.model) {
        social.disable();
        engine.set("discoveryConsent", "");
      }
      engine.set("model", a.model);
    } else if (a.type === "chat") {
      const key = req.get("Idempotency-Key");
      const digest = createHash("sha256")
        .update(JSON.stringify(a))
        .digest("hex");
      if (key) {
        z.uuid().parse(key);
        const seen = db
          .prepare("select * from request_keys where key=?")
          .get(key);
        if (seen) {
          if (seen.digest !== digest || seen.status !== "done")
            throw new ApiError(409, "REQUEST_CONFLICT");
          res.json(state());
          return;
        }
      }
      if (
        a.reply &&
        !db.prepare("select id from messages where id=?").get(a.reply)
      )
        throw new ApiError(404, "MESSAGE_NOT_FOUND");
      if (key)
        db.prepare("insert into request_keys values(?,?,'pending',?)").run(
          key,
          digest,
          Date.now(),
        );
      await gateway.run(
        models.parse(engine.get("model")),
        a.content,
        false,
        a.reply,
      );
      if (key)
        db.prepare("update request_keys set status='done' where key=?").run(
          key,
        );
    } else
      engine.atomic(() => {
        switch (a.type) {
          case "translation":
            return engine.set("autoTranslate", String(a.enabled));
          case "settings": {
            const { type, ...settings } = a;
            return engine.set("providerOptions", JSON.stringify(settings));
          }
          case "image":
            return engine.set(a.key, a.value);
          case "save":
            if (
              !db
                .prepare("update messages set saved=1-saved where id=?")
                .run(a.id).changes
            )
              throw new ApiError(404, "MESSAGE_NOT_FOUND");
            return;
          case "publish":
            return engine.publish(a.profile);
          case "draft":
            return engine.set("draft", JSON.stringify(a.profile));
          case "lock":
            if (
              !db
                .prepare(
                  "update memories set locked=1-locked where id=? and replaced is null",
                )
                .run(a.id).changes
            )
              throw new ApiError(404, "MEMORY_NOT_FOUND");
            return;
          case "delete":
          case "clear":
          case "removeMessage":
            return erase(db, a);
          case "memory": {
            if (a.id) {
              if (
                !db
                  .prepare(
                    "update memories set content=?,kind=?,scope=?,importance=?,edited=1,slot=null where id=? and locked=0 and replaced is null",
                  )
                  .run(a.content, a.kind, a.scope, a.importance, a.id).changes
              )
                throw new ApiError(409, "MEMORY_CONFLICT");
              return;
            }
            if (a.fromMessage) {
              const original = db
                .prepare(
                  "select * from events join messages using(id) where id=? and actor='user'",
                )
                .get(a.fromMessage);
              if (!original) throw new ApiError(404, "MESSAGE_NOT_FOUND");
              if (
                !engine.memory.add(
                  {
                    actor: "user",
                    source: "chat",
                    scope: a.scope,
                    content: a.content,
                  },
                  a.fromMessage,
                  a.kind,
                  a.importance,
                )
              )
                throw new ApiError(409, "MEMORY_CONFLICT");
              db.prepare(
                "update memories set occurred=? where event=? and content=? and replaced is null",
              ).run(Number(original.occurred), a.fromMessage, a.content);
              return;
            }
            const event: EventInput = {
              actor: "user",
              source: "admin",
              scope: a.scope,
              content: a.content,
            };
            if (
              !engine.memory.add(
                event,
                engine.memory.record(event),
                a.kind,
                a.importance,
              )
            )
              throw new ApiError(409, "MEMORY_CONFLICT");
          }
        }
      });
    res.json(state());
  } finally {
    writing = false;
  }
}
app.use("/api", (_, res) => res.status(404).json({ error: "NOT_FOUND" }));
app.use(express.static("dist"));
app.get("/admin", (_, res) =>
  res.sendFile("dist/index.html", { root: process.cwd() }),
);
app.use(((err, req, res, next) => {
  if (err instanceof ApiError)
    return res.status(err.status).json({ error: err.message });
  if (err instanceof z.ZodError || err.status === 400)
    return res.status(400).json({ error: "INVALID_INPUT" });
  if (err.status === 413) return res.status(413).json({ error: "TOO_LARGE" });
  res.status(500).json({ error: "SERVER_ERROR" });
}) as express.ErrorRequestHandler);
app.listen(port, "0.0.0.0", () =>
  console.log("ACROSS WORLDS listening on port " + port),
);
