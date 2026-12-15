import { Companion } from "./companion";
import { GeminiSettings } from "./gemini-settings";
import { providerMessage } from "../shared/provider-error";
import { Moments } from "./moments";
import {
  DiscoveryPreview,
  type Result,
  FishSettings,
  Listen,
  FileView,
  MediaDialog,
  Links,
  type Tool,
} from "./media";
import { Mic, Phone, Globe } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Languages,
  MessageCircle,
  Images,
  Headphones,
  BookHeart,
  Settings2,
  Moon,
  Sun,
  Search,
  Bookmark,
  Ellipsis,
  Smile,
  Send,
  Reply,
  X,
  ArrowLeft,
  Lock,
  Unlock,
  Trash2,
  Pencil,
  Plus,
  ChevronRight,
  Volleyball,
  CloudSun,
  Heart,
  LogOut,
  CheckCheck,
} from "lucide-react";
import "./style.css";
const discoveryStatus: Record<string, string> = {
  SHARED: "已分享",
  NO_IDEA: "翔陽今次冇提出搜尋詞。",
  NO_RESULTS: "搜尋服務冇搵到符合關鍵字嘅結果。",
  ALREADY_SHARED: "搵到嘅內容之前已經分享過。",
  UNVERIFIED_RESULTS: "搜尋結果缺少可核實嘅來源或資料。",
  DECLINED_SHARE: "搵到資料，但翔陽今次冇揀到適合分享嘅內容。",
  INVALID_QUERY: "選題格式或搜尋詞無效，未進行搜尋。",
  INVALID_PICK: "揀選嘅結果編號無效，未發送。",
  INVALID_DISCOVERY: "分享內容格式有誤，未發送。",
  SEARCH_FAILED: "暫時連唔到搜尋服務。",
};
type Profile = Record<string, string>;
export type Message = {
  article?: string;
  assetUrl?: string;
  medium?: string;
  japanese?: string;
  translation?: string;
  id: string;
  actor: string;
  content: string;
  created: number;
  saved: number;
  reply?: string;
};
type Memory = {
  fromMessage?: string;
  id?: string;
  content: string;
  original?: string;
  source?: string;
  kind: string;
  importance: number;
  locked?: number;
  scope: string;
  occurred?: number;
  event?: string;
  edited?: number;
};
type Settings = {
  temperature: number;
  maxTokens: number;
  contextBytes: number;
  dailyHKD: number;
  monthlyHKD: number;
};
export type State = {
  browserLocal?: boolean;
  avatarUrl?: string;
  backgroundUrl?: string;
  speech: {
    recognition: boolean;
    fish: boolean;
    voiceId: string;
    preferred: boolean;
    blocked: boolean;
  };
  revision: string;
  conversation: {
    socialLatest: string;
    pending: boolean;
    typing: boolean;
    last: string;
    error: string | null;
    discovery: boolean;
    followups: boolean;
  };
  autoTranslate: boolean;
  providers: {
    lastDiscovery?: { at: number; code: string; manual: boolean };
    credentials: Record<
      "deepseek" | "qwen" | "fish" | "gemini",
      "empty" | "saved" | "environment"
    >;
    blocked: boolean;
    settings: Settings;
    models: { id: string; status: string }[];
    spent: { day: number; month: number; total: number };
    calls: {
      id: number;
      model: string;
      hkd: number;
      status: string;
      purpose: string;
      inputTokens: number | null;
      outputTokens: number | null;
    }[];
  };
  secured: boolean;
  version: number;
  profile: Profile;
  draft: Profile | null;
  versions: { version: number; body: string; created: number }[];
  model: string;
  messages: Message[];
  memories: Memory[];
  count: number;
  usage: {
    id: number;
    model: string;
    version: number;
    inputChars: number;
    outputChars: number;
    elapsed: number;
    created: number;
  }[];
};
type Act = (body: object) => Promise<boolean>;
const nav = ["聊天", "朋友圈", "陪伴", "共同回憶"],
  icons = [MessageCircle, Images, Headphones, BookHeart];
const browserLocal = document.documentElement.dataset.runtime === "browser";
const adminHref = browserLocal ? location.pathname + "#admin" : "/admin";
const homeHref = browserLocal ? location.pathname : "/";
const adminSectionHref = (section: string) =>
  browserLocal ? location.pathname + "#admin/" + encodeURIComponent(section) : "/admin#" + section;
