import { useEffect, useRef, useState } from "react";
import { Bookmark, Film, Music2, Upload } from "lucide-react";
import { SharedPlayer, type Position } from "./shared-player";
import type { Item, Kind, Library } from "../shared/playback";
import { Listen, type Result } from "./media";
import { addWatched, nextAnalysisClip, parseTimedText, type Cue, type Interval } from "../shared/media-context";
import { defaultGeminiConfig, type GeminiConfig } from "../shared/gemini";
import { providerMessage } from "../shared/provider-error";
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
  ...providerMessage,
  DISCOVERY_MODEL:
    "選歌需要已連線嘅角色模型。可以先搜尋歌曲，或者喺後台連接模型。",
  SEARCH_FAILED: "暫時連唔到音樂目錄，可以直接貼歌曲連結。",
  NO_RESULTS: "今次未搵到新歌。",
  VISION_MODEL: "畫面分析需要後台已連接嘅 Qwen 視覺模型。",
  BUDGET_LIMIT: "已到今期模型預算上限。",
  GEMINI_DISABLED: "請先到後台「服務與用量」連接 Gemini，並開啟此媒體類型嘅感知功能。",
  GEMINI_LAYER_DISABLED: "請在後台另外開啟逐字稿、歌詞、畫面或音訊其中一項。",
  UNWATCHED_INTERVAL: "呢段未完整播放，請先播完再分析。",
  GEMINI_SOURCE_UNAVAILABLE: "此來源不能交予 Gemini 分析；可以匯入字幕或在原站觀看。",
  GEMINI_INVALID_REQUEST: "Gemini 未能接受呢段影片或時間範圍，請改用字幕匯入或較短片段。",
  GEMINI_ACCESS_DENIED: "Gemini 帳戶未獲准分析呢個影片來源。",
  GEMINI_VIDEO_UNAVAILABLE: "Gemini 無法取得呢部影片，可能係權限或地區限制。",
  GEMINI_TEMPORARY: "Gemini 影片服務暫時失敗；已保留播放資料，稍後可再試。",
  GEMINI_OUTPUT_LIMIT: "Gemini 回應喺思考期間用盡輸出上限，可改較高分析模式後再試。",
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
    if (!sharedLink) { load().catch(report); return; }
    // A PWA share opens the companion page with query parameters. Import it once,
    // then remove the parameters so a reload cannot add the same item again.
    void (async () => {
      try {
        const lib = await request<Library>("library");
        setLibrary(lib);
        const existing = lib.items.find((entry) => entry.url === sharedLink);
        if (existing) { choose(existing.id); setKind(existing.kind); }
        else {
          setBusy(true);
          const imported = await request<Item>("add", {
            url: sharedLink,
            title: share.get("title") || "",
            kind: sharedLink.includes("music.") ? "music" : "video",
          });
          await added(imported);
        }
        const params = new URLSearchParams(location.search);
        for (const key of ["url", "text", "title"]) params.delete(key);
        history.replaceState(null, "", location.pathname + (params.size ? "?" + params : "") + location.hash);
      } catch (failure) { report(failure); }
      finally { setBusy(false); }
    })();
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
                    if (browserLocal) {
                      if (file.size > 10 * 1024 ** 2) throw Error("瀏覽器本地影片上限 10 MB；較大影片請在原站觀看或使用本機伺服器。" );
                      const data = await new Promise<string>((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = () => resolve(String(reader.result));
                        reader.onerror = () => reject(reader.error);
                        reader.readAsDataURL(file);
                      });
                      await added(await request<Item>("upload", { title: file.name, data, mime: file.type }));
                      return;
                    }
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
            browserLocal={browserLocal}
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
  browserLocal,
  speech,
  item,
  notes,
  model,
  translate,
  reload,
  onError,
}: {
  browserLocal?: boolean;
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
    previous = useRef<Uint8ClampedArray | null>(null),
    ranges = useRef<Interval[]>([]),
    previousTick = useRef<{ seconds: number; track: number; playing: boolean } | null>(null),
    transcriptList = useRef<HTMLDivElement>(null),
    analysisEnd = useRef(-1),
    analysisBusy = useRef(false),
    analysisJob = useRef<Promise<void>>(Promise.resolve()),
    lastAnalysisTry = useRef(0),
    geminiConfig = useRef<GeminiConfig>(defaultGeminiConfig()),
    cueList = useRef<Cue[]>([]),
    prepared = useRef<Interval[]>([]),
    preparing = useRef(false),
    preparationFailed = useRef(false);
  const autoAnalysisBlocked = useRef(false);
  const [text, setText] = useState(""),
    [scene, setScene] = useState(""),
    [autoStatus, setAutoStatus] = useState(""),
    [sub, setSub] = useState(""),
    [vision, setVision] = useState(false),
    [audio, setAudio] = useState(false),
    [freq, frequency] = useState(0),
    [busy, working] = useState(false),
    [position, show] = useState(pos.current.seconds),
    [cues, setCues] = useState<Cue[]>([]),
    [seekTo, setSeekTo] = useState<number | null>(null),
    [searchCues, setSearchCues] = useState(""),
    [transcriptOpen, setTranscriptOpen] = useState(true),
    [contextReady, setContextReady] = useState(false),
    [settingsReady, setSettingsReady] = useState(false),
    [geminiCredential, setGeminiCredential] = useState(false),
    [geminiBlock, setGeminiBlock] = useState(""),
    [duration, setDuration] = useState(0),
    [durationTimedOut, setDurationTimedOut] = useState(false),
    [fullReady, setFullReady] = useState(false),
    [retrySeed, retryPreparation] = useState(0),
    [transcriptStatus, setTranscriptStatus] = useState(""),
    [geminiMode, setGeminiMode] = useState<"economy" | "smart" | "deep">("economy"),
    [sampleSubs, setSampleSubs] = useState(false),
    lock = useRef(false),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    void request<{ cues: Cue[]; watched: Interval[]; analysis: (Interval & { source: string })[]; diagnostic?: { context?: string | { clip?: Interval } } | null }>("context/" + item.id).then((data) => {
      if (alive.current) { setCues(data.cues); cueList.current = data.cues; ranges.current = data.watched; analysisEnd.current = analysisCursor(data); prepared.current = data.analysis.filter((part) => part.source === "gemini-full-transcript" || part.source === "gemini-transcript"); setFullReady(data.analysis.some((part) => part.source === "gemini-full-transcript")); setContextReady(true); }
    }).catch(() => { setTranscriptStatus("未能載入逐字稿"); setContextReady(true); });
    void fetch("/api/v1/gemini/settings").then((response) => response.ok ? response.json() : null).then((data) => { if (data?.config) { geminiConfig.current = data.config; setGeminiMode(data.config.mode); setGeminiCredential(["saved", "environment", "connected"].includes(data.credential)); const last = data.usage?.[0]; if (last?.errorCode === "GEMINI_REGION_UNAVAILABLE" || last?.errorCode === "GEMINI_RATE_LIMIT" && Date.now() - Number(last.created) < 300_000) setGeminiBlock(last.errorCode); } }).catch(() => {}).finally(() => setSettingsReady(true));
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
  useEffect(() => {
    const timer = setTimeout(() => setDurationTimedOut(true), 3000);
    return () => clearTimeout(timer);
  }, []);
  const lastCue = useRef({ text: "", seconds: -100 });
  function analysisCursor(data: { analysis: (Interval & { source: string })[] }) {
    return Math.max(-1, ...data.analysis.filter((part) => part.source === "gemini").map((part) => part.end));
  }
  async function loadContext() {
    const data = await request<{ cues: Cue[]; watched: Interval[]; analysis: (Interval & { source: string })[]; diagnostic?: { context?: string | { clip?: Interval } } | null }>("context/" + item.id);
    if (alive.current) { setCues(data.cues); cueList.current = data.cues; ranges.current = data.watched; analysisEnd.current = Math.max(analysisEnd.current, analysisCursor(data)); prepared.current = data.analysis.filter((part) => part.source === "gemini-full-transcript" || part.source === "gemini-transcript"); setFullReady(data.analysis.some((part) => part.source === "gemini-full-transcript")); }
  }
  useEffect(() => {
    const config = geminiConfig.current;
    const feature = item.kind === "music" ? config.enabled.lyrics : config.enabled.transcript;
    if (!contextReady || !settingsReady || preparing.current || preparationFailed.current || fullReady) return;
    // Imported captions already provide a transcript and avoid an unnecessary model call.
    if (cueList.current.some((cue) => cue.source === "imported")) { setTranscriptStatus("已載入匯入字幕，毋須再次產生逐字稿。"); return; }
    if (item.mode !== "youtube") { setTranscriptStatus("此來源暫時無法自動取得逐字稿；可匯入 SRT、WebVTT 或 LRC。"); return; }
    if (!feature || !config.enabled[item.kind === "music" ? "music" : "youtube"]) { setTranscriptStatus("自動逐字稿未啟用；請喺後台「服務與用量」開啟 Gemini 媒體理解及逐字稿。"); return; }
    if (!geminiCredential) { setTranscriptStatus("自動逐字稿未開始；請先喺後台「服務與用量」連接 Gemini。"); return; }
    if (geminiBlock) { setTranscriptStatus(providerMessage[geminiBlock] || geminiBlock); return; }
    if (!duration && !durationTimedOut) { setTranscriptStatus("正在讀取影片長度，準備全片逐字稿…"); return; }
    preparing.current = true;
    setTranscriptStatus("Gemini 正以一次請求生成全片逐字稿…");
    void request<{ transcriptCount: number; coverageEnd: number; duration: number }>("prepare-whole", { id: item.id, duration: Math.min(Math.floor(duration || 0), 10800), confirmExternal: true }).then(async (result) => {
      await loadContext();
      if (!alive.current) return;
      preparing.current = false;
      setFullReady(true);
      setTranscriptStatus(result.transcriptCount === 0
        ? "全片請求已完成，但 Gemini 未辨識到對白；可以匯入字幕再核對。"
        : result.duration && result.coverageEnd < result.duration - 60
          ? `全片請求已完成，取得 ${result.transcriptCount} 句；最後字幕喺 ${clock(result.coverageEnd)}，末段可能無對白或輸出未完整，請核對。`
          : `全片逐字稿請求已完成，取得 ${result.transcriptCount} 句；AI 內容請核對。`);
    }).catch((failure) => {
      preparationFailed.current = true;
      autoAnalysisBlocked.current = true;
      if (alive.current) setTranscriptStatus("逐字稿未能自動完成：" + (errors[(failure as Error).message] || (failure as Error).message));
    }).finally(() => { preparing.current = false; });
  }, [contextReady, settingsReady, geminiCredential, geminiBlock, duration, durationTimedOut, fullReady, retrySeed, item.id]);
  async function performTranscript(file: File) {
    if (file.size > 1_000_000) return setTranscriptStatus("字幕檔超過 1 MB。");
    working(true); setTranscriptStatus("匯入字幕中…");
    try {
      const contents = await file.text();
      const result = await request<{ count: number }>("transcript", { id: item.id, track: pos.current.track, text: contents });
      await loadContext(); setTranscriptStatus(`已匯入 ${result.count} 句；翔陽只會讀到實際播放過的部分。`);
      if (item.mode === "upload" || item.mode === "direct") {
        const format = (seconds: number) => new Date(seconds * 1000).toISOString().slice(11, 23);
        const vtt = "WEBVTT\n\n" + parseTimedText(contents).map((cue) => `${format(cue.start)} --> ${format(cue.end)}\n${cue.text}\n`).join("\n");
        setSub(URL.createObjectURL(new Blob([vtt], { type: "text/vtt" })));
      }
    } catch (e) { setTranscriptStatus("字幕未能匯入：" + (e as Error).message); }
    finally { working(false); }
  }
  function geminiReady() {
    const config = geminiConfig.current;
    return item.mode === "youtube" && config.enabled[item.kind === "music" ? "music" : "youtube"] &&
      (item.kind === "music" ? config.enabled.lyrics || config.enabled.audio : config.enabled.transcript || config.enabled.frames || config.enabled.audio);
  }
  async function analyzeCurrent(manual = true, forQuestion = false) {
    if (analysisBusy.current || !geminiReady()) {
      if (manual) setTranscriptStatus("先喺後台啟用 Gemini 媒體感知同逐字稿功能。");
      return;
    }
    const seconds = pos.current.seconds;
    const maxSeconds = { economy: 45, smart: 90, deep: 120 }[geminiMode];
    const clip = nextAnalysisClip(ranges.current, analysisEnd.current, seconds, forQuestion ? Math.min(20, maxSeconds) : maxSeconds, forQuestion || manual ? 3 : analysisEnd.current < 0 ? 8 : 20);
    if (!clip) {
      if (manual) setTranscriptStatus("先播放影片幾秒；未睇過嘅片段唔會交畀日向分析。");
      return;
    }
    if (manual && !confirm(`將公開 YouTube ${item.kind === "music" ? "歌曲" : "影片"}剛播放過的 ${Math.round(clip.end - clip.start)} 秒交予 Gemini 分析，可能產生費用。繼續？`)) return;
    analysisBusy.current = true; lastAnalysisTry.current = Date.now();
    if (alive.current) setTranscriptStatus(`Gemini 正分析已播放片段 ${clock(clip.start)}–${clock(clip.end)}…`);
    try {
      await serial.current;
      await request("progress", { id: item.id, session: session.current, ...pos.current, watched: ranges.current.slice(-500) });
      const result = await request<{ transcriptCount: number; summary: string }>("analyze", { id: item.id, ...clip, confirmExternal: true });
      analysisEnd.current = Math.max(analysisEnd.current, clip.end);
      await loadContext();
      autoAnalysisBlocked.current = false;
      if (alive.current) setTranscriptStatus(`已分析至 ${clock(clip.end)}；新增 ${result.transcriptCount} 句 AI 逐字稿${result.transcriptCount ? "（待核對）" : "，呢段未辨識到對白"}。`);
    } catch (e) { autoAnalysisBlocked.current = true; if (alive.current) setTranscriptStatus("分析未完成：" + (errors[(e as Error).message] || (e as Error).message)); }
    finally { analysisBusy.current = false; }
  }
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
      await serial.current;
      await request("progress", { id: item.id, session: session.current, ...pos.current, watched: ranges.current.slice(-500) });
      if (!manual && analysisBusy.current) await analysisJob.current;
      if (!manual && cueList.current.some((cue) => cue.start <= pos.current.seconds && cue.end >= pos.current.seconds)) {
        setAutoStatus("影片仲有對白，翔陽等呢句講完先出聲。");
        return;
      }
      if (manual && text.trim() && geminiReady() &&
        (geminiConfig.current.enabled.frames || geminiConfig.current.enabled.audio || !fullReady && !prepared.current.some((part) => part.start <= pos.current.seconds - 3 && part.end >= pos.current.seconds - 1))) {
        if (analysisBusy.current) await analysisJob.current;
        else if (Date.now() - lastAnalysisTry.current > 30_000) await analyzeCurrent(false, true);
      }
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
    const old = previousTick.current;
    if (old && old.track === p.track) ranges.current = addWatched(ranges.current, old.seconds, p.seconds, old.playing && playing);
    previousTick.current = { ...p, playing };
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
            watched: ranges.current.slice(-500),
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
      geminiReady() &&
      !autoAnalysisBlocked.current &&
      !preparing.current &&
      !analysisBusy.current &&
      Date.now() - lastAnalysisTry.current > 30_000 &&
      !document.hidden &&
      !((cueList.current.some((cue) => cue.source === "imported" && cue.end >= p.seconds - 15 && cue.start <= p.seconds) || fullReady || prepared.current.some((part) => part.start <= p.seconds - 15 && part.end >= p.seconds)) && !geminiConfig.current.enabled.frames && !geminiConfig.current.enabled.audio) &&
      nextAnalysisClip(ranges.current, analysisEnd.current, p.seconds, { economy: 45, smart: 90, deep: 120 }[geminiMode], analysisEnd.current < 0 ? 8 : 20)
    ) analysisJob.current = analyzeCurrent(false);
    if (
      playing &&
      freq &&
      Date.now() - lastRemark.current > freq * 1000 &&
      !document.hidden
    )
      void react(false);
  }
  useEffect(() => {
    const list = transcriptList.current;
    const current = list?.querySelector<HTMLElement>("button.current");
    if (list && current && !searchCues) list.scrollTop = current.offsetTop - list.offsetTop - list.clientHeight / 3;
  }, [Math.floor(position), cues, searchCues]);
  return (
    <div className="sessionPanel">
      <h3>{item.title}</h3>
      <SharedPlayer item={item} onTick={tick} videoRef={video} subtitle={sub} seekTo={seekTo} onDuration={setDuration} />
      <details className="transcriptPanel" open={transcriptOpen} onToggle={(event) => setTranscriptOpen(event.currentTarget.open)}>
        <summary>逐字稿 {cues.length ? `· ${cues.length} 句` : "· 尚未取得"}</summary>
        <p>字幕匯入同播放互相獨立。YouTube 嵌入播放器唔提供字幕文字；可匯入你有權使用的 SRT、WebVTT 或 LRC，或按設定用 Gemini 分析公開影片。</p>
        <label>匯入字幕／歌詞 <input type="file" accept=".srt,.vtt,.lrc,text/plain" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void performTranscript(file); }} /></label>
        {item.mode === "youtube" && <button disabled={analysisBusy.current} onClick={() => { analysisJob.current = analyzeCurrent(); }}>用 Gemini 分析剛播放的片段</button>}
        {preparationFailed.current && <button onClick={() => { preparationFailed.current = false; autoAnalysisBlocked.current = false; retryPreparation((count) => count + 1); }}>手動重試逐字稿</button>}
        {geminiBlock && !preparationFailed.current && <button onClick={() => { setGeminiBlock(""); autoAnalysisBlocked.current = false; }}>網絡或額度已恢復，手動重試</button>}
        {transcriptStatus && <p role="status">{transcriptStatus}</p>}
        <input aria-label="搜尋逐字稿" placeholder="搜尋逐字稿" value={searchCues} onChange={(e) => setSearchCues(e.target.value)} />
        <div className="transcriptLines" ref={transcriptList}>{cues.filter((cue) => !searchCues || cue.text.includes(searchCues)).map((cue, index) => <button key={cue.start + ":" + index} className={cue.start <= position && cue.end >= position ? "current" : ""} onClick={() => { setSeekTo(null); requestAnimationFrame(() => setSeekTo(cue.start)); }}><small>{clock(cue.start)} · {cue.source === "gemini" ? "AI 生成 · 待核對" : "匯入字幕"}</small><span>{cue.text}</span>{translate && cue.translation && <small>{cue.translation}</small>}</button>)}</div>
      </details>
      <div className="mediaActions">
        <small>進度 {clock(position)}</small>
        {item.mode === "upload" && !browserLocal && (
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
        {item.mode === "upload" && browserLocal && <p className="perceptionHint">影片只喺目前瀏覽器播放同保存；翔陽目前只知標題、進度同你描述嘅片段，未接入畫面或對白分析。</p>}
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
      {item.mode !== "upload" && !cues.length && (
        <p className="perceptionHint">
          暫時未有可供翔陽讀取嘅對白。已啟用 Gemini 嘅公開 YouTube 片段會喺播放後分段分析；亦可以匯入字幕，或講述而家嘅片段。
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
