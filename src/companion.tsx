import { useEffect, useRef, useState } from "react";
import { Bookmark, Film, Music2, Upload } from "lucide-react";
import { SharedPlayer, type Position } from "./shared-player";
import type { Item, Kind, Library } from "../shared/playback";
import { Listen, type Result } from "./media";
import "./companion.css";
const root = "/api/v1/media/";
async function request<T>(path: string, body?: object): Promise<T> {
  const res = await fetch(
    root + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (!res.ok)
    throw Error((await res.json().catch(() => ({}))).error || "FAILED");
  return res.json();
}
const errors: Record<string, string> = {
  DISCOVERY_MODEL:
    "選歌需要已連線嘅角色模型。可以先搜尋歌曲，或者喺後台連接模型。",
  SEARCH_FAILED: "暫時連唔到音樂目錄，可以直接貼歌曲連結。",
  NO_RESULTS: "今次未搵到新歌。",
  VISION_MODEL: "畫面分析需要後台已連接嘅 Qwen 視覺模型。",
  BUDGET_LIMIT: "已到今期模型預算上限。",
  INVALID_INPUT: "請檢查連結或輸入內容。",
  LOCAL_AUDIO_FAILED: "讀唔到呢段音訊，可以關閉語音轉寫再試。",
  BUSY: "翔陽仲喺度回應，請稍等。",
};
const clock = (s: number) =>
  Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const share = new URLSearchParams(location.search);
const sharedLink =
  (share.get("url") || share.get("text") || "").match(
    /https?:\/\/[^\s]+/i,
  )?.[0] || "";
type Voice = { fish: boolean; preferred: boolean };
export function Companion({
  browserLocal,
  speech,
  translate,
  model,
  refresh,
  share: sharePost,
}: {
  browserLocal?: boolean;
  speech: Voice;
  share: (s: string) => void;
  translate: boolean;
  model: string;
  refresh: () => void;
}) {
  const [library, setLibrary] = useState<Library>({
      items: [],
      notes: [],
      history: [],
    }),
    [kind, setKind] = useState<Kind>(
      sharedLink.includes("music.") ? "music" : "video",
    ),
    [chosen, choose] = useState(""),
    [url, setUrl] = useState(sharedLink),
    [title, setTitle] = useState(share.get("title") || ""),
    [query, setQuery] = useState(""),
    [results, setResults] = useState<{ source: string; items: Result[] }>(),
    [filter, setFilter] = useState("全部"),
    [err, error] = useState(""),
    [busy, setBusy] = useState(false);
  const serial = useRef(0);
  async function load() {
    const seq = ++serial.current;
    const lib = await request<Library>("library");
    if (seq === serial.current) setLibrary(lib);
  }
  const report = (e: unknown) =>
    error(
      errors[(e as Error).message] || "操作未完成：" + (e as Error).message,
    );
  useEffect(() => {
    load().catch(report);
  }, []);
  async function perform(f: () => Promise<void>) {
    setBusy(true);
    error("");
    try {
      await f();
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  async function added(i: Item) {
    choose(i.id);
    setKind(i.kind);
    setFilter("全部");
    await load();
  }
  const items = library.items.filter((i) => i.kind === kind);
  const item =
    items.find((i) => i.id === chosen) ||
    [...items].sort((a, b) => (b.played || 0) - (a.played || 0))[0];
  const link = (raw: string, name: string) =>
    request<Item>("add", { url: raw, title: name, kind }).then(added);
  return (
    <>
      <header>
        <b>陪伴</b>
      </header>
      <div className="scroll companion">
        <div className="mediaTabs">
          {(["video", "music"] as Kind[]).map((k) => (
            <button
              className={kind === k ? "active" : ""}
              key={k}
              onClick={() => {
                setKind(k);
                choose("");
                setFilter("全部");
              }}
            >
              {k === "music" ? <Music2 /> : <Film />}
              {k === "music" ? "一起聽歌" : "一起睇戲"}
            </button>
          ))}
        </div>
        <h2>{kind === "music" ? "我哋嘅共同歌單" : "我哋嘅放映室"}</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            perform(async () => {
              await link(url, title);
              setUrl("");
              setTitle("");
            });
          }}
        >
          <input
            aria-label="媒體連結"
            placeholder={
              kind === "music" ? "貼上歌曲或歌單連結" : "貼上影片連結"
            }
            required
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <input
            aria-label="媒體名稱"
            placeholder="名稱（可選）"
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <button className="primary" disabled={busy}>
            加入清單
          </button>
        </form>
        {kind === "video" ? (
          browserLocal ? <p>本地影片上傳仍在搬移中；目前可加入影片網址或使用 YouTube 官方播放器。</p> :
          <label className="fileButton">
            <Upload />
            上傳影片{" "}
            <input
              aria-label="上傳影片"
              type="file"
              accept=".mp4,.mov,.m4v,.webm"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file)
                  perform(async () => {
                    if (file.size > 2 * 1024 ** 3) throw Error("檔案超過 2 GB");
                    const res = await fetch(
                      root + "upload?title=" + encodeURIComponent(file.name),
                      {
                        method: "POST",
                        headers: { "Content-Type": "application/octet-stream" },
                        body: file,
                      },
                    );
                    if (!res.ok) throw Error("未能匯入影片");
                    await added(await res.json());
                  });
              }}
            />
          </label>
        ) : (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                perform(async () =>
                  setResults(
                    await request<{ source: string; items: Result[] }>(
                      "search",
                      { query },
                    ),
                  ),
                );
              }}
            >
              <input
                placeholder="歌名、歌手或關鍵字"
                value={query}
                required
                onChange={(e) => setQuery(e.target.value)}
              />
              <button disabled={busy}>搜尋歌曲</button>
            </form>
            <div className="mediaActions">
              {query && (
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={
                    "https://music.youtube.com/search?q=" +
                    encodeURIComponent(query)
                  }
                >
                  去 YouTube Music 搜尋 ↗
                </a>
              )}
              <button
                disabled={busy}
                onClick={() => {
                  if (
                    model.startsWith("mock") ||
                    confirm(
                      "由翔陽使用已啟用嘅模型同公開音樂目錄揀歌，會計入 API 預算。",
                    )
                  )
                    perform(async () =>
                      added(
                        await request<Item>("recommend", {
                          confirmExternal: true,
                        }),
                      ),
                    );
                }}
              >
                今次翔陽揀歌
              </button>
            </div>
            {results && (
              <div>
                <small>
                  {results.source} · {results.items.length} 個結果
                </small>
                {results.items.map((r) => (
                  <button
                    className="catalogRow"
                    key={r.url}
                    disabled={busy}
                    onClick={() =>
                      perform(() =>
                        link(
                          r.url,
                          r.title + " · " + r.snippet.split(" · ")[0],
                        ),
                      )
                    }
                  >
                    {r.title} · {r.snippet} ＋
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {busy && <small role="status">處理中…</small>}
        {err && <p role="alert">{err}</p>}
        {item && (
          <button
            onClick={() =>
              sharePost(
                item.title + (item.mode === "upload" ? "" : " " + item.url),
              )
            }
          >
            分享到朋友圈…
          </button>
        )}
        {item && (
          <Session
            key={item.id}
            {...{ item, model, translate, speech }}
            notes={library.notes.filter((n) => n.item === item.id)}
            reload={async () => {
              await load();
              refresh();
            }}
            onError={report}
          />
        )}
        <h3>{kind === "music" ? "共同歌單" : "觀看清單"}</h3>
        <div className="mediaTabs">
          {["全部", "收藏", "歷史"].map((f) => (
            <button
              key={f}
              className={filter === f ? "active" : ""}
              onClick={() => setFilter(f)}
            >
              {f}
            </button>
          ))}
        </div>
        {filter === "歷史"
          ? library.history
              .filter((h) => items.some((i) => i.id === h.item))
              .map((h, i) => (
                <button
                  className="catalogRow"
                  key={i}
                  onClick={() => choose(h.item)}
                >
                  {items.find((i) => i.id === h.item)?.title} ·{" "}
                  {new Date(h.created).toLocaleString("zh-HK")} ·{" "}
                  {clock(h.seconds)}
                </button>
              ))
          : items
              .filter((i) => filter !== "收藏" || i.saved)
              .map((i) => (
                <div className="libraryRow" key={i.id}>
                  <button onClick={() => choose(i.id)}>
                    {i.title}
                    <small>
                      {i.actor === "hinata" ? "翔陽" : "我"}揀嘅 ·{" "}
                      {clock(i.seconds)}
                    </small>
                  </button>
                  <button
                    aria-label={i.saved ? "取消收藏" : "收藏項目"}
                    onClick={() =>
                      perform(async () => {
                        await request("favorite", {
                          id: i.id,
                          saved: !i.saved,
                        });
                        await load();
                      })
                    }
                  >
                    <Bookmark fill={i.saved ? "currentColor" : "none"} />
                  </button>
                </div>
              ))}
        {!items.length && (
          <p>
            加入第一{kind === "music" ? "首想一齊聽嘅歌" : "套想一齊睇嘅戲"}。
          </p>
        )}
      </div>
    </>
  );
}

function Session({
  speech,
  item,
  notes,
  model,
  translate,
  reload,
  onError,
}: {
  speech: Voice;
  item: Item;
  notes: Library["notes"];
  model: string;
  translate: boolean;
  reload: () => Promise<void>;
  onError: (e: unknown) => void;
}) {
  const video = useRef<HTMLVideoElement>(null),
    pos = useRef<Position>({ seconds: item.seconds, track: item.track }),
    session = useRef(crypto.randomUUID()),
    lastSave = useRef(0),
    saved = useRef(""),
    lastRemark = useRef(Date.now()),
    serial = useRef(Promise.resolve()),
    previous = useRef<Uint8ClampedArray | null>(null);
  const [text, setText] = useState(""),
    [scene, setScene] = useState(""),
    [autoStatus, setAutoStatus] = useState(""),
    [sub, setSub] = useState(""),
    [vision, setVision] = useState(false),
    [audio, setAudio] = useState(false),
    [freq, frequency] = useState(0),
    [busy, working] = useState(false),
    [position, show] = useState(pos.current.seconds),
    [sampleSubs, setSampleSubs] = useState(false),
    lock = useRef(false),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(
    () => () => {
      if (sub) URL.revokeObjectURL(sub);
    },
    [sub],
  );
  const lastCue = useRef({ text: "", seconds: -100 });
  function frame() {
    const v = video.current;
    if (!vision || !v || !v.videoWidth || v.readyState < 2) return;
    const c = document.createElement("canvas");
    c.width = 240;
    c.height = Math.max(
      1,
      Math.min(320, Math.round((240 * v.videoHeight) / v.videoWidth)),
    );
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, c.width, c.height);
    const data = ctx.getImageData(0, 0, c.width, c.height).data,
      old = previous.current;
    previous.current = data;
    let diff = 0;
    if (old?.length === data.length) {
      for (let i = 0; i < data.length; i += 40)
        diff += Math.abs(data[i] - old[i]);
      if (diff / (data.length / 40) < 12) return;
    }
    return c.toDataURL("image/jpeg", 0.6).split(",")[1];
  }
  async function react(manual: boolean, preview = false) {
    if (lock.current) return;
    lock.current = true;
    working(true);
    try {
      const cues = video.current?.textTracks[0]?.activeCues;
      const currentCue =
        sampleSubs && cues
          ? Array.from(cues)
              .map((c) => (c as VTTCue).text)
              .join(" ")
              .slice(-600)
          : undefined;
      if (!manual && currentCue) {
        setAutoStatus("影片正有字幕對白，翔陽等呢句講完先考慮發言。");
        return;
      }
      const subtitle =
        currentCue ||
        (sampleSubs &&
        pos.current.seconds - lastCue.current.seconds < 12 &&
        pos.current.seconds >= lastCue.current.seconds
          ? lastCue.current.text
          : undefined);
      const image = frame();
      if (!manual && !preview && vision && !image && !subtitle && !audio && !scene) {
        setAutoStatus("未有新畫面；翔陽暫時保持安靜。");
        lastRemark.current = Date.now();
        return;
      }
      lastRemark.current = Date.now();
      const outcome = await request<{ quiet?: boolean; reason?: string }>("react", {
        id: item.id,
        ...pos.current,
        text: manual ? text : "",
        scene: scene.trim() || undefined,
        frame: image,
        subtitle: subtitle || undefined,
        audio,
        authorized: vision || audio || sampleSubs,
        automatic: !manual,
        preview,
      });
      if (alive.current) {
        setAutoStatus(
          outcome.quiet
            ? outcome.reason === "cooldown"
              ? "剛檢查過，等下一個合適時機再講。"
              : "翔陽今次選擇一齊安靜睇。"
            : "翔陽剛剛分享咗想法。",
        );
        if (manual) setText("");
        await reload();
      }
    } catch (e) {
      if (alive.current) {
        frequency(0);
        setAutoStatus("自動發言暫停，請檢查服務或預算。");
        onError(e);
      }
    } finally {
      lock.current = false;
      if (alive.current) working(false);
    }
  }
  function tick(p: Position, flush: boolean, playing: boolean) {
    if (Math.abs(p.seconds - pos.current.seconds) > 2)
      lastCue.current = { text: "", seconds: -100 };
    const cues = sampleSubs && video.current?.textTracks[0]?.activeCues;
    if (playing && cues && cues.length)
      lastCue.current = {
        text: Array.from(cues)
          .map((c) => (c as VTTCue).text)
          .join(" ")
          .slice(-600),
        seconds: p.seconds,
      };
    pos.current = p;
    if (alive.current) show(p.seconds);
    if (
      (flush || Date.now() - lastSave.current > 5000) &&
      saved.current !== JSON.stringify(p)
    ) {
      lastSave.current = Date.now();
      const signature = JSON.stringify(p);
      saved.current = signature;
      serial.current = serial.current
        .then(async () => {
          await request("progress", {
            id: item.id,
            session: session.current,
            ...p,
          });
          if (flush && alive.current) await reload();
        })
        .catch((e) => {
          saved.current = "";
          if (alive.current) onError(e);
        });
    }
    if (
      playing &&
      freq &&
      Date.now() - lastRemark.current > freq * 1000 &&
      !document.hidden
    )
      void react(false);
  }
  return (
    <div className="sessionPanel">
      <h3>{item.title}</h3>
      <SharedPlayer item={item} onTick={tick} videoRef={video} subtitle={sub} />
      <div className="mediaActions">
        <small>進度 {clock(position)}</small>
        {item.mode === "upload" && (
          <details>
            <summary>影片感知設定</summary>
            <p>
              只為有權分析嘅影片開啟。所選字幕、短段轉寫或取樣畫面會隨反應送到目前角色模型。
            </p>
            <label>
              <input
                type="checkbox"
                checked={vision}
                disabled={model !== "qwen3.7-plus"}
                onChange={(e) => setVision(e.target.checked)}
              />
              分享場景畫面（Qwen）
            </label>
            <label>
              <input
                type="checkbox"
                checked={audio}
                onChange={(e) => setAudio(e.target.checked)}
              />
              轉寫剛播放嘅最多八秒語音
            </label>
            <label>
              載入 WebVTT 字幕
              <input
                type="file"
                accept=".vtt"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setSub(URL.createObjectURL(f));
                }}
              />
            </label>
            <label>
              <input
                type="checkbox"
                disabled={!sub}
                checked={sampleSubs}
                onChange={(e) => setSampleSubs(e.target.checked)}
              />
              分享目前字幕
            </label>
          </details>
        )}
        {item.mode !== "external" && (
          <label>
            翔陽發言{" "}
            <select
              value={freq}
              onChange={(e) => {
                frequency(Number(e.target.value));
                lastRemark.current = Date.now();
                setAutoStatus(
                  Number(e.target.value)
                    ? "播放時先等最少間隔，之後翔陽會按情境決定講或保持安靜。"
                    : "翔陽會等你先開口。",
                );
              }}
            >
              <option value="0">只喺我開口時</option>
              <option value="90">偶爾 · 最少隔 90 秒</option>
              <option value="300">安靜 · 最少隔五分鐘</option>
            </select>
          </label>
        )}
      </div>
      {item.mode !== "upload" && (
        <p className="perceptionHint">
          呢個來源只提供標題同播放進度；翔陽讀唔到影片對白、字幕或聲音。你可以講述而家嘅片段，佢會知道係你提供嘅資料。
        </p>
      )}
      <label className="sceneHint">
        而家片段或一句對白（可選）
        <input
          value={scene}
          maxLength={600}
          placeholder="例如：主角剛剛講咗…"
          onChange={(e) => setScene(e.target.value)}
        />
      </label>
      {freq > 0 && <small role="status">{autoStatus}</small>}
      {item.mode !== "external" && (
        <button disabled={busy} onClick={() => void react(false, true)}>
          即刻試翔陽會否發言
        </button>
      )}
      {notes.map((n) => (
        <div key={n.id} className="mediaNote">
          <small>
            {n.actor === "hinata" ? "翔陽" : "我"} · {clock(n.seconds)}
          </small>
          <div>{n.content}</div>
          {translate && n.translation && <small>{n.translation}</small>}
          {n.actor === "hinata" && <Listen id={n.id} text={n.content} {...speech} />}
        </div>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void react(true);
        }}
      >
        <input
          placeholder="同翔陽講兩句…"
          value={text}
          maxLength={1000}
          onChange={(e) => setText(e.target.value)}
        />
        <button disabled={busy}>{busy ? "翔陽回應緊…" : "同翔陽交流"}</button>
      </form>
    </div>
  );
}