const date = (t: number) => new Date(t).toLocaleDateString("zh-HK"),
  time = (t: number) =>
    new Date(t).toLocaleTimeString("zh-HK", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
const empty: Memory = {
  content: "",
  kind: "偏好",
  importance: 8,
  scope: "private",
};
function App() {
  const [mediaDraft, setMediaDraft] = useState("");
  const [preview, setPreview] = useState<Result[]>();
  const [routeHash, setRouteHash] = useState(location.hash);
  const [s, set] = useState<State>(),
    [login, auth] = useState(false),
    [error, fail] = useState(""),
    [page, go] = useState(
      location.hash === "#moments"
        ? 1
        : location.hash === "#companion" ||
            /[?&](url|text)=/.test(location.search)
          ? 2
          : 0,
    ),
    [dark, theme] = useState(localStorage.theme === "dark"),
    [img, refresh] = useState(0);
  const serial = useRef(0);
  const admin = browserLocal ? routeHash.startsWith("#admin") : location.pathname === "/admin";
  useEffect(() => {
    if (!browserLocal) return;
    const changed = () => setRouteHash(location.hash);
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  useEffect(() => {
    if (!admin)
      history.replaceState(
        null,
        "",
        location.pathname +
          (page === 1 ? "#moments" : page === 2 ? "#companion" : ""),
      );
  }, [page, admin]);
  async function request(url: string, body?: object) {
    try {
      const sequence = ++serial.current;
      fail("");
      const r = await fetch(
        "/api/v1/" + url,
        body
          ? {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...(url === "messages"
                  ? { "Idempotency-Key": crypto.randomUUID() }
                  : {}),
              },
              body: JSON.stringify(body),
            }
          : {},
      );
      if (r.status === 401) {
        sessionStorage.removeItem("draft");
        auth(true);
        if (url === "login") fail("密碼不正確");
        return false;
      }
      if (!r.ok) {
        const code = (await r.json().catch(() => ({}))).error;
        const errors: Record<string, string> = {
          PROVIDER_DISABLED: "外部服務已關閉，請在後台切回本機模式。",
          PROVIDER_FAILURE: "外部服務未完成回覆，請先查看後台預留費用。",
          ...providerMessage,
          BUDGET_LIMIT: "已達預算限制，未發出請求。",
          CONTEXT_LIMIT: "內容超出上下文限制，請調整設定。",
          HISTORY_CHANGED: "資料已變更，請重新整理後再確認。",
          DISCOVERY_MODEL: "請先到後台「服務與用量」連接並選用聊天服務。",

          ...discoveryStatus,

          BUSY: "正在處理另一項操作，請稍後再試。",
        };
        if (url === "providers/credentials")
          throw Error("儲存失敗，請檢查 API Key 及工作區 ID。");
        if (errors[code]) throw Error(errors[code]);
        throw Error(
          r.status === 429
            ? "請一分鐘後再試"
            : "操作失敗，請檢查欄位、重複內容或鎖定狀態。",
        );
      }
      if (url === "login" || url === "logout") {
        sessionStorage.removeItem("draft");
        location.reload();
        return true;
      }
      const snapshot = await r.json();
      if (sequence === serial.current) {
        if (snapshot.preview) setPreview(snapshot.preview);
        delete snapshot.preview;
        set(snapshot);
      }
      return true;
    } catch (e) {
      fail(
        e instanceof TypeError
          ? "連線中斷，請檢查本機服務。"
          : String((e as Error).message),
      );
      return false;
    }
  }
  useEffect(() => {
    void request("state");
  }, []);
  useEffect(() => {
    if (!s || admin || login) return;
    let cancelled = false,
      busy = false;
    const poll = async () => {
      if (busy || document.hidden) return;
      busy = true;
      const start = serial.current;
      try {
        const r = await fetch("/api/v1/messages/status");
        if (r.status === 401) {
          auth(true);
          return;
        }
        if (!r.ok) return;
        const update: State["conversation"] = await r.json();
        if (cancelled || start !== serial.current) return;
        if (
          update.socialLatest !== s.conversation.socialLatest ||
          update.last !== s.conversation.last ||
          update.error !== s.conversation.error ||
          (s.conversation.pending && !update.pending)
        ) {
          const response = await fetch("/api/v1/state");
          if (!response.ok) return;
          const next = await response.json();
          if (!cancelled && start === serial.current) set(next);
        } else if (update.typing !== s.conversation.typing)
          set({ ...s, conversation: update });
      } catch {
        /* Retry the local status read only. Never resend a chat. */
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(poll, s.conversation.pending ? 450 : 15000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [s, admin, login]);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.theme = dark ? "dark" : "light";
  }, [dark]);
  const act: Act = (b) => {
    const paths: Record<string, string> = {
      voiceDefault: "preferences/voice",
      credentials: "providers/credentials",
      translation: "preferences/translation",
      chat: "messages/send",
      discoverNow: "discovery/now",
      discovery: "preferences/discovery",
      followups: "preferences/followups",
      save: "messages/bookmark",
      draft: "profiles/draft",
      publish: "profiles/publish",
      image: "images",
      model: "providers/select",
      settings: "providers/settings",
      memory: "memories",
      lock: "memories/lock",
      delete: "memories/delete",
      clear: "history/clear",
      removeMessage: "messages/delete",
    };
    const { type, ...body } = b as { type: string };
    return request(paths[type], body);
  };
  const warn = error && (
    <button className="toast" onClick={() => fail("")}>
      {error} ×
    </button>
  );
  if (login)
    return (
      <form
        className="login"
        onSubmit={(e) => {
          e.preventDefault();
          void request("login", {
            password: new FormData(e.currentTarget).get("password"),
          });
        }}
      >
        <Brand />
        <input
          required
          type="password"
          placeholder="私人密碼"
          name="password"
        />
        <button className="primary">登入</button>
        {warn}
      </form>
    );
  if (!s) return <center>正在連線…{warn}</center>;
  const toggle = (
    <button title="切換主題" onClick={() => theme(!dark)}>
      {dark ? <Sun /> : <Moon />}
      <span>{dark ? "淺色模式" : "深色模式"}</span>
    </button>
  );
  const avatar = s.avatarUrl || "/api/v1/image/avatar?v=" + img;
  return (
    <>
      {warn}
      {preview && (
        <DiscoveryPreview items={preview} close={() => setPreview(undefined)} />
      )}
      {admin ? (
        <Admin
          {...{ s, act, avatar, refresh }}
          exit={
            s.secured && (
              <button onClick={() => request("logout", {})}>
                <LogOut />
                登出
              </button>
            )
          }
        />
      ) : (
        <div className="app">
          <aside>
            <Brand />
            <nav>
              {nav.map((label, i) => {
                const Icon = icons[i];
                return (
                  <button
                    key={i}
                    className={page === i ? "active" : ""}
                    onClick={() => go(i)}
                  >
                    <Icon fill={page === i ? "currentColor" : "none"} />
                    {label}
                    {i === 1 &&
                      page !== 1 &&
                      s.conversation.socialLatest &&
                      localStorage.seenMoment !==
                        s.conversation.socialLatest && (
                        <span className="momentDot" aria-label="新動態" />
                      )}
                  </button>
                );
              })}
            </nav>
            <footer>
              {toggle}
              <a href={adminHref}>
                <Settings2 />
                管理後台
              </a>
            </footer>
          </aside>
          <main>
            {page === 0 ? (
              <Chat {...{ s, act, avatar, toggle, go }} />
            ) : page === 1 ? (
              <Moments
                initialDraft={mediaDraft}
                consumeDraft={() => setMediaDraft("")}
                s={s}
                avatar={avatar}
                refresh={() => request("state")}
                forward={async (content, data) => {
                  const sent = await act({
                    type: "chat",
                    content,
                    attachment: data
                      ? { kind: "image", data, vision: false }
                      : undefined,
                    requestKey: crypto.randomUUID(),
                  });
                  if (sent) go(0);
                  return sent;
                }}
              />
            ) : (
              <>
                {page === 3 && (
                  <header>
                    <b>{nav[page]}</b>
                    <a href={adminHref} title="管理後台">
                      <Settings2 />
                    </a>
                  </header>
                )}
                {page === 3 ? (
                  <div className="scroll padded">
                    <h3>收藏訊息</h3>
                    {s.messages
                      .filter((m) => m.saved)
                      .map((m) => (
                        <article key={m.id}>
                          <button
                            className="right"
                            title="取消收藏"
                            onClick={() => act({ type: "save", id: m.id })}
                          >
                            <Bookmark fill="currentColor" />
                          </button>
                          <small>
                            {date(m.created)} ·{" "}
                            {m.actor === "user" ? "我" : s.profile.名字}
                          </small>
                          <p>
                            <Line message={m} translate={s.autoTranslate} />
                          </p>
                        </article>
                      ))}
                    {!s.messages.some((m) => m.saved) && (
                      <p>在聊天中點選訊息旁的書籤即可收藏。</p>
                    )}
                    <h3>我們記得的事</h3>
                    {s.memories.map((m) => (
                      <article key={m.id}>
                        <small>
                          {date(m.occurred!)} · {m.kind}
                        </small>
                        <p>{m.content}</p>
                      </article>
                    ))}
                    {!s.memories.length && <p>試著告訴日向你喜歡什麼。</p>}
                  </div>
                ) : (
                  <Companion
                browserLocal={browserLocal}
                    speech={s.speech}
                    share={(draft) => {
                      setMediaDraft(draft);
                      go(1);
                    }}
                    translate={s.autoTranslate}
                    model={s.model}
                    refresh={() => {
                      void request("state");
                    }}
                  />
                )}
              </>
            )}
          </main>
        </div>
      )}
    </>
  );
}
function Brand() {
  return (
    <div className="brand">
      <img src={browserLocal ? "./mark.svg" : "/mark.svg"} />
      ACROSS WORLDS
    </div>
  );
}
function Line({
  message: m,
  translate,
}: {
  message: Message;
  translate: boolean;
}) {
  return (
    <>
      <FileView m={m} />
      {m.japanese ? (
        <span lang="ja">{m.japanese}</span>
      ) : m.actor === "user" ? (
        <Links text={m.content} />
      ) : (
        m.content
      )}
      {translate && m.translation && (
        <span className="translation" lang="zh-Hant">
          {m.translation}
        </span>
      )}
    </>
  );
}
function CharacterClock({ zone }: { zone: string }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10000);
    return () => clearInterval(timer);
  }, []);
  try {
    return (
      <small>
        {zone === "Asia/Tokyo" ? "日本" : zone} ·{" "}
        {new Intl.DateTimeFormat("en-GB", {
          timeZone: zone,
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        }).format(now)}
      </small>
    );
  } catch {
    return null;
  }
}
type EraseTarget = "messages" | "memories" | "both" | Message;
function ClearDialog({
  s,
  target,
  act,
  close,
}: {
  s: State;
  target: EraseTarget;
  act: Act;
  close: (ok: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [extra, choose] = useState(false),
    [busy, setBusy] = useState(false);
  const [snapshot] = useState(s);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const single = typeof target === "object";
  const locked = snapshot.memories.filter((m) => m.locked).length;
  const linked = single
    ? snapshot.memories.filter((m) => m.event === target.id)
    : [];
  const title = single
    ? "刪除訊息"
    : { messages: "清空聊天", memories: "清空記憶", both: "清空聊天及記憶" }[
        target
      ];
  const scope = single
    ? linked.some((m) => !m.locked)
      ? "同時刪除由這則訊息建立的未鎖定記憶"
      : ""
    : target !== "messages" && locked
      ? "包括 " + locked + " 則已鎖定記憶"
      : "";
  async function submit() {
    setBusy(true);
    const success = await act(
      single
        ? { type: "removeMessage", id: target.id, forgetLinked: extra }
        : {
            type: "clear",
            target,
            confirm: true,
            revision: snapshot.revision,
            includeLocked: extra,
          },
    );
    close(success);
  }
  return (
    <dialog
      className="erase"
      ref={ref}
      aria-labelledby="erase-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close(false);
      }}
    >
      <h3 id="erase-title">{title}？</h3>
      {single ? (
        <>
          <blockquote>{target.japanese || target.content}</blockquote>
          <p>
            會移除這則訊息、翻譯、收藏和引用連結。其他訊息仍會保留。
            {linked.length > 0 && "相關記憶預設保留。"}
          </p>
        </>
      ) : (
        <>
          {target !== "memories" && (
            <p>
              將刪除全部 {snapshot.messages.length}{" "}
              則訊息，包括翻譯、收藏及引用。
              {target === "messages" && "已建立的記憶仍會保留，日向仍可提起。"}
            </p>
          )}
          {target !== "messages" && (
            <p>
              將刪除全部未鎖定記憶及舊版本。
              {target === "memories" && "聊天紀錄和收藏仍會保留。"}
              {locked > 0 && "鎖定記憶預設保留。"}
            </p>
          )}
        </>
      )}
      {scope && (
        <label>
          <input
            type="checkbox"
            checked={extra}
            onChange={(e) => choose(e.target.checked)}
          />
          {scope}
        </label>
      )}
      <small>同時取消待發的補充訊息。操作無法復原，不會修改既有備份。</small>
      <div className="row">
        <button autoFocus disabled={busy} onClick={() => close(false)}>
          取消
        </button>
        <button className="danger" disabled={busy} onClick={submit}>
          {single ? "確認刪除" : "確認清空"}
        </button>
      </div>
    </dialog>
  );
}

function Chat({
  s,
  act,
  avatar,
  toggle,
  go,
}: {
  s: State;
  act: Act;
  avatar: string;
  toggle: React.ReactNode;
  go: (n: number) => void;
}) {
  const [discovering, setDiscovering] = useState(false);
  const [tool, openTool] = useState<Tool>();
  const [eraseTarget, erase] = useState<EraseTarget>();
  const [panel, show] = useState(""),
    [q, search] = useState(""),
    [text, type] = useState<string>(sessionStorage.draft || ""),
    [quote, reply] = useState<Message>(),
    [pending, busy] = useState(false);
  const list = useRef<HTMLDivElement>(null),
    input = useRef<HTMLTextAreaElement>(null);
  const togglePanel = (k: string) => show(panel === k ? "" : k);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [s.messages.length]);
  useEffect(() => {
    sessionStorage.draft = text;
  }, [text]);
  const lastTyped = useRef(0);
  function typing(value: string) {
    type(value);
    if (
      !value ||
      (!s.conversation.pending && !s.conversation.discovery) ||
      Date.now() - lastTyped.current < 900
    )
      return;
    lastTyped.current = Date.now();
    void fetch("/api/v1/messages/typing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    }).catch(() => {});
  }
  async function send() {
    if (!text.trim() || pending) return;
    busy(true);
    lastTyped.current = 0;
    const sent = text;
    const topic = sent
      .trim()
      .match(
        /^(?:(?:日向|翔陽)[、，, ]*)?(?:幫我|幫手|請你|可唔可以幫我|請|上網)?(?:上網)?(?:搵吓|搵下|搵|搜尋|搜一搜|查一下|查吓|查下|搜下|搜|找一下|找|查一查|查|search\s+|調べて)[:：\s]*(.{1,120}?)?[？?。！!]*$/i,
      )?.[1]
      ?.trim();
    const lookup =
      topic &&
      !/https?:|@/.test(topic) &&
      confirm(
        "畀日向用中文維基百科搜尋「" + topic + "」？取消會當普通訊息送出。",
      );
    type("");
    input.current?.focus();
    if (
      await act({
        type: "chat",
        content: sent,
        attachment: lookup ? { kind: "lookup", query: topic } : undefined,
        reply: quote?.id,
        requestKey: crypto.randomUUID(),
      })
    ) {
      reply(undefined);
      show("");
    } else type((current) => sent + (current ? "\n" + current : ""));
    busy(false);
  }
  const jump = (id: string) => {
    show("");
    const el = document.getElementById(id);
    el?.scrollIntoView({ block: "center" });
    el?.animate([{ opacity: 0.2 }, { opacity: 1 }], 600);
  };
  return (
    <>
      <header>
        <button
          className="profile-link"
          title="查看個人資料"
          onClick={() => togglePanel("profile")}
        >
          <img className="avatar" src={avatar} />
        </button>
        <div>
          <b>{s.profile.名字}</b>
          <small className="status">
            <i />
            {s.conversation.typing
              ? "正在輸入…"
              : s.model.startsWith("mock-")
                ? "本機測試模式"
                : s.providers.models.find((x) => x.id === s.model)?.status ===
                    "ready"
                  ? "私人對話"
                  : "服務未連接"}
          </small>
        </div>
        <div className="tools">
          <button
            title="語音通話"
            onClick={() => {
              show("");
              openTool("call");
            }}
          >
            <Phone />
          </button>
          <button
            className={s.autoTranslate ? "active" : ""}
            aria-pressed={s.autoTranslate}
            title={s.autoTranslate ? "收起繁中翻譯" : "顯示繁中翻譯"}
            onClick={() =>
              act({ type: "translation", enabled: !s.autoTranslate })
            }
          >
            <Languages />
          </button>
          <button title="搜尋訊息" onClick={() => togglePanel("search")}>
            <Search />
          </button>
          <button title="收藏訊息" onClick={() => go(3)}>
            <Bookmark />
          </button>
          <button title="更多" onClick={() => togglePanel("menu")}>
            <Ellipsis />
          </button>
        </div>
        {tool && (
          <MediaDialog
            tool={tool}
            close={() => openTool(undefined)}
            s={s}
            avatar={avatar}
            send={async (content, attachment) => {
              const ok = await act({
                type: "chat",
                content,
                attachment,
                requestKey: crypto.randomUUID(),
                reply: tool === "call" ? undefined : quote?.id,
              });
              if (ok) reply(undefined);
              return ok;
            }}
          />
        )}
        {panel === "clear" && (
          <section className="popover">
            <button onClick={() => show("menu")}>
              <ArrowLeft />
              返回
            </button>
            {(["messages", "memories", "both"] as const).map((t, i) => (
              <button
                key={t}
                className="remove"
                disabled={t === "messages" && !s.messages.length}
                onClick={() => {
                  show("");
                  erase(t);
                }}
              >
                {["清空聊天", "清空記憶", "清空聊天及記憶"][i]}
              </button>
            ))}
          </section>
        )}
        {panel === "profile" && (
          <section className="popover identity">
            <button
              className="right"
              title="關閉個人資料"
              onClick={() => show("")}
            >
              <X />
            </button>
            <img className="avatar" src={avatar} />
            <strong>{s.profile.名字}</strong>
            <small>
              {[
                s.profile.年齡 && s.profile.年齡 + " 歲",
                s.profile.生日 && "生日 " + s.profile.生日,
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
            {s.profile.角色時區 && <CharacterClock zone={s.profile.角色時區} />}
            <p>{s.profile.人生階段及身份}</p>
          </section>
        )}
        {eraseTarget && (
          <ClearDialog
            s={s}
            act={act}
            target={eraseTarget}
            close={(ok) => {
              if (ok) {
                if (
                  eraseTarget === "both" ||
                  eraseTarget === "messages" ||
                  (typeof eraseTarget === "object" &&
                    quote?.id === eraseTarget.id)
                )
                  reply(undefined);
                search("");
              }
              erase(undefined);
            }}
          />
        )}
        {panel === "menu" && (
          <section className="popover">
            {toggle}
            <button
              disabled={browserLocal}
              onClick={() =>
                act({ type: "followups", enabled: !s.conversation.followups })
              }
            >
              <MessageCircle />
              稍後補充 · {browserLocal ? "待接入" : s.conversation.followups ? "開" : "關"}
            </button>
            <button
              disabled={browserLocal}
              onClick={() => {
                const enabled = !s.conversation.discovery;
                if (
                  enabled &&
                  !confirm(
                    "開啟日向自動探索？每天最多一次，會使用已選聊天服務決定搜尋詞及撰寫分享，最多額外兩次收費請求。關閉分頁後仍可執行。日向可以從對話延伸，生成嘅關鍵字會交畀佢選擇嘅服務（Apple、Open Library、Hacker News 搜尋或維基）。",
                  )
                )
                  return;
                void act({
                  type: "discovery",
                  enabled,
                  confirmExternal: enabled,
                });
              }}
            >
              <Globe />
              日向主動搵資料 · {browserLocal ? "待接入" : s.conversation.discovery ? "開" : "關"}
            </button>
            <button
              disabled={browserLocal || discovering || s.conversation.pending}
              onClick={async () => {
                if (
                  !s.model.startsWith("mock-") &&
                  !confirm(
                    "由日向自己揀搜尋詞同服務（Apple、Open Library、Hacker News 搜尋或維基），會搜尋最多兩組關鍵字。佢冇揀中時可以預覽結果。今次最多使用兩次收費聊天請求，冇分享亦可能有費用。只試一次？",
                  )
                )
                  return;
                setDiscovering(true);
                if (await act({ type: "discoverNow", confirmExternal: true }))
                  show("");
                setDiscovering(false);
              }}
            >
              <CloudSun />
              {discovering
                ? "翔陽搵緊資料…"
                : s.conversation.pending
                  ? "等回覆後再試分享"
                  : "主動分享 · 即刻試一次"}
            </button>
            <button onClick={() => show("clear")}>
              <Trash2 />
              清除紀錄
            </button>
            <a href={adminSectionHref("記憶")}>
              <Plus />
              補充記憶
            </a>
            <a href={adminSectionHref("聲音")}>
              <Headphones />
              日向聲音
            </a>
            <a href={adminSectionHref("外觀")}>
              <Images />
              更換圖片
            </a>
            <a href={adminHref}>
              <Settings2 />
              管理後台
            </a>
          </section>
        )}
      </header>
      <div
        className="scene"
        style={{
          backgroundImage:
            `linear-gradient(var(--shade),var(--shade)),url(${s.backgroundUrl || "/api/v1/image/background"})`,
        }}
        onClick={() => show("")}
      >
        {panel === "search" && (
          <section className="results" onClick={(e) => e.stopPropagation()}>
            <div className="row">
              <input
                autoFocus
                placeholder="搜尋聊天紀錄"
                value={q}
                onChange={(e) => search(e.target.value)}
              />
              <button title="關閉" onClick={() => show("")}>
                <X />
              </button>
            </div>
            {q &&
              s.messages
                .filter((m) =>
                  [m.content, m.japanese, m.translation].some((v) =>
                    v?.includes(q),
                  ),
                )
                .reverse()
                .map((m) => (
                  <button key={m.id} onClick={() => jump(m.id)}>
                    <small>{date(m.created)}</small>
                    <Line message={m} translate={s.autoTranslate} />
                  </button>
                ))}
            {q &&
              !s.messages.some((m) =>
                [m.content, m.japanese, m.translation].some((v) =>
                  v?.includes(q),
                ),
              ) && <p>找不到相關訊息</p>}
          </section>
        )}
        <div className="scroll thread" ref={list}>
          {s.messages.map((m, i) => {
            const mine = m.actor === "user",
              last = s.messages[i - 1],
              day = !last || date(m.created) !== date(last.created),
              group =
                !day &&
                last.actor === m.actor &&
                m.created - last.created < 180000;
            const original =
              m.reply && s.messages.find((x) => x.id === m.reply);
            return (
              <React.Fragment key={m.id}>
                {day && (
                  <div className="day">
                    {date(m.created) === date(Date.now())
                      ? "今天"
                      : date(m.created)}
                  </div>
                )}
                <div
                  id={m.id}
                  className={
                    "msg " + (mine ? "mine " : "") + (group ? "group" : "")
                  }
                >
                  {!mine && <img className="avatar" src={avatar} />}
                  <div className="bubble">
                    {original && (
                      <button
                        className="quoted"
                        onClick={() => jump(original.id)}
                      >
                        {original.content.slice(0, 70)}
                      </button>
                    )}
                    <Line message={m} translate={s.autoTranslate} />
                    {!mine && m.japanese && (
                      <Listen
                        id={m.id}
                        fish={s.speech.fish}
                        preferred={s.speech.preferred}
                        text={m.japanese}
                      />
                    )}
                  </div>
                  <div className="meta">
                    <div>
                      <button
                        title="引用"
                        onClick={() => {
                          reply(m);
                          input.current?.focus();
                        }}
                      >
                        <Reply />
                      </button>
                      <button
                        title={m.saved ? "取消收藏" : "收藏"}
                        onClick={() => act({ type: "save", id: m.id })}
                      >
                        <Bookmark fill={m.saved ? "currentColor" : "none"} />
                      </button>
                      {mine && (
                        <a
                          title="加入記憶"
                          href={"/admin?remember=" + m.id + "#記憶"}
                        >
                          <BookHeart />
                        </a>
                      )}
                      <button
                        className="remove"
                        title="刪除訊息"
                        onClick={() => erase(m)}
                      >
                        <Trash2 />
                      </button>
                    </div>
                    <small>
                      {mine && <CheckCheck size={14} />}
                      {time(m.created)}
                    </small>
                  </div>
                </div>
              </React.Fragment>
            );
          })}
        </div>
        <div className="dock" onClick={(e) => e.stopPropagation()}>
          {s.conversation.error && (
            <div className="quote" role="alert">
              訊息已保存，暫時未能回覆。
              {s.conversation.error === "BUDGET_LIMIT"
                ? "已達預算上限。"
                : s.conversation.error === "CONTEXT_LIMIT"
                  ? "訊息太長，請分開傳送。"
                  : providerMessage[s.conversation.error] || "可在後台檢查服務狀態。"}
              不會自動重試。
            </div>
          )}
          {s.messages.length <= 2 && !text && !quote && (
            <div className="ideas">
              {[
                ["今天的練習", "今天練習得怎麼樣？"],
                ["分享日常", "我今天"],
                ["聊聊喜好", "我喜歡"],
              ].map(([label, t], i) => (
                <button
                  key={label}
                  onClick={() => {
                    type(t);
                    input.current?.focus();
                  }}
                >
                  {React.createElement([Volleyball, CloudSun, Heart][i])}
                  {label}
                </button>
              ))}
            </div>
          )}
          {quote && (
            <div className="quote row">
              <span>{quote.content.slice(0, 55)}</span>
              <button title="取消引用" onClick={() => reply(undefined)}>
                <X />
              </button>
            </div>
          )}
          {panel === "emoji" && (
            <div className="emoji">
              {"😆 🏐 ☀️ 🧡 🥰 😭 😴 🙌 🍙 ✨ 😂 🥹".split(" ").map((e) => (
                <button
                  key={e}
                  onClick={() => {
                    type(text + e);
                    show("");
                    input.current?.focus();
                  }}
                >
                  {e}
                </button>
              ))}
            </div>
          )}
          {panel === "add" && (
            <div className="attachTray">
              <button
                onClick={() => {
                  show("");
                  openTool("photo");
                }}
              >
                <Images />
                相片
              </button>
              <button
                onClick={() => {
                  show("");
                  openTool("web");
                }}
              >
                <Globe />
                聯網搜尋及分享
              </button>
              <button onClick={() => togglePanel("emoji")}>
                <Smile />
                表情
              </button>
            </div>
          )}
          <div className="composer">
            <button title="分享" onClick={() => togglePanel("add")}>
              <Plus />
            </button>
            <button
              className="emojiBtn"
              title="表情"
              onClick={() => togglePanel("emoji")}
            >
              <Smile />
            </button>
            <textarea
              ref={input}
              rows={1}
              placeholder="輸入訊息…"
              maxLength={4000}
              value={text}
              onFocus={() => show("")}
              onChange={(e) => typing(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  e.keyCode !== 229
                ) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <button
              title="語音訊息"
              onClick={() => {
                show("");
                openTool("voice");
              }}
            >
              <Mic />
            </button>
            <button
              title="傳送"
              className="send"
              disabled={pending || !text.trim()}
              onClick={send}
            >
              <Send />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
function Admin({
  s,
  act,
  avatar,
  refresh,
  exit,
}: {
  s: State;
  act: Act;
  avatar: string;
  refresh: React.Dispatch<React.SetStateAction<number>>;
  exit: React.ReactNode;
}) {
  const adminTabFromHash = () =>
    decodeURIComponent(location.hash.slice(browserLocal ? "#admin/".length : 1)) || "人格";
  const [clearing, clear] = useState(false);
  const [config, configure] = useState(s.providers.settings);
  const [probe, checking] = useState("");
  async function exportBrowser() {
    const response = await fetch("/api/v1/export");
    if (!response.ok) return say("未能匯出，請稍後再試。");
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `across-worlds-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function importBrowser(file?: File) {
    if (!file) return;
    if (file.size > 25_000_000) return say("備份檔超過 25 MB，無法匯入。");
    if (!confirm("匯入會取代目前瀏覽器資料。請先匯出備份。繼續？")) return;
    try {
      const body = JSON.parse(await file.text());
      const response = await fetch("/api/v1/import", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      if (!response.ok) throw Error();
      location.reload();
    } catch { say("匯入失敗，請檢查備份檔格式。"); }
  }
  async function check(model: string) {
    const paid = !model.startsWith("mock-");
    if (paid && !confirm("將傳送固定測試文字，可能產生費用。確定測試？"))
      return;
    checking("測試中…");
    try {
      const r = await fetch("/api/v1/providers/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, confirmExternal: paid }),
      });
      const data = await r.json();
      const explain: Record<string, string> = {
        INVALID_KEY: "金鑰無效，請更換 API Key",
        NO_CREDIT: "供應商帳戶餘額不足",
        ACCESS_DENIED: "請檢查帳戶權限及服務地區",
        PROVIDER_NOT_FOUND: "請檢查工作區及模型是否可用",
        PROVIDER_BUSY: "供應商限流，請稍後再試",
        BUDGET_LIMIT: "已達預算上限，未送出請求",
        PROVIDER_FAILURE: "未能取得有效回應，請檢查網絡與供應商狀態",
        PROVIDER_DISABLED: "外部服務已停用",
      };
      checking(
        r.ok
          ? model + " 測試成功 · " + data.reply
          : "無法測試 · " + (explain[data.error] || data.error),
      );
    } catch {
      checking("連線失敗");
    }
  }
  const tabs = ["人格", "記憶", "版本", "外觀", "聲音", "服務與用量"];
  const [page, go] = useState(adminTabFromHash),
    [p, edit] = useState(s.draft || s.profile),
    [m, change] = useState<Memory | undefined>(() => {
      const id = new URLSearchParams(location.search).get("remember");
      const msg = s.messages.find((x) => x.actor === "user" && x.id === id);
      if (!msg) return;
      return (
        s.memories.find((x) => x.event === msg.id) ?? {
          ...empty,
          kind: "共同經歷",
          content: msg.content,
          fromMessage: msg.id,
        }
      );
    }),
    [q, search] = useState(""),
    [note, say] = useState(""),
    [field, add] = useState("");
  useEffect(() => {
    function onHash() {
      go(adminTabFromHash());
      say("");
    }
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  async function save(body: object, msg = "已儲存") {
    say("");
    if (await act(body)) {
      say(msg);
      return true;
    }
  }
  async function upload(key: string, file?: File) {
    if (!file) return;
    if (file.size > 3000000) return say("請選擇小於 3 MB 的圖片");
    const reader = new FileReader();
    reader.onload = async () => {
      if (await save({ type: "image", key, value: reader.result }))
        refresh((x) => x + 1);
    };
    reader.readAsDataURL(file);
  }
  return (
    <div className="admin">
      <header>
        <a href={homeHref}>
          <ArrowLeft /> 聊天
        </a>
        <b>世界管理</b>
        {exit}
      </header>
      <div className="tabs">
        {tabs.map((t) => (
          <button
            key={t}
            className={page === t ? "active" : ""}
            onClick={() => {
              history.replaceState(null, "", "#" + (browserLocal ? "admin/" : "") + encodeURIComponent(t));
              go(t);
              say("");
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="scroll padded" key={page}>
        {page === "人格" && (
          <>
            <div className="row">
              <img className="avatar" src={avatar} />
              <h3>
                {s.profile.名字} · v{s.version}
              </h3>
              {s.draft && <small>已載入草稿</small>}
            </div>
            <p>
              發佈後，下一則訊息會使用新版設定。本機測試支援部分日常情境，無法理解所有自由文字。修改人生階段或原作時間線會停用黑狼時期的專屬例句。
            </p>
            {[
              "基本資料",
              "內在與表達",
              "經歷及範例",
              "用戶與關係",
              "自訂欄位",
            ].map((title, i) => (
              <details key={title} open={i < 2}>
                <summary>{title}</summary>
                {Object.entries(p)
                  .slice([0, 7, 19, 25, 34][i], [7, 19, 25, 34, Infinity][i])
                  .map(([k, v]) => (
                    <label key={k}>
                      {k}
                      <textarea
                        rows={Math.max(
                          2,
                          Math.min(8, Math.ceil(v.length / 32) + 1),
                        )}
                        value={v}
                        placeholder="未設定"
                        onChange={(e) => {
                          edit({ ...p, [k]: e.target.value });
                          say("");
                        }}
                      />
                    </label>
                  ))}
              </details>
            ))}
            <div className="row">
              <input
                value={field}
                onChange={(e) => add(e.target.value)}
                placeholder="自訂欄位名稱"
              />
              <button
                onClick={() => {
                  if (
                    field.trim() &&
                    !/^\d+$/.test(field.trim()) &&
                    !(field.trim() in p)
                  ) {
                    edit({ ...p, [field.trim()]: "" });
                    add("");
                  }
                }}
              >
                <Plus />
                新增
              </button>
            </div>
            <div className="bar">
              <button
                onClick={() =>
                  save({ type: "draft", profile: p }, "草稿已儲存")
                }
              >
                儲存草稿
              </button>
              <button
                className="primary"
                onClick={() =>
                  save(
                    { type: "publish", profile: p },
                    "已發佈，新對話即時生效",
                  )
                }
              >
                發佈設定
              </button>
            </div>
          </>
        )}
        {page === "版本" &&
          s.versions.map((v) => (
            <article key={v.version}>
              <button
                className="right"
                onClick={() => {
                  edit(JSON.parse(v.body));
                  go("人格");
                  say("已載入版本，發佈後生效");
                }}
              >
                載入編輯 <ChevronRight />
              </button>
              <b>v{v.version}</b> · {date(v.created)} {time(v.created)}
              <details>
                <summary>預覽</summary>
                {Object.entries(JSON.parse(v.body) as Profile).map(
                  ([k, val]) =>
                    val && (
                      <p key={k}>
                        {k}　{val}
                      </p>
                    ),
                )}
              </details>
            </article>
          ))}
        {page === "記憶" && (
          <>
            <div className="row">
              <input
                placeholder="搜尋記憶"
                value={q}
                onChange={(e) => search(e.target.value)}
              />
              <button onClick={() => change(empty)}>
                <Plus />
                新增記憶
              </button>
            </div>
            <button className="remove" onClick={() => clear(true)}>
              <Trash2 />
              清空記憶
            </button>
            {clearing && (
              <ClearDialog
                s={s}
                act={act}
                target="memories"
                close={(ok) => {
                  clear(false);
                  if (ok) {
                    change(undefined);
                    search("");
                    say("已清除所選記憶");
                  }
                }}
              />
            )}
            {m && (
              <article>
                <label>
                  內容
                  <textarea
                    value={m.content}
                    onChange={(e) => change({ ...m, content: e.target.value })}
                  />
                </label>
                <label>
                  類型
                  <input
                    value={m.kind}
                    onChange={(e) => change({ ...m, kind: e.target.value })}
                  />
                </label>
                <label>
                  重要程度 {m.importance}
                  <input
                    type="range"
                    min="1"
                    max="10"
                    value={m.importance}
                    onChange={(e) =>
                      change({ ...m, importance: +e.target.value })
                    }
                  />
                </label>
                <select
                  aria-label="範圍"
                  value={m.scope}
                  onChange={(e) => change({ ...m, scope: e.target.value })}
                >
                  <option value="private">私人</option>
                  <option value="public">公開</option>
                </select>
                <div className="row">
                  <button onClick={() => change(undefined)}>取消</button>
                  <button
                    className="primary"
                    onClick={async () => {
                      if (await save({ type: "memory", ...m }))
                        change(undefined);
                    }}
                  >
                    儲存記憶
                  </button>
                </div>
              </article>
            )}
            {!s.memories.length && (
              <p>目前沒有記憶。試著在聊天輸入「我喜歡抹茶」。</p>
            )}
            {s.memories
              .filter((x) => (x.content + x.kind).includes(q))
              .map((x) => (
                <article key={x.id}>
                  <small>
                    {x.kind} · {x.scope === "private" ? "私人" : "公開"} ·
                    重要程度 {x.importance}
                    {x.edited ? " · 已修訂" : ""}
                  </small>
                  <p>{x.content}</p>
                  <details>
                    <summary>
                      來源 · {x.source === "chat" ? "聊天" : "管理員"} ·{" "}
                      {date(x.occurred!)}
                    </summary>
                    {x.original ?? "原始訊息已刪除"}
                    <small>{x.event}</small>
                  </details>
                  <div className="row">
                    <button
                      title={x.locked ? "解鎖" : "鎖定"}
                      onClick={() => act({ type: "lock", id: x.id })}
                    >
                      {x.locked ? <Lock /> : <Unlock />}
                    </button>
                    <button
                      disabled={!!x.locked}
                      onClick={() => {
                        change(x);
                        document.querySelector(".padded")?.scrollTo(0, 0);
                      }}
                    >
                      <Pencil />
                      編輯
                    </button>
                    <button
                      disabled={!!x.locked}
                      onClick={async () => {
                        if (
                          confirm("刪除這段記憶？原始訊息仍會保留。") &&
                          (await save({ type: "delete", id: x.id }, "已刪除"))
                        )
                          change(undefined);
                      }}
                    >
                      <Trash2 />
                      刪除
                    </button>
                  </div>
                </article>
              ))}
          </>
        )}
        {page === "外觀" &&
          ["avatar", "background"].map((key, i) => (
            <article key={key}>
              <h3>{i ? "聊天背景" : "角色頭像"}</h3>
              <img
                className={i ? "preview" : "avatar"}
                src={i ? avatar.replace("avatar", key) : avatar}
              />
              <input
                aria-label={key}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => upload(key, e.target.files?.[0])}
              />
              <button
                onClick={async () => {
                  if (await save({ type: "image", key, value: "" }))
                    refresh((x) => x + 1);
                }}
              >
                恢復預設
              </button>
            </article>
          ))}
        {page === "聲音" && <FishSettings s={s} save={save} />}
        {page === "服務與用量" && (
          <>
            {s.providers.lastDiscovery && (
              <article>
                <b>
                  最近一次探索 ·{" "}
                  {s.providers.lastDiscovery.manual ? "即時" : "自動"}
                </b>
                <p>
                  {new Date(s.providers.lastDiscovery.at).toLocaleString(
                    "zh-HK",
                  )}{" "}
                  ·{" "}
                  {discoveryStatus[s.providers.lastDiscovery.code] ??
                    s.providers.lastDiscovery.code}
                </p>
              </article>
            )}
            <h3>連接 API</h3>
            <p>
              儲存金鑰後，在下方模型旁按「測試」。儲存不會發出請求或切換聊天模型。
            </p>
            {s.providers.blocked && (
              <p>
                伺服器已設定 ALLOW_PAID_AI 禁止外部請求。請先檢查伺服器設定。
              </p>
            )}
            {(browserLocal ? (["deepseek"] as const) : (["deepseek", "qwen"] as const)).map((provider) => {
              const status = s.providers.credentials[provider];
              const name = provider === "qwen" ? "Qwen（新加坡）" : "DeepSeek";
              return (
                <details
                  key={provider}
                  open={provider === "deepseek" && status === "empty"}
                >
                  <summary>
                    {name} ·{" "}
                    {
                      {
                        empty: "未連接",
                        saved: "金鑰已儲存",
                        environment: "由伺服器環境管理",
                      }[status]
                    }
                  </summary>
                  {status === "environment" ? (
                    <p>優先使用伺服器環境金鑰。請在伺服器管理這組憑證。</p>
                  ) : (
                    <form
                      autoComplete="off"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const form = e.currentTarget;
                        if (
                          status === "saved" &&
                          !confirm("更換金鑰？使用中的相關模型會切回本機模式。")
                        )
                          return;
                        const body = Object.fromEntries(new FormData(form));
                        form.reset();
                        checking("");
                        await save(
                          { type: "credentials", provider, ...body },
                          "金鑰已儲存，尚未發出請求",
                        );
                      }}
                    >
                      {provider === "qwen" && (
                        <label>
                          新加坡 Workspace ID
                          <input
                            required
                            name="workspace"
                            pattern="[a-zA-Z0-9\-]{1,63}"
                            maxLength={63}
                            autoComplete="off"
                            placeholder="工作區 ID"
                          />
                        </label>
                      )}
                      <label>
                        {name} API Key
                        <input
                          name="key"
                          type="password"
                          autoComplete="new-password"
                          spellCheck={false}
                          minLength={8}
                          required
                          maxLength={512}
                          placeholder="貼上供應商提供的金鑰"
                        />
                      </label>
                      <small>
                        {browserLocal
                          ? "金鑰保存在目前瀏覽器，並由瀏覽器直接發送到供應商；不會包含在資料匯出。共用裝置不宜輸入金鑰。"
                          : "金鑰只儲存在本機伺服器的私人環境檔，沒有加密，不會包含在資料庫匯出。共用電腦請先設定登入密碼。"}
                      </small>
                      <div className="row">
                        <button className="primary" type="submit">
                          {status === "saved" ? "更換金鑰" : "儲存金鑰"}
                        </button>
                        {status === "saved" && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (
                                confirm(
                                  "移除本機金鑰？使用中的相關模型會切回本機模式。",
                                )
                              ) {
                                checking("");
                                await save(
                                  {
                                    type: "credentials",
                                    provider,
                                    remove: true,
                                  },
                                  "已移除金鑰",
                                );
                              }
                            }}
                          >
                            移除金鑰
                          </button>
                        )}
                      </div>
                    </form>
                  )}
                </details>
              );
            })}
            <a href={browserLocal ? "#admin/聲音" : "#聲音"}>
              <Headphones />
              日向聲音 · 連接 Fish Audio 及試聽
            </a>
            <GeminiSettings browserLocal={browserLocal} />
            <h3>對話服務</h3>
            <p>
              切換後沿用已發佈的人設和私人記憶。本機模式免費，僅模擬文字回覆。
            </p>
            <select
              aria-label="測試模型"
              value={s.model}
              onChange={(e) => {
                const model = e.target.value,
                  confirmExternal = !model.startsWith("mock-");
                if (
                  confirmExternal &&
                  !confirm(
                    "之後每次傳送訊息都會把已發佈人設、相關私人記憶、最近半小時內最多八則對話及訊息交給所選供應商，並可能收費。確認切換？",
                  )
                )
                  return;
                void save({ type: "model", model, confirmExternal });
              }}
            >
              {s.providers.models.map((x) => (
                <option
                  key={x.id}
                  value={x.id}
                  disabled={!["ready", "local"].includes(x.status)}
                >
                  {x.id === "mock-local"
                    ? "Mock · 一般"
                    : x.id === "mock-brief"
                      ? "Mock · 簡短"
                      : x.id}
                </option>
              ))}
            </select>
            {s.providers.models.map((x) => (
              <div className="provider" key={x.id}>
                <b>{x.id}</b>
                <small>
                  {
                    {
                      local: "本機可用",
                      missing_credentials: "未設定憑證",
                      disabled: "付費已關閉",
                      ready: "已設定 · 需確認",
                    }[x.status]
                  }
                </small>
                <button
                  disabled={
                    probe === "測試中…" ||
                    !["ready", "local"].includes(x.status)
                  }
                  onClick={() => check(x.id)}
                >
                  測試
                </button>
              </div>
            ))}
            {probe && <p role="status">{probe}</p>}
            <details>
              <summary>外部服務參數及預算</summary>
              {(browserLocal ? (["temperature", "maxTokens", "contextBytes"] as (keyof Settings)[]) : (Object.keys(config) as (keyof Settings)[])).map((k) => (
                <label key={k}>
                  {
                    {
                      temperature: "溫度（0–1.5）",
                      maxTokens: "輸出上限（16–2048 Token）",
                      contextBytes: "上下文上限（2048–64000 位元組）",
                      dailyHKD: "每日上限（HK$）",
                      monthlyHKD: "每月上限（HK$）",
                    }[k]
                  }
                  <input
                    type="number"
                    step="any"
                    value={config[k]}
                    onChange={(e) =>
                      configure({ ...config, [k]: Number(e.target.value) })
                    }
                  />
                </label>
              ))}
              <button
                className="primary"
                onClick={() => save({ type: "settings", ...config })}
              >
                儲存服務設定
              </button>
            </details>
            {browserLocal ? <p>瀏覽器版本每日最多 20 次 DeepSeek 對話請求；目前未能準確估算港幣費用或執行金額上限。Fish Audio 另計，請自行留意供應商帳單。</p> : <p>
              估算及預留（HK$） · 今日 {s.providers.spent.day.toFixed(4)} ／
              本月 {s.providers.spent.month.toFixed(4)} ／ 累計{" "}
              {s.providers.spent.total.toFixed(4)}（上限 100）
            </p>}
            <details>
              <summary>外部請求紀錄（重新整理更新）</summary>
              {s.providers.calls.map((c) => (
                <p key={c.id}>
                  {c.model} · {c.purpose} · {c.status} {browserLocal ? "" : `· HK$ ${c.hkd}`} · Token{" "}
                  {c.inputTokens ?? "—"} / {c.outputTokens ?? "—"}
                </p>
              ))}
            </details>
            {!browserLocal && <a href="/api/v1/openapi.json" download="across-worlds.openapi.json">下載 OpenAPI 規格</a>}
            {browserLocal ? (
              <div>
                <p>資料存於目前瀏覽器。請定期匯出備份；備份不包含 API 金鑰。</p>
                <button onClick={() => void exportBrowser()}>匯出全部資料</button>
                <label>匯入備份 <input type="file" accept="application/json,.json" onChange={(e) => void importBrowser(e.target.files?.[0])} /></label>
              </div>
            ) : <a href="/api/v1/export" download>匯出全部資料（含私人訊息及設定）</a>}
            <p>
              {browserLocal ? "目前資料與金鑰只由此瀏覽器儲存；使用共用裝置前請留意瀏覽器存取權限。" : s.secured
                ? "已啟用密碼"
                : "本機自動登入，共用電腦請設定 APP_PASSWORD。"}
            </p>
            <h3>最近 100 次回覆</h3>
            {s.usage.map((u) => (
              <article key={u.id}>
                {u.model} · v{u.version} · {date(u.created)} {time(u.created)}
                <p>
                  輸入 {u.inputChars} 字元　輸出 {u.outputChars} 字元　
                  {u.elapsed.toFixed(2)} ms
                </p>
              </article>
            ))}
          </>
        )}
      </div>
      {note && (
        <button className="toast" onClick={() => say("")}>
          {note} ×
        </button>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
