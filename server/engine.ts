import { everyday, pro, season, localTime } from "./hinata.ts";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { randomUUID as uid } from "node:crypto";
import { baseProfile } from "../shared/profile.ts";
export { baseProfile } from "../shared/profile.ts";
export const initial: Record<string, string> = { ...baseProfile, ...pro };
export type Scope = "private" | "public";
export type EventInput = {
  actor: string;
  content: string;
  source: "chat" | "social" | "companion" | "media" | "world" | "admin";
  scope: Scope;
};
export type Entry = {
  source: string;
  id: string;
  owner: string;
  content: string;
  kind: string;
  importance: number;
  locked: number;
  event: string;
  scope: Scope;
  occurred: number;
  slot: string | null;
};
type Context = {
  profile: Record<string, string>;
  memories: Entry[];
  text: string;
  extracted?: string;
  previous?: string;
  turn?: number;
};
interface Provider {
  generate(context: Context): { ja: string; zh: string };
}
class Mock implements Provider {
  short: boolean;
  constructor(short: boolean) {
    this.short = short;
  }
  generate({
    profile: p,
    memories: m,
    text: t,
    extracted,
    previous,
    turn = 0,
  }: Context) {
    const quiet = /沉穩|冷靜|成熟|安靜/.test(p.語言習慣 + p.核心性格);
    function pair(ja: string, zh: string) {
      const punctuation = (s: string) =>
        quiet || /不用感嘆號/.test(p.語言習慣) ? s.replaceAll("！", "。") : s;
      return {
        ja: punctuation((p.稱呼方式 ? p.稱呼方式 + "、" : "") + ja),
        zh: punctuation((p.稱呼方式 ? p.稱呼方式 + "，" : "") + zh),
      };
    }
    const active =
      p.原作時間線 === season && p.人生階段及身份 === pro.人生階段及身份;
    if (active && p.年齡 && /幾歲|何歳|多大了/.test(t) && !/我|記得/.test(t))
      return pair(p.年齡 + "歳だよ。", "我" + p.年齡 + "歲呀。");
    if (
      active &&
      /生日|誕生日/.test(t) &&
      !/我|記得/.test(t) &&
      p.生日 === pro.生日
    )
      return pair("６月２１日だよ！", "6 月 21 號！");
    if (extracted)
      return pair(
        "うん、「" + extracted + "」って言ってたね。覚えとく！",
        "嗯，你說「" + extracted + "」。我會記住的！",
      );
    if (/性格|個性|介紹自己|怎樣的人|自己紹介/.test(t)) {
      if (active && p.核心性格 === pro.核心性格)
        return pair(
          "おれ、" +
            p.名字 +
            "。ブラックジャッカルでバレーやってる。ポジションはオポジット。…よし、噛まずに言えた！",
          "我叫" + p.名字 + "，喺黑狼打排球，打接應。……好，今次冇講到口窒！",
        );
      const core =
        p.核心性格 === baseProfile.核心性格 || p.核心性格 === pro.核心性格
          ? "気になることはすぐ試したいし、負けるのは悔しい。言葉にしない気持ちにも気づきたいんだ。"
          : p.核心性格 === "沉穩而敏銳"
            ? "落ち着いてて、ちょっとしたことにも気づくほうかな。"
            : "自分の性格をひと言で言うと、「" + p.核心性格 + "」かな。";
      return pair(
        "おれは" + p.名字 + "。" + core,
        "我是" + p.名字 + "。" + p.核心性格,
      );
    }
    if (
      active &&
      p.興趣及喜好 === pro.興趣及喜好 &&
      /興趣|你喜歡|你最愛|趣味|你鍾意/.test(t) &&
      !/食|吃|ごはん/.test(t)
    )
      return pair(
        "バレー！ …あ、バレー以外？ 自転車で知らない道に入ってみるの、けっこう好き。",
        "排球！……啊，排球以外？我幾鍾意踩單車嗰陣試吓行條未行過嘅路。",
      );
    if (active && !/記得|覚えて|傾過|聊過|上次|講過/.test(t)) {
      const line = everyday(t, previous, localTime(p)?.period, turn);
      if (line) return pair(...line);
    }
    if (/興趣|你喜歡|你最愛|趣味/.test(t))
      return pair(
        "おれ、" +
          (p.興趣及喜好 === "排球" || p.興趣及喜好 === pro.興趣及喜好
            ? "バレー"
            : p.興趣及喜好) +
          "が好きなんだ！",
        "我喜歡" + p.興趣及喜好 + "！",
      );
    if (
      /記得|我喜歡|我鍾意|我最|約定|我的|還記|叫什麼|回憶|傾過|講過|聊過|上次|我叫咩|覚えて/.test(
        t,
      )
    ) {
      const match = m.find((x) =>
        /喜歡|鍾意|最愛|偏好/.test(t)
          ? x.kind === "偏好"
          : /名字|叫什麼|叫咩/.test(t)
            ? x.kind === "個人事實"
            : /約定/.test(t)
              ? x.kind === "約定"
              : true,
      );
      return match
        ? pair(
            "覚えてるよ。「" + match.content + "」って言ってたよな。",
            "記得啊，你說過「" + match.content + "」。",
          )
        : pair(
            "ごめん、今ちょっと思い出せない。もう一回聞かせてくれる？",
            "抱歉，我有點想不起來了，可以再跟我說一次嗎？",
          );
    }
    if (/累|攰|難過|心情不好|不開心|唔開心|疲れ/.test(t))
      return pair(
        "じゃあ、ちょっと座ろっか。話したくなったら、聞くよ。",
        "那就先坐一會兒吧。想說的話，我在聽。",
      );
    if (/練習|排球|訓練|バレー/.test(t))
      return pair(
        "今日はずっとレシーブ練習。一本だけ、考えるより先に足が動いてさ。気づいたら、きれいに返せてたんだ。",
        "今天一直在練接球。有一球，腳比腦袋還快，等我回過神，球已經穩穩地飛回去了。",
      );
    if (/踩單車|騎車|自転車/.test(t))
      return pair(
        "おれも自転車で走るの好きなんだ。帰り道、向かい風じゃなかった？",
        "我也喜歡騎單車。回程有沒有遇上逆風？",
      );
    if (/今天|今日|近況|在做/.test(t))
      return pair(
        "明日はちょっと早く出ようかな。川沿いの道、自転車で走ると風が気持ちいいんだ。",
        "明天要不要早一點出門呢？騎車繞河邊那條路，風很舒服。",
      );
    if (/你好|嗨|哈囉|早安|こんにちは|おはよう/.test(t))
      return quiet
        ? pair("うん、いるよ。今日はどうだった？", "嗯，我在。今天過得怎麼樣？")
        : pair(
            "おっ、メッセージ届いた！ 今日どうだった？",
            "嘿，看到你的訊息了！今天過得怎麼樣？",
          );
    if (/晚安|おやすみ/.test(t))
      return pair("おやすみ。また明日な。", "晚安。明天再聊吧。");
    return this.short
      ? pair("うん、聞いてるよ。", "嗯，我在聽。")
      : quiet
        ? pair("ちょっと気になるな。そのあとは？", "有點好奇。後來呢？")
        : pair(
            "えっ、それで？ もうちょっと聞きたい！",
            "欸，然後呢？我想多聽一點！",
          );
  }
}
export const router: Record<string, Provider> = {
  "mock-local": new Mock(false),
  "mock-brief": new Mock(true),
};
export class MemoryService {
  db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
  }
  record(e: EventInput) {
    const id = uid(),
      now = Date.now();
    this.db
      .prepare("insert into events values(?,?,?,?,?,?,?)")
      .run(id, e.actor, e.source, e.scope, e.content, now, now);
    return id;
  }
  add(
    e: EventInput,
    event: string,
    kind: string,
    importance = 7,
    slot: string | null = null,
    owner = "hinata",
  ) {
    const id = uid(),
      now = Date.now();
    const prev = this.db
      .prepare(
        "select * from memories where owner=? and scope=? and replaced is null and (content=? or slot=?)",
      )
      .get(owner, e.scope, e.content, slot);
    if (prev?.locked || prev?.content === e.content) return false;
    if (prev)
      this.db
        .prepare("update memories set replaced=? where id=?")
        .run(id, prev.id);
    this.db
      .prepare(
        "insert into memories values(?,?,?,?,?,?,?,?,?,?,?,?,0,0,?,NULL)",
      )
      .run(
        id,
        owner,
        JSON.stringify([...new Set([owner, e.actor])]),
        e.content,
        kind,
        now,
        now,
        e.source,
        event,
        importance,
        e.scope,
        e.source === "admin" ? 1 : 0.85,
        slot,
      );
    return true;
  }
  extract(e: EventInput, event: string) {
    if (
      e.actor !== "user" ||
      /[?？]|記得|假如|如果|是不是|係咪|傾過|聊過|咩名|講過|什麼|邊個|點解|介紹自己/.test(
        e.content,
      )
    )
      return;
    const s = e.content.trim().replace(/[。！!]+$/, "");
    const pref = s.match(
      /^我(?:現在|而家|好|已經|真的|很)?(最愛|最鍾意|最喜歡|鍾意|唔鍾意|喜歡|不喜歡|不再喜歡|討厭)(.{1,120})$/,
    );
    const kind = pref
      ? "偏好"
      : /^(我叫|我個名係|我嘅生日係|我的生日是|請叫我)/.test(s)
        ? "個人事實"
        : /^(我哋約好|我們約好|說好了|我們約定)/.test(s)
          ? "約定"
          : /^請記住/.test(s)
            ? "共同經歷"
            : "";
    const slot = pref
      ? pref[1].startsWith("最")
        ? "favourite"
        : "pref:" + pref[2]
      : kind === "個人事實"
        ? s.includes("生日")
          ? "birthday"
          : "name"
        : null;
    if (
      !kind &&
      s.length >= 5 &&
      !/做緊咩|食咩|食乜|幾歲|何歳|何してる|你鍾意|你喜歡|你最愛/.test(s) &&
      !/密碼|信用卡|驗證碼|api.?key|password/i.test(s)
    ) {
      this.add({ ...e, content: s }, event, "對話片段", 4);
    }
    if (kind && this.add({ ...e, content: s }, event, kind, 8, slot)) return s;
  }
  retrieve(owner: string, scope: Scope, query: string) {
    const rows = this.db
      .prepare(
        "select * from memories where owner=? and replaced is null and (scope='public' or scope=?) order by rowid desc",
      )
      .all(owner, scope) as Entry[];
    if (/傾過|聊過|上次|講過/.test(query)) {
      const recent = rows.filter((x) => x.source === "chat").slice(0, 6);
      if (
        recent.length &&
        !/喜歡|鍾意|約定|最愛/.test(query) &&
        query.length <= 12
      )
        return recent;
    }
    const grams = new Set(
      query.match(/(?=(..))/gu)?.length
        ? Array.from(query.matchAll(/(?=(..))/gu), (m) => m[1])
        : [query],
    );
    const score = (r: Entry) =>
      Math.min(10, [...grams].filter((g) => r.content.includes(g)).length) * 3 +
      r.importance +
      Number(r.locked) * 3 +
      2 / (1 + (Date.now() - r.occurred) / 86400000);
    return rows
      .map((r) => ({ r, s: score(r) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, 6)
      .map((x) => x.r);
  }
}
export class CharacterEngine {
  db: DatabaseSync;
  memory: MemoryService;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(
      "pragma journal_mode=WAL; pragma foreign_keys=ON; pragma busy_timeout=3000",
    );
    this.memory = new MemoryService(this.db);
    if (!this.db.prepare("pragma user_version").get()?.user_version)
      this.atomic(() => {
        this.db.exec(
          readFileSync(
            new URL("../migrations/001.sql", import.meta.url),
            "utf8",
          ),
        );
        this.publish(initial);
        this.set("model", "mock-local");
        this.message("hinata", "嘿，收得到嗎？我是日向翔陽！");
        this.message(
          "hinata",
          "剛才騎車經過河邊，風超舒服的。\n你那邊的天空，今天是什麼顏色？",
        );
      });
    if (this.db.prepare("pragma user_version").get()?.user_version === 1) {
      this.atomic(() =>
        this.db.exec(
          readFileSync(
            new URL("../migrations/002.sql", import.meta.url),
            "utf8",
          ),
        ),
      );
    }
    if (this.db.prepare("pragma user_version").get()?.user_version === 2) {
      this.atomic(() => {
        this.db.exec(
          readFileSync(
            new URL("../migrations/003.sql", import.meta.url),
            "utf8",
          ),
        );
        const { profile } = this.profile();
        if (profile.語言習慣 === "繁體中文，語氣自然，少用感嘆號。") {
          this.db
            .prepare("insert into profiles(body,created) values(?,?)")
            .run(
              JSON.stringify({ ...profile, 語言習慣: initial.語言習慣 }),
              Date.now(),
            );
        }
      });
    }
    if (this.db.prepare("pragma user_version").get()?.user_version === 3)
      this.atomic(() =>
        this.db.exec(
          readFileSync(
            new URL("../migrations/004.sql", import.meta.url),
            "utf8",
          ),
        ),
      );
    if (this.db.prepare("pragma user_version").get()?.user_version === 4)
      this.atomic(() =>
        this.db.exec(
          readFileSync(
            new URL("../migrations/005.sql", import.meta.url),
            "utf8",
          ),
        ),
      );
    if (this.db.prepare("pragma user_version").get()?.user_version === 5)
      this.atomic(() =>
        this.db.exec(
          readFileSync(
            new URL("../migrations/006.sql", import.meta.url),
            "utf8",
          ),
        ),
      );
    if (this.db.prepare("pragma user_version").get()?.user_version === 6)
      this.atomic(() =>
        this.db.exec(
          readFileSync(
            new URL("../migrations/007.sql", import.meta.url),
            "utf8",
          ),
        ),
      );
    if (this.db.prepare("pragma user_version").get()?.user_version === 7)
      this.atomic(() =>
        this.db.exec(
          readFileSync(
            new URL("../migrations/008.sql", import.meta.url),
            "utf8",
          ),
        ),
      );
    if (this.db.prepare("pragma user_version").get()?.user_version === 8)
      this.atomic(() =>
        this.db.exec(
          readFileSync(
            new URL("../migrations/009.sql", import.meta.url),
            "utf8",
          ),
        ),
      );
    if (this.db.prepare("pragma user_version").get()?.user_version === 9)
      this.atomic(() =>
        this.db.exec(readFileSync(new URL("../migrations/010.sql", import.meta.url), "utf8")),
      );
    if (this.db.prepare("pragma user_version").get()?.user_version === 10)
      this.atomic(() =>
        this.db.exec(readFileSync(new URL("../migrations/011.sql", import.meta.url), "utf8")),
      );
    if (this.db.prepare("pragma user_version").get()?.user_version === 11)
      this.atomic(() =>
        this.db.exec(readFileSync(new URL("../migrations/012.sql", import.meta.url), "utf8")),
      );
  }
  atomic<T>(fn: () => T) {
    this.db.exec("begin immediate");
    try {
      const r = fn();
      this.db.exec("commit");
      return r;
    } catch (e) {
      this.db.exec("rollback");
      throw e;
    }
  }
  get(key: string) {
    return String(
      this.db.prepare("select value from settings where key=?").get(key)
        ?.value ?? "",
    );
  }
  set(key: string, value: string) {
    this.db
      .prepare("insert or replace into settings values(?,?)")
      .run(key, value);
  }
  publish(body: Record<string, string>) {
    this.db
      .prepare("insert into profiles(body,created) values(?,?)")
      .run(JSON.stringify(body), Date.now());
    this.set("draft", "");
  }
  profile() {
    const row = this.db
      .prepare("select * from profiles order by version desc limit 1")
      .get()!;
    return {
      version: Number(row.version),
      profile: JSON.parse(String(row.body)),
    };
  }
  message(actor: string, content: string, reply: string | null = null) {
    const e: EventInput = { actor, content, source: "chat", scope: "private" };
    const id = this.memory.record(e);
    this.db
      .prepare("insert into messages(id,reply) values(?,?)")
      .run(id, reply);
    return { e, id };
  }
  bilingual(result: { ja: string; zh: string }) {
    const answer = this.message("hinata", result.ja);
    this.db
      .prepare("update messages set japanese=?,translation=? where id=?")
      .run(result.ja, result.zh, answer.id);
    return answer;
  }
  chat(text: string, reply: string | null = null) {
    const start = performance.now(),
      { version, profile } = this.profile(),
      model = this.get("model");
    const { e, id } = this.message("user", text, reply);
    const extracted = this.memory.extract(e, id);
    const context = this.mockContext(text, extracted);
    const result = router[model].generate(context);
    const answer = this.bilingual(result);
    this.db
      .prepare(
        "insert into usage(event,model,version,inputChars,outputChars,elapsed,hkd,created) values(?,?,?,?,?,?,0,?)",
      )
      .run(
        answer.id,
        model,
        version,
        JSON.stringify(context).length,
        result.ja.length + result.zh.length,
        performance.now() - start,
        Date.now(),
      );
  }
  mockContext(text: string, extracted?: string) {
    const { profile } = this.profile();
    const last = this.db
      .prepare(
        "select content,created from events where actor='hinata' and source='chat' and rowid>(select boundary from dialogue) order by rowid desc limit 1",
      )
      .get();
    const previous =
      last && Date.now() - Number(last.created) < 1800000
        ? String(last.content)
        : undefined;
    const context = {
      previous,
      turn: Number(this.db.prepare("select count(*) n from usage").get()?.n),
      profile,
      text,
      memories: this.memory.retrieve("hinata", "private", text),
      extracted,
    };
    return context;
  }
}
