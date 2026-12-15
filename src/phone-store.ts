export type Message = {
  id: string;
  actor: "user" | "hinata";
  text: string;
  zh?: string;
  created: number;
  image?: string;
  audio?: string;
  medium?: "text" | "voice" | "call" | "image" | "web";
  saved?: boolean;
  link?: { title: string; url: string; source: string; snippet: string };
};
export type Memory = {
  id: string;
  content: string;
  kind: string;
  scope: "private" | "public";
  created: number;
  source: string;
  locked?: boolean;
  importance?: number;
};
export type Post = {
  id: string;
  actor: "user" | "hinata";
  text: string;
  created: number;
  image?: string;
  saved?: boolean;
  zh?: string;
  likes: string[];
  comments: {
    id: string;
    actor: "user" | "hinata";
    text: string;
    created: number;
    parentId?: string;
    zh?: string;
  }[];
};
export type Media = {
  id: string;
  kind: "music" | "video";
  title: string;
  url: string;
  seconds: number;
  track?: number;
  saved: boolean;
  created: number;
  actor?: "user" | "hinata";
  played?: number;
  lastReactionAt?: number;
  cues?: import("../shared/media-context").Cue[];
  watched?: import("../shared/media-context").Interval[];
  diagnostic?: { context: unknown; lastAnalysis?: number; reason?: string };
  analysis?: { start: number; end: number; summary: string; source: string; uncertain: boolean }[];
  notes?: {
    id: string;
    actor: "user" | "hinata";
    text: string;
    zh?: string;
    seconds: number;
    created: number;
    evidence: "title" | "user-description";
  }[];
};
export type World = {
  version: 1;
  profile: string;
  profileDraft?: string;
  profileVersion?: number;
  profileVersions?: { version: number; body: string; created: number }[];
  model?: "mock-local" | "mock-brief" | "deepseek-flash" | "deepseek-v4-pro";
  providerSettings?: { temperature: number; maxTokens: number; contextBytes: number; dailyHKD: number; monthlyHKD: number };
  redactedSources?: string[];
  contextCutoff?: number;
  usage?: { id: string; model: string; inputTokens: number; outputTokens: number; created: number }[];
  companionFrequency?: 0 | 90 | 300;
  avatar?: string;
  background?: string;
  dark?: boolean;
  messages: Message[];
  memories: Memory[];
  posts: Post[];
  socialName?: string;
  socialAvatar?: string;
  media: Media[];
  watchHistory?: { id: string; item: string; created: number; seconds: number; track: number }[];
  apiKey: string;
  fishKey?: string;
  geminiKey?: string;
  geminiConfig?: import("../shared/gemini").GeminiConfig;
  geminiUsage?: { id: string; created: number; model: string; purpose: string; hkd: number; inputTokens: number; outputTokens: number; status: string; errorCode?: string }[];
  fishVoiceId?: string;
  voiceUsage?: { date: string; count: number };
  calls: { date: string; count: number };
  translation: boolean;
};
export const fresh = (): World => ({
  version: 1,
  profile:
    "日向翔陽。排球を愛し、好奇心と競争心が強い。陽気だが幼稚ではなく、挫折も疲れも感じる。友達の話をよく聞き、自分の練習、日常、友人、好きなものを自然に話す。恋愛関係は決めつけない。日本語で自然に話し、感嘆符を繰り返さない。",
  profileVersion: 1,
  profileVersions: [],
  model: "deepseek-flash",
  redactedSources: [],
  contextCutoff: 0,
  usage: [],
  companionFrequency: 0,
  messages: [],
  memories: [],
  posts: [],
  media: [],
  watchHistory: [],
  apiKey: "",
  fishKey: "",
  geminiKey: "",
  fishVoiceId: "",
  voiceUsage: { date: "", count: 0 },
  calls: { date: "", count: 0 },
  translation: true,
});
const dbName = "across-worlds-phone";
export function normalizeWorld(world: World): World {
  return {
    ...world,
    profileVersion: world.profileVersion || 1,
    profileVersions: Array.isArray(world.profileVersions) ? world.profileVersions : [],
    model: ["mock-local", "mock-brief", "deepseek-flash", "deepseek-v4-pro"].includes(String(world.model)) ? world.model : "deepseek-flash",
    redactedSources: Array.isArray(world.redactedSources) ? world.redactedSources : [],
    contextCutoff: Number.isFinite(world.contextCutoff) ? world.contextCutoff : 0,
    usage: Array.isArray(world.usage) ? world.usage : [],
    watchHistory: Array.isArray(world.watchHistory) ? world.watchHistory : [],
    companionFrequency: world.companionFrequency === 90 || world.companionFrequency === 300 ? world.companionFrequency : 0,
  };
}
function open() {
  return new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(dbName, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("world");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
export async function readWorld() {
  const db = await open();
  return new Promise<World>((ok, no) => {
    const tx = db.transaction("world");
    const r = tx.objectStore("world").get("main");
    r.onsuccess = () => {
      db.close();
      ok(normalizeWorld(r.result || fresh()));
    };
    r.onerror = () => {
      db.close();
      no(r.error);
    };
  });
}
export async function writeWorld(world: World) {
  const db = await open();
  return new Promise<void>((ok, no) => {
    const tx = db.transaction("world", "readwrite");
    tx.objectStore("world").put(world, "main");
    tx.oncomplete = () => {
      db.close();
      ok();
    };
    tx.onerror = () => {
      db.close();
      no(tx.error);
    };
  });
}
export function importWorld(raw: unknown): World {
  if (!raw || typeof raw !== "object") throw Error("檔案格式不正確");
  const input = raw as Record<string, unknown>;
  if (input.version === 1) {
    const w = input as World;
    if (
      typeof w.profile !== "string" ||
      !Array.isArray(w.messages) ||
      !Array.isArray(w.memories) ||
      !Array.isArray(w.posts) ||
      !Array.isArray(w.media)
    )
      throw Error("備份內容不完整");
    return normalizeWorld({
      ...w,
      apiKey: "",
      fishKey: "",
      geminiKey: "",
      calls: { date: "", count: 0 },
      voiceUsage: { date: "", count: 0 },
    });
  }
  if (Array.isArray(input.profiles) && Array.isArray(input.events)) {
    const w = fresh(),
      events = new Map(
        (input.events as Record<string, unknown>[]).map((e) => [e.id, e]),
      );
    const settings = new Map(
      ((input.settings || []) as Record<string, unknown>[]).map((s) => [String(s.key), String(s.value || "")]),
    );
    for (const key of ["avatar", "background"] as const) {
      const value = settings.get(key) || "";
      if (/^data:image\/(?:jpeg|png|webp);base64,/i.test(value) && value.length < 4_000_000)
        w[key] = value;
    }
    const profiles = input.profiles as Record<string, unknown>[];
    const last = profiles.at(-1);
    if (last) w.profile = JSON.stringify(JSON.parse(String(last.body)));
    w.messages = ((input.messages || []) as Record<string, unknown>[]).flatMap(
      (m) => {
        const e = events.get(m.id);
        return e && ["user", "hinata"].includes(String(e.actor))
          ? [
              {
                id: String(m.id),
                actor: e.actor as Message["actor"],
                text: String(e.content || ""),
                zh:
                  typeof m.translation === "string" ? m.translation : undefined,
                created: Number(e.created || Date.now()),
                link: m.article ? JSON.parse(String(m.article)) : undefined,
              },
            ]
          : [];
      },
    );
    w.memories = ((input.memories || []) as Record<string, unknown>[])
      .filter((m) => !m.replaced)
      .map((m) => ({
        id: String(m.id),
        content: String(m.content),
        kind: String(m.kind),
        scope: m.scope === "public" ? "public" : "private",
        created: Number(m.created || Date.now()),
        source: String(m.source || "import"),
        locked: !!m.locked,
      }));
    w.posts = ((input.social_items || []) as Record<string, unknown>[])
      .filter((p) => !p.post)
      .flatMap((p) => {
        const e = events.get(p.id);
        return e
          ? [
              {
                id: String(p.id),
                actor: e.actor as Post["actor"],
                text: String(e.content || ""),
                created: Number(e.created || Date.now()),
                likes: [],
                comments: [],
              },
            ]
          : [];
      });
    w.media = ((input.media_items || []) as Record<string, unknown>[])
      .map((m) => ({
        id: String(m.id),
        kind: (m.kind === "music" ? "music" : "video") as Media["kind"],
        title: String(m.title),
        url: String(m.url),
        seconds: Number(m.seconds || 0),
        saved: !!m.saved,
        created: Number(m.created || Date.now()),
      }))
      .filter((m) => /^https?:/.test(m.url));
    return w;
  }
  throw Error("唔支援呢個備份格式");
}
