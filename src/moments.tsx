import { useEffect, useRef, useState } from "react";
import {
  Bookmark,
  Camera,
  Heart,
  MessageCircle,
  Send,
  Trash2,
  X,
  SlidersHorizontal,
  Sun,
  ArrowLeft,
  Plus,
  UserRound,
  ImagePlus,
  CornerDownRight,
} from "lucide-react";
import type { State } from "./main";
import type { SocialItem, FeedData } from "../shared/social";
import { base64, resize, Links } from "./media";
import "./moments.css";

const base = "/api/v1/social/";
const stamp = (time: number) =>
  new Date(time).toLocaleString("zh-HK", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const errors: Record<string, string> = {
  ALREADY_REPLIED: "翔陽已經回覆咗呢句。",
  SOCIAL_MISSING: "呢則內容已經刪除。",
  LOCKED: "有關聯記憶已鎖定，請先到後台解鎖。",
  INVALID_THREAD: "原留言已移除，請重新選擇。",
  BUDGET_LIMIT: "已達預算限制，未發出請求。",
  BUSY: "翔陽仲喺度寫緊，請稍等。",
  STALE: "設定已更改，未發佈。",
  INVALID_TRANSLATION: "回覆格式有誤，未發佈。",
  INVALID_INPUT: "請檢查文字及圖片大小。",
  CONFIRM_REQUIRED: "請先確認外部服務設定。",
  PROVIDER_FAILURE: "未能連接聊天服務。",
};
type Filter = "all" | "saved" | "user" | "hinata";
export function Moments({
  initialDraft,
  consumeDraft,
  s,
  avatar,
  forward,
  refresh,
}: {
  initialDraft: string;
  consumeDraft: () => void;
  s: State;
  avatar: string;
  forward: (text: string, data?: string) => Promise<boolean>;
  refresh: () => Promise<boolean>;
}) {
  const [nickname, rename] = useState<string>(),
    [myPhoto, changePhoto] = useState<string>(),
    [limit, limitTo] = useState<number>();
  const [feed, set] = useState<FeedData>(),
    [filter, select] = useState<Filter>("all"),
    [error, warn] = useState(""),
    [busy, lock] = useState(false),
    [modal, open] = useState<"publish" | "settings" | "">(""),
    [draft, type] = useState(initialDraft),
    [pic, image] = useState(""),
    [comment, write] = useState(""),
    [reply, to] = useState<SocialItem>(),
    [zoom, enlarge] = useState("");
  useEffect(() => {
    if (initialDraft) {
      open("publish");
      consumeDraft();
    }
  }, []);
  const dialog = useRef<HTMLDialogElement>(null),
    list = useRef<HTMLDivElement>(null),
    box = useRef<HTMLInputElement>(null),
    sequence = useRef(0);
  const posting = useRef(false);
  const photo = (id: string) => feed?.items.find((item) => item.id === id)?.photoUrl || base + "photo/" + id;
  const mock = s.model.startsWith("mock-");
  const who = (actor: string) =>
    actor === "user" ? feed?.name || "我" : s.profile.名字;
  const label = {
    all: "朋友圈",
    saved: "我的收藏",
    user: who("user"),
    hinata: s.profile.名字,
  }[filter];
  const portrait = (actor: string) =>
    actor === "user" && feed?.avatar ? (
      <img
        className="face"
        alt=""
        src={"data:image/jpeg;base64," + feed.avatar}
      />
    ) : actor === "user" ? (
      <span className="meIcon">
        <UserRound />
      </span>
    ) : (
      <img className="face" alt="" src={avatar} />
    );
  function change(f: Filter) {
    select(f);
    list.current?.scrollTo(0, 0);
  }
  function close() {
    open("");
    enlarge("");
  }
  async function request(path = "posts", body?: object) {
    if (posting.current) return false;
    const n = ++sequence.current;
    if (body) {
      posting.current = true;
      lock(true);
      warn("");
    }
    try {
      const r = await fetch(
        base + path,
        body
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }
          : {},
      );
      if (r.status === 401) {
        location.reload();
        return false;
      }
      const data = await r.json();
      if (!r.ok) throw Error(data.error);
      if (sequence.current === n) set(data);
      if (body) void refresh();
      return true;
    } catch (e) {
      warn(errors[(e as Error).message] || "未能完成，請檢查連線或服務用量。");
      return false;
    } finally {
      if (body) {
        posting.current = false;
        lock(false);
      }
    }
  }
  useEffect(() => {
    void request();
    const timer = setInterval(() => {
      if (!document.hidden && !dialog.current?.open) void request();
    }, 12000);
    return () => {
      clearInterval(timer);
      sequence.current++;
    };
  }, []);
  useEffect(() => {
    if (s.conversation.socialLatest)
      localStorage.seenMoment = s.conversation.socialLatest;
  }, [s.conversation.socialLatest]);
  useEffect(() => {
    const d = dialog.current!;
    if (modal || zoom) d.showModal();
    else d.close();
  }, [modal, zoom]);
  useEffect(() => {
    if (reply) box.current?.focus();
  }, [reply]);
  const posts =
    feed?.items.filter(
      (p) =>
        !p.post &&
        (filter === "all" ||
          (filter === "saved" ? p.saved : p.actor === filter)),
    ) ?? [];
  async function generate(target?: string) {
    if (
      !mock &&
      !confirm(
        (target ? "請翔陽回覆呢則內容？" : "即刻請翔陽分享近況？") +
          " 會將朋友圈文字交畀已選聊天服務，最多一次收費請求，不會傳送圖片或私訊。",
      )
    )
      return;
    if (await request("hinata", { target, confirmExternal: !mock })) {
      close();
      if (!target) change("all");
    }
  }
  function remove(row: SocialItem) {
    if (
      confirm(
        row.post
          ? "刪除留言及相關記憶？現有回覆會保留。"
          : "刪除呢則動態、圖片、全部留言及關聯記憶？已轉發嘅私訊會保留。",
      )
    )
      void request("delete", { id: row.id, confirm: true });
  }
  function answer(row: SocialItem) {
    if (
      reply &&
      row.id !== reply.id &&
      comment &&
      !confirm("放棄未送出的留言？")
    )
      return;
    if (row.id !== reply?.id) write("");
    to(row);
    box.current?.focus();
  }
  function words(row: SocialItem) {
    return (
      <div className="momentText">
        {row.content !== "[相片]" && (
          <span lang={row.actor === "hinata" ? "ja" : undefined}>
            <Links text={row.content} />
          </span>
        )}
        {s.autoTranslate && row.translation && (
          <div className="momentTranslation">{row.translation}</div>
        )}
        {row.mock === 1 && <small>本機測試</small>}
      </div>
    );
  }
  function auto() {
    const enabled = !feed?.auto;
    const replyLimit = limit ?? feed?.replyLimit ?? 1;
    if (
      enabled &&
      !confirm(
        "開啟後，翔陽每日最多自主發文一次、回應 " +
          replyLimit +
          " 次。只會處理開啟後收到嘅動態或留言。" +
          (mock
            ? "目前使用本機測試。"
            : "關閉分頁仍可執行，每日最多 " +
              (1 + replyLimit) +
              " 次收費請求，會傳送公開記憶、朋友圈文字及人設。"),
      )
    )
      return;
    void request("settings", {
      enabled,
      replyLimit,
      confirmExternal: enabled && !mock,
    });
  }
  const alert = error && (
    <button role="alert" className="feedError" onClick={() => warn("")}>
      {error}
      <X />
    </button>
  );
  return (
    <>
      <header className="feedTop">
        {filter !== "all" && (
          <button title="返回朋友圈" onClick={() => change("all")}>
            <ArrowLeft />
          </button>
        )}
        <b>{label}</b>
        <button
          title="朋友圈設定"
          onClick={() => {
            warn("");
            open("settings");
          }}
        >
          <SlidersHorizontal />
        </button>
        <button
          className="primary"
          title="發佈動態"
          onClick={() => {
            warn("");
            open("publish");
          }}
        >
          <Plus />
          發佈
        </button>
      </header>
      <div ref={list} className="scroll moments">
        <div className="feedBody">
          <div
            className="momentCover"
            style={{ backgroundImage: `url(${s.backgroundUrl || "/api/v1/image/background"})` }}
          >
            <div>
              {filter === "user" || filter === "hinata" ? (
                portrait(filter)
              ) : (
                <>
                  {portrait("user")}
                  {portrait("hinata")}
                </>
              )}
              <b>{filter === "all" ? "我同翔陽嘅日常" : label}</b>
            </div>
          </div>
          <div className="feedFilters">
            {(["all", "hinata", "user", "saved"] as const).map((id, i) => (
              <button
                key={id}
                aria-pressed={filter === id}
                onClick={() => change(id)}
              >
                {i === 3 && <Bookmark />}
                {["全部", s.profile.暱稱 || "翔陽", "我", "收藏"][i]}
              </button>
            ))}
          </div>
          {!modal && alert}
          {feed && !feed.auto && !s.browserLocal && filter === "all" && (
            <button className="autoHint" onClick={() => open("settings")}>
              <Sun />
              翔陽自動發文及回應未開啟 · 設定
            </button>
          )}
          {!feed && !error && <p>讀取中…</p>}
          {feed && !posts.length && (
            <div className="feedEmpty">
              {filter === "saved" ? <Bookmark /> : <Camera />}
              <h3>
                {filter === "saved"
                  ? "仲未有收藏"
                  : filter === "hinata"
                    ? "翔陽仲未發過動態"
                    : "記低今日嘅小事"}
              </h3>
              {filter === "saved" ? (
                <p>按動態下方嘅書籤，之後可以喺呢度重溫。</p>
              ) : (
                <>
                  <p>呢個朋友圈暫時只有你同{s.profile.名字}。</p>
                  {filter !== "hinata" && (
                    <button className="primary" onClick={() => open("publish")}>
                      <ImagePlus />
                      分享生活
                    </button>
                  )}
                  {filter !== "user" && (
                    <button disabled={busy} onClick={() => generate()}>
                      請翔陽分享近況
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          {posts.map((p) => {
            const likes = feed!.likes.filter((x) => x.post === p.id),
              liked = likes.some((x) => x.actor === "user");
            const replies = feed!.items
              .filter((x) => x.post === p.id)
              .reverse();
            const target =
              reply && (reply.id === p.id || reply.post === p.id)
                ? reply
                : undefined;
            const last =
              [...replies].reverse().find((x) => x.actor === "user") ??
              (p.actor === "user" ? p : undefined);
            const answered =
              last &&
              replies.some(
                (comment) =>
                  comment.actor === "hinata" &&
                  comment.parent === (last.post ? last.id : null),
              );
            return (
              <article className="moment" key={p.id}>
                <div className="person">
                  <button onClick={() => change(p.actor)}>
                    {portrait(p.actor)}
                    <span>
                      <b>{who(p.actor)}</b>
                      <small>{stamp(p.created)}</small>
                    </span>
                  </button>
                  <button
                    title="刪除動態"
                    disabled={busy}
                    onClick={() => remove(p)}
                  >
                    <Trash2 />
                  </button>
                </div>
                {words(p)}
                {!!p.photo && (
                  <button
                    className="momentPic"
                    title="放大相片"
                    onClick={() => enlarge(photo(p.id))}
                  >
                    <img loading="lazy" src={photo(p.id)} alt="動態相片" />
                  </button>
                )}
                <div className="momentActions">
                  <button
                    title={liked ? "取消讚好" : "讚好"}
                    disabled={busy}
                    aria-pressed={liked}
                    onClick={() =>
                      request("reactions", { postId: p.id, liked: !liked })
                    }
                  >
                    <Heart fill={liked ? "currentColor" : "none"} />
                    {likes.length || ""}
                  </button>
                  <button title="留言" onClick={() => answer(p)}>
                    <MessageCircle />
                    {replies.length || ""}
                  </button>
                  <button
                    title="轉發給翔陽"
                    disabled={busy}
                    onClick={async () => {
                      if (
                        confirm(
                          "將動態轉發到私聊？會保留獨立副本。只將文字交給聊天服務，沿用原有收費設定。",
                        )
                      ) {
                        lock(true);
                        try {
                          const r = p.photo
                            ? await fetch(photo(p.id))
                            : undefined;
                          if (r && !r.ok) throw Error();
                          await forward(
                            "朋友圈 · " + who(p.actor) + "\n" + p.content,
                            r ? await base64(await r.blob()) : undefined,
                          );
                        } catch {
                          warn("相片未能載入，請重新整理。");
                        } finally {
                          lock(false);
                        }
                      }
                    }}
                  >
                    <Send />
                  </button>
                  <button
                    title={p.saved ? "取消收藏" : "收藏動態"}
                    disabled={busy}
                    aria-pressed={!!p.saved}
                    onClick={() =>
                      request("bookmark", { postId: p.id, saved: !p.saved })
                    }
                  >
                    <Bookmark fill={p.saved ? "currentColor" : "none"} />
                  </button>
                </div>
                {likes.length > 0 && (
                  <small>
                    {likes.map((l) => who(l.actor)).join("、")} 讚好咗
                  </small>
                )}
                {replies.map((c) => {
                  const parent = replies.find((r) => r.id === c.parent);
                  return (
                    <div className="commentLine" key={c.id}>
                      <div>
                        <b>{who(c.actor)}</b>
                        {parent && (
                          <small>
                            <CornerDownRight /> 回覆 {who(parent.actor)}「
                            {parent.content.slice(0, 22)}」
                          </small>
                        )}
                      </div>
                      {words(c)}
                      <small>
                        {stamp(c.created)}{" "}
                        <button onClick={() => answer(c)}>回覆</button>
                        <button
                          disabled={busy}
                          title="刪除留言"
                          onClick={() => remove(c)}
                        >
                          <Trash2 />
                        </button>
                      </small>
                    </div>
                  );
                })}
                {last && !answered && (
                  <button
                    className="askHinata"
                    disabled={busy}
                    onClick={() => generate(last.id)}
                  >
                    {feed?.pending.includes(p.id)
                      ? "已排隊 · 請翔陽而家回應"
                      : "請翔陽回應"}
                  </button>
                )}
                {target && (
                  <form
                    className="writeComment"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (
                        await request("comments", {
                          postId: p.id,
                          parentId: target.post ? target.id : undefined,
                          content: comment,
                          requestKey: crypto.randomUUID(),
                        })
                      ) {
                        to(undefined);
                        write("");
                      }
                    }}
                  >
                    <input
                      ref={box}
                      placeholder={
                        target.post
                          ? "回覆 " + who(target.actor) + "…"
                          : "寫留言…"
                      }
                      value={comment}
                      maxLength={600}
                      onChange={(e) => write(e.target.value)}
                    />
                    <button title="送出留言" disabled={busy || !comment.trim()}>
                      <Send />
                    </button>
                    <button
                      type="button"
                      title="取消留言"
                      onClick={() => to(undefined)}
                    >
                      <X />
                    </button>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      </div>
      <dialog
        ref={dialog}
        className="mediaSheet momentSheet"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
      >
        <div className="row">
          <b>
            {zoom ? "相片" : modal === "settings" ? "朋友圈設定" : "分享生活"}
          </b>
          <button title="關閉視窗" onClick={close}>
            <X />
          </button>
        </div>
        {zoom ? (
          <img src={zoom} alt="放大相片" />
        ) : modal === "settings" ? (
          <>
            <p>只有你同{s.profile.名字}。日向用日文發佈，譯文跟隨聊天設定。</p>
            <label>
              每日自動回應上限（關閉後可調整）
              <select
                aria-label="每日自動回應上限"
                disabled={busy || feed?.auto}
                value={limit ?? feed?.replyLimit ?? 1}
                onChange={(e) => limitTo(Number(e.target.value))}
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} 次
                  </option>
                ))}
              </select>
            </label>
            <button
              disabled={busy || s.browserLocal}
              className={feed?.auto ? "active" : ""}
              onClick={auto}
            >
              <Sun />
              自動發文及回應 · {feed?.auto ? "開" : "關"}
            </button>
            <small>
              {s.browserLocal
                ? "瀏覽器關閉期間不能可靠執行自動發文或回應；目前只支援手動邀請。"
                : "按翔陽當地時間每日最多一篇近況。佢可以只讚好或保持安靜。未選用外部服務時使用本機測試。"}
            </small>
            <button
              disabled={busy}
              className="primary"
              onClick={() => generate()}
            >
              即刻請翔陽分享近況
            </button>
            <details>
              <summary>我嘅顯示名同頭像</summary>
              <label>
                朋友圈顯示名
                <input
                  maxLength={22}
                  value={nickname ?? feed?.name ?? "我"}
                  onChange={(e) => rename(e.target.value)}
                />
              </label>
              {(myPhoto ?? feed?.avatar) && (
                <>
                  <img
                    className="face"
                    alt="頭像預覽"
                    src={"data:image/jpeg;base64," + (myPhoto ?? feed?.avatar)}
                  />
                  <button onClick={() => changePhoto("")}>移除頭像</button>
                </>
              )}
              <label>
                選擇頭像
                <input
                  type="file"
                  accept="image/*"
                  disabled={busy}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    lock(true);
                    try {
                      changePhoto(await resize(f, 220));
                    } catch {
                      warn("未能讀取頭像。");
                    } finally {
                      lock(false);
                    }
                  }}
                />
              </label>
              <button
                disabled={busy}
                onClick={async () => {
                  if (
                    await request("profile", {
                      name: nickname ?? feed?.name ?? "我",
                      avatar: myPhoto,
                    })
                  ) {
                    rename(undefined);
                    changePhoto(undefined);
                    close();
                  }
                }}
              >
                儲存個人資料
              </button>
            </details>
            {feed?.lastError && (
              <p>
                {errors[feed.lastError] ||
                  "上次自動互動未完成，請檢查服務與用量。"}
              </p>
            )}
          </>
        ) : modal === "publish" ? (
          <>
            <textarea
              placeholder="今日有咩想分享？"
              rows={5}
              value={draft}
              maxLength={1800}
              onChange={(e) => type(e.target.value)}
            />
            {pic && (
              <>
                <img src={"data:image/jpeg;base64," + pic} alt="動態預覽" />
                <button onClick={() => image("")}>移除相片</button>
              </>
            )}
            <label className="pickPhoto">
              <ImagePlus />
              加入相片
              <input
                aria-label="動態相片"
                type="file"
                accept="image/*"
                disabled={busy}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  lock(true);
                  try {
                    image(await resize(f));
                  } catch {
                    warn("請選擇 25 MB 內可讀取嘅相片。");
                  } finally {
                    lock(false);
                  }
                }}
              />
            </label>
            <small>
              只有你同翔陽睇到。相片保存在本機，翔陽只讀到文字說明。
              {feed?.auto && !mock && "已啟用自動回應，可能產生費用。"}
            </small>
            <button
              className="primary"
              disabled={busy || !(draft.trim() || pic)}
              onClick={async () => {
                if (
                  await request("posts", {
                    content: draft,
                    photo: pic || undefined,
                    requestKey: crypto.randomUUID(),
                  })
                ) {
                  close();
                  type("");
                  image("");
                  change("all");
                }
              }}
            >
              發佈到朋友圈
            </button>
          </>
        ) : null}
        {modal && alert}
      </dialog>
    </>
  );
}
