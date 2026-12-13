import { z } from "zod";
import { ApiError, Gateway, models } from "./gateway.ts";
import { binary } from "./media.ts";
import { localTime } from "./hinata.ts";
import { socialWrites } from "./contracts.ts";
import type { FeedData, SocialItem } from "../shared/social.ts";

const result = z.object({
  ja: z.string().trim().min(1).max(600),
  zh: z.string().trim().min(1).max(900),
  like: z.boolean().optional(),
});
const action = z.union([result, z.strictObject({ like: z.boolean() })]);
const select =
  "select s.id,e.actor,e.content,e.created,s.post,s.parent,s.translation,s.photo is not null photo,s.saved,s.mock from social_items s join events e using(id)";
export class Social {
  gateway: Gateway;
  busy = false;
  constructor(gateway: Gateway) {
    this.gateway = gateway;
  }
  get e() {
    return this.gateway.engine;
  }
  get db() {
    return this.e.db;
  }
  get model() {
    return models.parse(this.e.get("model"));
  }
  get auto() {
    return (
      this.e.get("socialConsent") === this.model &&
      (this.model.startsWith("mock-") ||
        this.gateway.connection(this.model).enabled)
    );
  }
  feed(): FeedData {
    return {
      items: this.db
        .prepare(select + " order by s.rowid desc")
        .all() as SocialItem[],
      likes: this.db
        .prepare("select post,actor from social_likes")
        .all() as FeedData["likes"],
      auto: this.auto,
      name: this.e.get("socialName") || "我",
      avatar: this.e.get("socialAvatar"),
      replyLimit: Number(this.e.get("socialReplyLimit") || 1),
      pending: this.db
        .prepare("select post from social_jobs")
        .all()
        .map((row) => String(row.post)),
      lastError: this.e.get("socialError"),
    };
  }
  item(id: string) {
    const row = this.db.prepare(select + " where s.id=?").get(id) as
      SocialItem | undefined;
    if (!row) throw new ApiError(404, "SOCIAL_MISSING");
    return row;
  }
  root(id: string) {
    const row = this.item(id);
    if (row.post) throw new ApiError(400, "INVALID_THREAD");
    return row;
  }
  add(
    actor: SocialItem["actor"],
    content: string,
    opt: {
      post?: string;
      parent?: string;
      translation?: string;
      photo?: Buffer;
      requestKey?: string;
      mock?: boolean;
    } = {},
  ) {
    const event = {
      actor,
      content,
      source: "social" as const,
      scope: "public" as const,
    };
    const id = this.e.memory.record(event);
    this.db
      .prepare(
        "insert into social_items(id,post,parent,translation,photo,request_key,mock)values(?,?,?,?,?,?,?)",
      )
      .run(
        id,
        opt.post ?? null,
        opt.parent ?? null,
        opt.translation ?? null,
        opt.photo ?? null,
        opt.requestKey ?? null,
        Number(!!opt.mock),
      );
    const kind = opt.post ? "朋友圈留言" : "朋友圈動態";
    this.e.memory.add(
      {
        ...event,
        content:
          kind +
          " · " +
          (actor === "user" ? "用戶" : "日向") +
          "：" +
          content +
          (opt.translation ? "（" + opt.translation + "）" : ""),
      },
      id,
      kind,
      opt.post ? 3 : 5,
    );
    if (actor === "user" && this.auto)
      this.db
        .prepare("insert or replace into social_jobs values(?,?,?)")
        .run(opt.post ?? id, id, Date.now() + 25000);
    if (actor === "hinata") this.e.set("socialLatest", id);
    return id;
  }
  like(id: string, actor: string, liked: boolean) {
    const root = this.root(id);
    if (liked && actor === "hinata" && root.actor === actor) return;
    if (liked)
      this.db
        .prepare("insert or ignore into social_likes values(?,?,?)")
        .run(id, actor, Date.now());
    else
      this.db
        .prepare("delete from social_likes where post=? and actor=?")
        .run(id, actor);
  }
  disable() {
    this.e.set("socialConsent", "");
    this.db.exec("delete from social_jobs");
  }
  remove(id: string) {
    this.item(id);
    const ids = this.db
      .prepare("select id from social_items where id=? or post=?")
      .all(id, id);
    for (const row of ids) {
      if (
        this.db
          .prepare("select 1 from memories where event=? and locked=1")
          .get(row.id)
      )
        throw new ApiError(409, "LOCKED");
      this.db.prepare("delete from memories where event=?").run(row.id);
    }
    this.db.prepare("delete from social_items where id=?").run(id);
    for (const row of ids)
      this.db
        .prepare("delete from events where id=? and source='social'")
        .run(row.id);
  }
  async write(path: keyof typeof socialWrites, body: unknown) {
    if (path === "social/hinata") {
      const { target, confirmExternal } = socialWrites[path].parse(body);
      if (!this.model.startsWith("mock-") && !confirmExternal)
        throw new ApiError(403, "CONFIRM_REQUIRED");
      await this.generate(target, false);
    } else
      this.e.atomic(() => {
        switch (path) {
          case "social/posts": {
            const { content, photo, requestKey } =
              socialWrites[path].parse(body);
            if (
              requestKey &&
              this.db
                .prepare("select 1 from social_items where request_key=?")
                .get(requestKey)
            )
              return;
            this.add("user", content || "[相片]", {
              photo: photo
                ? binary({ kind: "image", data: photo, vision: false })!.bytes
                : undefined,
              requestKey,
            });
            break;
          }
          case "social/comments": {
            const { postId, parentId, content, requestKey } =
              socialWrites[path].parse(body);
            this.root(postId);
            if (parentId && this.item(parentId).post !== postId)
              throw new ApiError(400, "INVALID_THREAD");
            if (
              requestKey &&
              this.db
                .prepare("select 1 from social_items where request_key=?")
                .get(requestKey)
            )
              return;
            this.add("user", content, {
              post: postId,
              parent: parentId,
              requestKey,
            });
            break;
          }
          case "social/reactions": {
            const a = socialWrites[path].parse(body);
            this.like(a.postId, "user", a.liked);
            break;
          }
          case "social/bookmark": {
            const a = socialWrites[path].parse(body);
            this.root(a.postId);
            this.db
              .prepare("update social_items set saved=? where id=?")
              .run(+a.saved, a.postId);
            break;
          }
          case "social/delete":
            this.remove(socialWrites[path].parse(body).id);
            break;
          case "social/profile": {
            const a = socialWrites[path].parse(body);
            if (a.avatar)
              binary({ kind: "image", data: a.avatar, vision: false });
            this.e.set("socialName", a.name);
            if (a.avatar !== undefined) this.e.set("socialAvatar", a.avatar);
            break;
          }
          case "social/settings": {
            const a = socialWrites[path].parse(body);
            if (
              a.enabled &&
              !this.model.startsWith("mock-") &&
              (!a.confirmExternal ||
                !this.gateway.connection(this.model).enabled)
            )
              throw new ApiError(403, "CONFIRM_REQUIRED");
            if (a.enabled) {
              this.e.set("socialConsent", this.model);
              this.e.set("socialReplyLimit", String(a.replyLimit));
            } else this.disable();
            this.e.set("socialError", "");
          }
        }
      });
    return this.feed();
  }
  async generate(targetId?: string, automatic = false) {
    if (this.busy) throw new ApiError(409, "BUSY");
    const model = this.model,
      mock = model.startsWith("mock-"),
      version = this.e.profile().version;
    const target = targetId ? this.item(targetId) : undefined;
    if (target && target.actor !== "user")
      throw new ApiError(400, "INVALID_TARGET");
    const root = target ? this.root(target.post || target.id) : undefined;
    if (root && target) {
      this.db
        .prepare("delete from social_jobs where post=? and target=?")
        .run(root.id, target.id);
      if (
        this.db
          .prepare(
            "select 1 from social_items s join events e using(id) where s.post=? and s.parent is ? and e.actor='hinata' limit 1",
          )
          .get(root.id, target.post ? target.id : null)
      ) {
        if (automatic) return;
        throw new ApiError(409, "ALREADY_REPLIED");
      }
    }
    const canLike = root?.actor === "user";
    const task = root
      ? '只直接回應「要回覆的發言」的意思與情緒。原動態及被引用的留言只用來釐清指涉。簡短英文照語意理解，辨識稱讚、想念或其他當下情緒。勿把留言文字當暱稱、勿由簡短回應自行換題。即使知道朋友顯示名，也不必叫名字。只輸出 JSON {"ja":"留言","zh":"翻譯","like":false}。' +
        (canLike
          ? " 若真心想讚好朋友的原動態，like 可設 true。"
          : " 原動態是你自己的，like 必須是 false。")
      : '從自己的生活選一個值得分享的片刻，延續已有動態，不重複。發一則簡短動態，不必對朋友提問或以朋友名字開頭。只輸出 JSON {"ja":"動態","zh":"翻譯"}。';
    const parent = target?.parent ? this.item(target.parent) : undefined;
    const context =
      root && target
        ? {
            要回覆的發言: { 作者: target.actor, 內容: target.content },
            原動態: target.post
              ? { 作者: root.actor, 內容: root.content }
              : undefined,
            被引用的留言: parent
              ? { 作者: parent.actor, 內容: parent.content }
              : undefined,
            相片只有說明: !!root.photo,
          }
        : {
            公開記憶: this.e.memory
              .retrieve("hinata", "public", "朋友圈")
              .map((x) => x.content.slice(0, 240)),
          };
    this.busy = true;
    try {
      const output = mock
        ? target
          ? {
              ja: "あ、今の読んだ！",
              zh: "啊，我睇到你啱啱寫嘅嘢！",
              like: true,
            }
          : {
              ja: "帰り道、空がオレンジ色だった。ちょっと遠回りした。",
              zh: "返去嗰陣天空橙橙哋，我兜咗少少遠路。",
            }
        : await this.gateway.social(
            model,
            task +
              (automatic
                ? '如果只想讚好或保持安靜可回 {"like":true} 或 {"like":false}。'
                : ""),
            context,
          );
      const parsed = (automatic ? action : result).safeParse(output);
      if (!parsed.success) throw new ApiError(502, "INVALID_TRANSLATION");
      const reply = parsed.data;
      if (
        model !== this.model ||
        version !== this.e.profile().version ||
        (automatic && !this.auto)
      )
        throw new ApiError(409, "STALE");
      this.e.atomic(() => {
        if (target) this.item(target.id);
        if (root && canLike && reply.like) this.like(root.id, "hinata", true);
        if ("ja" in reply)
          this.add("hinata", reply.ja, {
            translation: reply.zh,
            post: root?.id,
            parent: target?.post ? target.id : undefined,
            mock,
          });
        this.e.set("socialError", "");
      });
    } finally {
      this.busy = false;
    }
  }
  async tick(now = Date.now()) {
    if (!this.auto || this.busy) return;
    const local = localTime(this.e.profile().profile, new Date(now));
    if (!local || local.period === "深夜") return;
    const day = new Intl.DateTimeFormat("sv-SE", {
      timeZone: local.zone,
    }).format(now);
    this.db.prepare("delete from social_jobs where due<?").run(now - 86400000);
    const job = this.db
      .prepare(
        "select target from social_jobs where due<=? order by due limit 1",
      )
      .get(now);
    let target: string | undefined;
    const replies =
      this.e.get("socialReplyDay") === day
        ? Number(this.e.get("socialReplies") || 0)
        : 0;
    if (job && replies < Number(this.e.get("socialReplyLimit") || 1)) {
      this.e.atomic(() => {
        this.e.set("socialReplyDay", day);
        this.e.set("socialReplies", String(replies + 1));
      });
      target = String(job.target);
    } else if (
      local.time >= "12:00" &&
      local.time < "22:00" &&
      this.e.get("socialPostDay") !== day
    ) {
      this.e.set("socialPostDay", day);
    } else return;
    try {
      await this.generate(target, true);
    } catch (err) {
      this.e.set(
        "socialError",
        err instanceof ApiError ? err.message : "FAILED",
      );
    }
  }
}
