import { labels, type Source } from "../shared/sources";
import { useEffect, useRef, useState } from "react";
import {
  Volume2,
  Share2,
  Mic,
  MicOff,
  Square,
  PhoneOff,
  Phone,
  Search,
  X,
  Send,
  Link2,
  Pause,
  Play,
} from "lucide-react";
import type { State, Message } from "./main";
import { providerMessage } from "../shared/provider-error";
export type Result = {
  source?: Source;
  title: string;
  url: string;
  snippet: string;
};
const api = "/api/v1/";
async function post(path: string, body: object, signal?: AbortSignal) {
  const r = await fetch(api + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!r.ok) throw Error((await r.json().catch(() => ({}))).error || "FAILED");
  return r;
}
export function base64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
export async function resize(file: File, max = 1536) {
  if (file.size > 25000000) throw Error();
  const img = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  return canvas.toDataURL("image/jpeg", 0.86).split(",")[1];
}
async function speech(id: string, fish: boolean, signal?: AbortSignal) {
  const r = await post(
    "audio/speech",
    { id, voice: fish ? "fish" : "local", confirmExternal: fish },
    signal,
  );
  return URL.createObjectURL(await r.blob());
}
export function Listen({
  id,
  fish,
  preferred,
  text,
}: {
  id: string;
  fish: boolean;
  preferred: boolean;
  text?: string;
}) {
  const [player] = useState(() => new Audio());
  const request = useRef<AbortController | null>(null);
  const [state, set] = useState("");
  useEffect(
    () => () => {
      request.current?.abort();
      const a = player;
      a.pause();
      URL.revokeObjectURL(a.src);
      a.removeAttribute("src");
      if (document.documentElement.dataset.runtime === "browser") speechSynthesis.cancel();
    },
    [],
  );
  async function play(external: boolean) {
    if (document.documentElement.dataset.runtime === "browser" && !external) {
      if (!text || !("speechSynthesis" in window)) return set("未能播放");
      speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "ja-JP";
      utterance.onend = () => set("");
      utterance.onerror = () => set("未能播放");
      speechSynthesis.speak(utterance);
      set("播放中");
      return;
    }
    if (
      external &&
      !confirm(
        "將這段日文傳給已設定嘅 Fish Audio 聲音生成語音，可能產生費用。繼續？",
      )
    )
      return;
    request.current?.abort();
    const a = player;
    a.pause();
    URL.revokeObjectURL(a.src);
    set("準備中…");
    try {
      const controller = new AbortController();
      request.current = controller;
      const src = await speech(id, external, controller.signal);
      if (controller.signal.aborted) return URL.revokeObjectURL(src);
      a.src = src;
      a.onended = () => set("");
      await a.play();
      set("播放中");
    } catch (failure) {
      set(providerMessage[(failure as Error).message] || "未能播放");
    }
  }
  return (
    <div className="listen">
      {state === "播放中" ? (
        <button
          title="停止播放"
          onClick={() => {
            player.pause();
            if (document.documentElement.dataset.runtime === "browser") speechSynthesis.cancel();
            set("");
          }}
        >
          <Square />
          停止
        </button>
      ) : (
        <>
          <button
            title="播放日語"
            disabled={state === "準備中…"}
            onClick={() => play(preferred)}
          >
            <Volume2 />
            {state || (preferred ? "日向聲音" : "日語")}
          </button>
          {fish && (
            <button
              disabled={state === "準備中…"}
              onClick={() => play(!preferred)}
            >
              {preferred ? "本機" : "Fish"}
            </button>
          )}
        </>
      )}
    </div>
  );
}
function External({ url }: { url: string }) {
  const [tip, set] = useState("");
  let u: URL;
  try {
    u = new URL(url);
    if (!["http:", "https:"].includes(u.protocol) || u.username || u.password)
      throw Error();
  } catch {
    return <>{url}</>;
  }
  return (
    <span className="external">
      <a href={u.href} target="_blank" rel="noopener noreferrer" title={url}>
        {u.hostname} ↗
      </a>
      <button
        title="分享連結"
        onClick={async () => {
          try {
            if (navigator.share) await navigator.share({ url: u.href });
            else {
              await navigator.clipboard.writeText(u.href);
              set("已複製");
            }
          } catch (e) {
            if ((e as Error).name !== "AbortError") set("未能分享");
          }
        }}
      >
        <Share2 />
        {tip}
      </button>
    </span>
  );
}
export function Links({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/(https?:\/\/[^\s<>"「」。，！？]+)/gi)
        .map((part, i) => (i % 2 ? <External key={i} url={part} /> : part))}
    </>
  );
}
export function FileView({ m }: { m: Message }) {
  const src = m.assetUrl || api + "attachments/" + m.id;
  if (m.actor === "hinata" && m.article) {
    const row: Result = JSON.parse(m.article);
    return (
      <div className="sourceCard">
        <small>翔陽分享 · {labels[row.source ?? "wiki"]}</small>
        <b>{row.title}</b>
        <p>{row.snippet}</p>
        <External url={row.url} />
      </div>
    );
  }
  if (m.medium === "image")
    return (
      <a className="photo" href={src} target="_blank" rel="noreferrer">
        <img loading="lazy" src={src} alt="已分享的相片" />
      </a>
    );
  if (m.medium === "voice" && m.actor === "user")
    return <audio controls preload="metadata" src={src} />;
  if (m.medium === "voice") return <small>語音訊息</small>;
  if (m.medium === "call") return <small>語音通話</small>;
  return null;
}
function encode(chunks: Float32Array[], sampleRate = 16000) {
  const n = chunks.reduce((a, b) => a + b.length, 0);
  const buf = new ArrayBuffer(44 + n * 2),
    view = new DataView(buf);
  function tag(i: number, s: string) {
    for (const c of s) view.setUint8(i++, c.charCodeAt(0));
  }
  tag(0, "RIFF");
  view.setUint32(4, 36 + n * 2, true);
  tag(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, n * 2, true);
  let i = 44;
  for (const chunk of chunks)
    for (const v of chunk) {
      view.setInt16(i, Math.max(-1, Math.min(1, v)) * 32767, true);
      i += 2;
    }
  return new Blob([buf], { type: "audio/wav" });
}

export type Tool = "photo" | "voice" | "call" | "web";
type SendMedia = (content: string, attachment: object) => Promise<boolean>;
export function MediaDialog({
  tool,
  close,
  s,
  send,
  avatar,
}: {
  tool: Tool;
  close: () => void;
  s: State;
  send: SendMedia;
  avatar: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, warn] = useState(""),
    [busy, setBusy] = useState(false),
    [source, selectSource] = useState<Source>("wiki"),
    [self, manual] = useState(false),
    [query, type] = useState(""),
    [photo, setPhoto] = useState(""),
    [vision, allow] = useState(false),
    [results, show] = useState<Result[]>();
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  async function sendItem(content: string, attachment: object) {
    setBusy(true);
    if (await send(content, attachment)) close();
    else {
      setBusy(false);
      warn("未能傳送，請檢查連線。");
    }
  }
  async function search() {
    warn("");
    setBusy(true);
    show(undefined);
    try {
      const r = await post("search", { query, limit: 5, source });
      show((await r.json()).items);
    } catch {
      warn("搜尋未能連線，請稍後再試。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      className="mediaSheet"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="row">
        <b>
          {
            {
              photo: "分享相片",
              voice: "語音訊息",
              call: "語音通話",
              web: "聯網搜尋及分享",
            }[tool]
          }
        </b>
        <button title="關閉視窗" onClick={close}>
          <X />
        </button>
      </div>
      {tool === "photo" ? (
        <>
          <input
            aria-label="選擇相片"
            type="file"
            accept="image/*"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              warn("");
              setPhoto("");
              allow(false);
              setBusy(true);
              try {
                setPhoto(await resize(f));
              } catch {
                warn("無法讀取，請選擇 25 MB 內的 JPEG、PNG 或 WebP。");
              } finally {
                setBusy(false);
              }
            }}
          />
          {photo && (
            <img
              className="preview"
              alt="相片預覽"
              src={"data:image/jpeg;base64," + photo}
            />
          )}
          <textarea
            placeholder="想同翔陽講啲咩？"
            value={query}
            maxLength={3800}
            onChange={(e) => type(e.target.value)}
          />
          <small>
            相片縮至最長 1536 像素，存於本機。預設日向只收到文字說明。
          </small>
          {s.model === "deepseek-flash" && (
            <label className="check">
              <input
                type="checkbox"
                checked={vision}
                onChange={(e) => allow(e.target.checked)}
              />
              同意把這張相片傳給 DeepSeek 理解內容，可能增加費用
            </label>
          )}
          <button
            className="primary"
            disabled={!photo || busy}
            onClick={() =>
              sendItem(
                (vision ? "[相片]" : "[相片只存於本機，未提供畫面]") + query,
                { kind: "image", data: photo, vision },
              )
            }
          >
            <Send />
            傳送相片
          </button>
        </>
      ) : tool === "web" ? (
        <>
          <div className="row">
            <button
              aria-pressed={!self}
              className={!self ? "active" : ""}
              onClick={() => {
                manual(false);
                show(undefined);
              }}
            >
              請日向搵
            </button>
            <button
              className={self ? "active" : ""}
              aria-pressed={self}
              onClick={() => manual(true)}
            >
              自己搜尋
            </button>
          </div>
          <select
            aria-label="搜尋來源"
            value={source}
            disabled={busy}
            onChange={(e) => {
              selectSource(e.target.value as Source);
              show(undefined);
            }}
          >
            {Object.entries(labels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <small>
            {self
              ? "搜尋所選服務，揀好再分享畀日向。"
              : "日向會用你輸入嘅關鍵字搜尋所選服務，再喺聊天分享搵到嘅條目。請勿輸入私人資料。"}
          </small>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              if (busy || !query.trim()) return;
              if (/^https?:\/\//i.test(query.trim())) {
                try {
                  const link = new URL(query.trim());
                  if (link.username || link.password) throw Error();
                  void sendItem(link.href, { kind: "web" });
                } catch {
                  warn("請輸入有效且不含帳密的網址");
                }
              } else if (!self)
                void sendItem("幫我搵吓「" + query.trim() + "」", {
                  kind: "lookup",
                  source,
                  query: query.trim(),
                });
              else void search();
            }}
          >
            <input
              aria-label="網上搜尋"
              placeholder="搜尋關鍵字或貼上網址"
              value={query}
              onChange={(e) => {
                type(e.target.value);
                show(undefined);
              }}
              maxLength={self ? 300 : 120}
            />
            {/^[ ]*https?:\/\//i.test(query) ? (
              <button className="primary" disabled={busy}>
                <Link2 />
                分享
              </button>
            ) : (
              <button className="primary" disabled={busy || !query.trim()}>
                <Search />
                {self ? "搜尋" : "請佢搵"}
              </button>
            )}
          </form>
          {self && query.trim() && !/^https?:/i.test(query.trim()) && (
            <a
              target="_blank"
              rel="noreferrer"
              href={
                "https://www.google.com/search?q=" +
                encodeURIComponent(query.trim())
              }
            >
              在 Google 搜尋網頁 ↗
            </a>
          )}
          {busy && <p>連線中…</p>}
          {results?.length === 0 && <p>找不到結果</p>}
          {results?.map((r) => (
            <article key={r.url}>
              <b>{r.title}</b>
              <p>{r.snippet}</p>
              <External url={r.url} />
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  sendItem(
                    labels[r.source ?? "wiki"] +
                      "｜" +
                      r.title +
                      "\n" +
                      r.snippet +
                      "\n" +
                      r.url,
                    { kind: "web" },
                  )
                }
              >
                分享給日向
              </button>
            </article>
          ))}
        </>
      ) : (
        <Voice call={tool === "call"} {...{ send, close, s, avatar }} />
      )}
      {error && <p role="alert">{error}</p>}
    </dialog>
  );
}
function Voice({
  call,
  s,
  send,
  close,
  avatar,
}: {
  call: boolean;
  s: State;
  send: SendMedia;
  close: () => void;
  avatar: string;
}) {
  const [phase, set] = useState<
    | "idle"
    | "starting"
    | "record"
    | "transcribe"
    | "review"
    | "waiting"
    | "speak"
    | "paused"
  >("idle");
  const [lang, language] = useState("auto"),
    [fish, useFish] = useState(s.speech.preferred),
    [error, warn] = useState(""),
    [text, type] = useState(""),
    [clip, save] = useState(""),
    [seconds, tick] = useState(0);
  const ctx = useRef<AudioContext | null>(null),
    stream = useRef<MediaStream | null>(null),
    node = useRef<AudioWorkletNode | null>(null);
  const chunks = useRef<Float32Array[]>([]),
    alive = useRef(true),
    audio = useRef<HTMLAudioElement | null>(null),
    controller = useRef(new AbortController()),
    last = useRef(""),
    count = useRef(0),
    start = useRef(0),
    timer = useRef(0),
    sampleRate = useRef(16000);
  function release() {
    if (node.current) {
      node.current.port.onmessage = null;
      node.current.disconnect();
      node.current = null;
    }
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (ctx.current) {
      void ctx.current.close();
      ctx.current = null;
    }
  }
  function stop() {
    controller.current.abort();
    release();
    const a = audio.current;
    if (a) {
      a.onended = null;
      a.pause();
      URL.revokeObjectURL(a.src);
      a.removeAttribute("src");
    }
    window.clearInterval(timer.current);
  }
  function pause(msg = "") {
    stop();
    controller.current = new AbortController();
    warn(msg);
    set("paused");
  }
  useEffect(() => {
    alive.current = true;
    function hidden() {
      if (document.hidden) pause("已暫停咪高峰。");
    }
    document.addEventListener("visibilitychange", hidden);
    return () => {
      alive.current = false;
      stop();
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);
  async function startMic() {
    warn("");
    set("starting");
    chunks.current = [];
    const signal = controller.current.signal;
    try {
      let context: AudioContext;
      try { context = new AudioContext({ sampleRate: 16000 }); }
      catch { context = new AudioContext(); }
      ctx.current = context;
      sampleRate.current = context.sampleRate;
      await context.resume();
      await context.audioWorklet.addModule(new URL("./pcm.js", location.href).href);
      if (signal.aborted) return;
      const input = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      if (signal.aborted) {
        input.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = input;
      const processor = new AudioWorkletNode(context, "voice-input");
      node.current = processor;
      let samples = 0,
        voiced = 0,
        silent = 0;
      if (!start.current || !call) start.current = Date.now();
      window.clearInterval(timer.current);
      timer.current = window.setInterval(
        () => tick(Math.floor((Date.now() - start.current) / 1000)),
        250,
      );
      processor.port.onmessage = ({ data }: { data: Float32Array }) => {
        chunks.current.push(data);
        samples += data.length;
        const energy = data.reduce((sum, v) => sum + v * v, 0) / data.length;
        if (energy > 0.00045) {
          voiced += data.length;
          silent = 0;
        } else silent += data.length;
        if (call && samples > sampleRate.current * 15 && voiced < sampleRate.current * 0.4) {
          pause("未偵測到說話，已暫停。");
          return;
        }
        if (
          samples >= sampleRate.current * (call ? 45 : 60) ||
          (call && voiced > sampleRate.current * 0.45 && silent > sampleRate.current * 1.8)
        )
          void finish();
      };
      context.createMediaStreamSource(input).connect(processor);
      processor.connect(context.destination);
      set("record");
    } catch {
      if (!signal.aborted)
        pause(
          "未能開啟咪高峰。請允許瀏覽器使用咪高峰，並確認使用本機或 HTTPS。",
        );
    }
  }
  async function finish() {
    if (!node.current) return;
    release();
    if (!call) window.clearInterval(timer.current);
    set("transcribe");
    const signal = controller.current.signal;
    const blob = encode(chunks.current, sampleRate.current);
    if (blob.size < 4096) {
      pause("錄音太短，請再試。");
      return;
    }
    const data = await base64(blob);
    if (signal.aborted) return;
    if (!call) save(data);
    try {
      const res = await post(
        "audio/transcribe",
        { data, language: lang },
        signal,
      );
      const words = String((await res.json()).text || "").trim();
      if (signal.aborted) return;
      if (!call) {
        type(words);
        set("review");
        return;
      }
      if (!words || /^\[.*\]$/.test(words)) { pause("今句聽唔清楚，再講一次吖。"); return; }
      type(words);
      if (!(await send(words, { kind: "call" }))) {
        pause("傳送失敗，已暫停。");
        return;
      }
      if (!signal.aborted) set("waiting");
    } catch (failure) {
      if (signal.aborted) return;
      const reason = providerMessage[(failure as Error).message] || "轉寫暫不可用";
      if (call) pause(reason + " 按繼續再試。");
      else { set("review"); warn(reason + " 可手動輸入文字。"); }
    }
  }
  useEffect(() => {
    if (phase !== "waiting") return;
    if (s.conversation.error) {
      pause("暫時未能接通，已停止錄音。");
      return;
    }
    const m = s.messages.at(-1);
    if (
      !m ||
      m.medium !== "call" ||
      m.actor !== "hinata" ||
      last.current === m.id
    )
      return;
    last.current = m.id;
    set("speak");
    const a = audio.current!,
      signal = controller.current.signal;
    void speech(m.id, fish, signal)
      .then(async (url) => {
        if (signal.aborted) {
          URL.revokeObjectURL(url);
          return;
        }
        URL.revokeObjectURL(a.src);
        a.src = url;
        a.onended = () => {
          if (!signal.aborted && alive.current) {
            if (++count.current >= 10) {
              count.current = 0;
              pause("已完成十輪，按繼續再傾。");
              return;
            }
            void startMic();
          }
        };
        await a.play();
      })
      .catch(() => {
        if (!signal.aborted) pause("未能播放，對話已保存。可在聊天中重播。");
      });
  }, [phase, s.messages, s.conversation.error]);
  const latest = s.messages.at(-1);
  return (
    <div className="voice">
      <audio ref={audio} />
      {call && (
        <>
          <img className="portrait" src={avatar} />
          <h3>{s.profile.名字}</h3>
        </>
      )}
      <strong aria-live="polite">
        {
          {
            idle: call ? "輪流對話" : "最長 60 秒",
            starting: "正在開啟咪高峰…",
            record: call ? "聆聽中 · 停頓後自動送出" : "錄音中",
            transcribe: document.documentElement.dataset.runtime === "browser" ? "Fish Audio 轉寫中…" : "本機轉寫中…",
            review: "試聽及確認",
            waiting: "等待回覆…",
            speak: "翔陽講緊嘢",
            paused: "已暫停",
          }[phase]
        }
      </strong>
      {phase !== "idle" && (
        <p>
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </p>
      )}
      {phase === "record" && <div className="pulse">● 咪高峰開啟</div>}
      {(phase === "idle" || phase === "paused") && (
        <>
          {document.documentElement.dataset.runtime === "browser" ? <small>Fish Audio 自動辨識語言</small> : <select
            aria-label="辨識語言"
            value={lang}
            onChange={(e) => language(e.target.value)}
          >
            <option value="auto">自動偵測</option>
            <option value="zh">中文（廣東話可能有誤）</option>
            <option value="ja">日本語</option>
            <option value="en">English</option>
          </select>}
          {call && !s.speech.fish && <a href="/admin#聲音">設定日向聲音</a>}
          {call && s.speech.fish && (
            <label className="check">
              <input
                type="checkbox"
                checked={fish}
                onChange={(e) => useFish(e.target.checked)}
              />
              同意把日文回覆傳給 Fish Audio 免費測試語音
            </label>
          )}
          <small>
            {call
              ? "停頓約兩秒後自動送出轉寫；也可按「講完」。日向講完再開咪。原音不儲存，對話文字會保留。轉寫有歧義時，日向會按上下文理解或問清楚。"
              : "錄音留在本機，送出前可更正文字。"}
            {!s.model.startsWith("mock-") &&
              "文字會交給已選的聊天服務，可能收費。"}
          </small>
          {call && !s.speech.recognition && <p>{document.documentElement.dataset.runtime === "browser" ? "請先在後台連接 Fish Audio 才可使用通話" : "未安裝本機語音模型"}</p>}
          <button
            className="primary"
            disabled={call && (!s.speech.recognition || s.conversation.pending)}
            onClick={() => void startMic()}
          >
            {call ? <Phone /> : <Mic />}
            {phase === "paused" ? "繼續" : call ? "開始通話" : "開始錄音"}
          </button>
          {call && s.conversation.pending && (
            <small>請等目前的回覆完成。</small>
          )}
        </>
      )}
      {phase === "record" && (
        <button className="primary" onClick={() => void finish()}>
          <Square />
          {call ? "講完，送出" : "停止錄音"}
        </button>
      )}
      {phase === "review" && (
        <>
          <audio controls src={"data:audio/wav;base64," + clip} />
          <textarea
            placeholder="修正或補充轉寫內容"
            value={text}
            maxLength={3900}
            onChange={(e) => type(e.target.value)}
          />
          <button
            onClick={() => {
              type("");
              save("");
              set("idle");
              tick(0);
            }}
          >
            重錄
          </button>
          <button
            className="primary"
            onClick={async () => {
              set("waiting");
              if (
                await send(text.trim() || "[語音未轉寫，無法得知內容]", {
                  kind: "voice",
                  data: clip,
                })
              )
                close();
              else set("review");
            }}
          >
            <Send />
            傳送語音
          </button>
        </>
      )}
      {call && text && <p>我 · {text}</p>}
      {call && latest?.medium === "call" && latest.actor === "hinata" && (
        <p lang="ja">
          {latest.japanese}
          <small>{s.autoTranslate && latest.translation}</small>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {call && phase !== "idle" && (
        <div className="row">
          {phase !== "paused" && (
            <button onClick={() => pause()}>
              <MicOff />
              暫停
            </button>
          )}
          <button className="danger" onClick={close}>
            <PhoneOff />
            掛斷
          </button>
        </div>
      )}
    </div>
  );
}

export function FishSettings({
  s,
  save,
}: {
  s: State;
  save: (body: object, msg?: string) => Promise<boolean | undefined>;
}) {
  const { fish, voiceId, preferred, blocked } = s.speech;
  const status = s.providers.credentials.fish;
  const [sample, preview] = useState(""),
    [busy, setBusy] = useState(false),
    [error, warn] = useState("");
  useEffect(
    () => () => {
      if (sample) URL.revokeObjectURL(sample);
    },
    [sample],
  );
  async function test() {
    setBusy(true);
    warn("");
    preview("");
    try {
      const response = await post("audio/preview", { confirmExternal: true });
      preview(URL.createObjectURL(await response.blob()));
    } catch (e) {
      const reason: Record<string, string> = {
        FISH_AUTH: "請檢查 API Key 及聲音使用權限。",
        FISH_VOICE: "請確認 Voice ID 有效，且帳戶有權使用。",
        FISH_LIMIT: "已達測試用量限制，請稍後再試。",
        BUSY: "仍在合成其他語音，請稍後再試。",
        FISH_DISABLED: "請先連接 Fish Audio。",
      };
      warn(
        reason[(e as Error).message] ||
          "試聲失敗，請檢查網絡及 Fish Audio 服務。",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="fishSettings">
      <h3>日向嘅聲音</h3>
      <p>
        聊天及通話預設使用{preferred ? "你指定嘅 Fish 聲線" : "本機日語聲音"}。
      </p>
      <article>
        <b>
          Fish Audio ·{" "}
          {blocked ? "伺服器已停用" : fish ? "已儲存設定" : "未連接"}
        </b>
        {status === "environment" ? (
          <p>由伺服器環境設定。</p>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              warn("");
              const form = e.currentTarget,
                values = new FormData(form);
              const key = String(values.get("key")).trim();
              let id = String(values.get("voiceId")).trim();
              if (/^https?:/i.test(id))
                id =
                  id.match(
                    /^https:\/\/(?:www\.)?fish\.audio\/m\/([a-z0-9_-]+)(?:[/?#]|$)/i,
                  )?.[1] || "";
              if (!/^[a-z0-9_-]{1,80}$/i.test(id))
                return warn("請填寫 Voice ID 或 fish.audio/m/ 聲音連結。");
              if (
                status === "saved" &&
                !confirm("更新後會清除舊試聲快取並恢復本機預設聲音。繼續？")
              )
                return;
              setBusy(true);
              if (
                await save(
                  {
                    type: "credentials",
                    provider: "fish",
                    voiceId: id,
                    authorized: true,
                    ...(key ? { key } : {}),
                  },
                  "已儲存，可試聽日文",
                )
              ) {
                form.reset();
                preview("");
              }
              setBusy(false);
            }}
          >
            <p>
              <a
                target="_blank"
                rel="noreferrer"
                href="https://fish.audio/app/developers/get-started/"
              >
                去 Fish Audio 取得 API Key ↗
              </a>
            </p>
            <label>
              Fish API Key
              <input
                name="key"
                type="password"
                autoComplete="new-password"
                placeholder={
                  status === "saved"
                    ? "留空沿用已儲存金鑰"
                    : "只會儲存在本機伺服器"
                }
                required={status !== "saved"}
                minLength={8}
              />
            </label>
            <label>
              Voice ID 或聲音連結
              <input
                key={voiceId}
                name="voiceId"
                defaultValue={voiceId}
                placeholder="https://fish.audio/m/…"
                required
              />
            </label>
            <label className="check">
              <input type="checkbox" required />
              我有權使用這把聲音
            </label>
            <button className="primary" disabled={busy || blocked}>
              儲存語音設定
            </button>
          </form>
        )}
        {blocked && <p>ALLOW_FISH_AUDIO=no 已禁止語音請求。</p>}
        {fish && (
          <>
            <p>已儲存聲線 · {voiceId || "Fish 預設"}</p>
            <p lang="ja">
              あ、もしもし？ おれ、日向翔陽！ 今、練習終わったとこ。そっちは？
            </p>
            <small>
              試聽只會將上面短句交給 Fish Audio 的 S3 Pro Free
              測試服務，受用量限制。更改聲線後請先儲存。
            </small>
            <button disabled={busy} onClick={test}>
              <Volume2 />
              {busy ? "處理中…" : "測試連線及試聽"}
            </button>
            {sample && (
              <>
                <p>連線成功，按播放試聽。</p>
                <audio controls src={sample} />
              </>
            )}
            {voiceId && (
              <button
                className="primary"
                disabled={busy}
                onClick={() => save({ type: "voiceDefault", fish: !preferred })}
              >
                {preferred ? "改用本機聲音" : "設為日向預設聲音"}
              </button>
            )}
            <p>播放訊息前會詢問同意。通話開始前可選擇是否傳送日文回覆。</p>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        {status === "saved" && (
          <button
            className="danger"
            disabled={busy}
            onClick={async () => {
              if (
                confirm("移除本機 Fish 金鑰及語音快取？") &&
                (await save({
                  type: "credentials",
                  provider: "fish",
                  remove: true,
                }))
              ) {
                preview("");
                warn("");
              }
            }}
          >
            移除語音設定
          </button>
        )}
      </article>
    </div>
  );
}

export function DiscoveryPreview({
  items,
  close,
}: {
  items: Result[];
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className="mediaSheet"
      aria-label="探索結果預覽"
      ref={ref}
      onCancel={close}
    >
      <div className="row">
        <b>翔陽搵到嘅內容</b>
        <button title="關閉預覽" onClick={close}>
          <X />
        </button>
      </div>
      <small>
        今次翔陽冇揀到想分享嘅內容。以下只供預覽，唔會加入聊天或記憶。
      </small>
      {items.map((item) => (
        <article key={item.url}>
          <small>{labels[item.source ?? "wiki"]}</small>
          <b>{item.title}</b>
          <p>{item.snippet}</p>
          <External url={item.url} />
        </article>
      ))}
    </dialog>
  );
}
