import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowLeft, BookHeart, CheckCheck, Headphones, Heart, Images,
  Languages, MessageCircle, Mic, Moon, Phone, Plus, Send, Settings2,
  Sun, Trash2, UserRound,
} from "lucide-react";
import {
  fresh,
  importWorld,
  readWorld,
  writeWorld,
  type World,
  type Message,
  type Post,
  type Media,
} from "./phone-store";
import { answer, songSearch } from "./phone-ai";
import { dataUrl, fishSpeech, fishTranscribe, voiceId } from "./phone-voice";
import { resolveMedia } from "../shared/playback";
import { SharedPlayer, type Position } from "./shared-player";
import { BrowserAdmin } from "./browser-admin";
import type { Item } from "../shared/playback";
import "./phone.css";
const id = () => crypto.randomUUID(),
  date = (n: number) =>
    new Date(n).toLocaleString("zh-HK", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
const link = (text: string) =>
  text.split(/(https?:\/\/[^\s]+)/).map((part, i) =>
    i % 2 ? (
      <a key={i} href={part} target="_blank" rel="noreferrer">
        {part}
      </a>
    ) : (
      part
    ),
  );
function PhonePlayer({
  media,
  mode,
  save,
  playback,
}: {
  media: Media;
  mode: ReturnType<typeof resolveMedia>;
  save: (position: Position) => void;
  playback: (position: Position, playing: boolean) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastSaved = useRef(0);
  const item: Item = {
    ...media,
    ...mode,
    track: media.track ?? 0,
    actor: "user",
    saved: Number(media.saved),
    played: null,
  };
  return (
    <SharedPlayer
      item={item}
      videoRef={videoRef}
      subtitle=""
      onTick={(position, flush, playing) => {
        playback(position, playing);
        if (flush || Date.now() - lastSaved.current > 5000) {
          lastSaved.current = Date.now();
          save(position);
        }
      }}
    />
  );
}
function App() {
  const [world, setWorld] = useState<World>(),
    [page, setPage] = useState(location.hash === "#admin" ? "後台管理" : "聊天"),
    [draft, setDraft] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [searchResults, setSearchResults] = useState<
      { title: string; url: string; source: string; snippet: string }[]
    >([]),
    [query, setQuery] = useState(""),
    [mediaTitle, setMediaTitle] = useState(""),
    [selected, setSelected] = useState(""),
    [recording, setRecording] = useState(false),
    [clip, setClip] = useState<{ audio: string; blob: Blob }>(),
    [transcript, setTranscript] = useState(""),
    [callOpen, setCallOpen] = useState(false),
    [callStatus, setCallStatus] = useState(""),
    [sampleVoice, setSampleVoice] = useState("");
  const [mediaScene, setMediaScene] = useState("");
  const [mediaTalk, setMediaTalk] = useState("");
  const [mediaStatus, setMediaStatus] = useState("");
  const [songQuery, setSongQuery] = useState("");
  const [songResults, setSongResults] = useState<Awaited<ReturnType<typeof songSearch>>>([]);
  const ref = useRef<World>(undefined);
  const end = useRef<HTMLDivElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const recordTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const callRef = useRef(false);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const playbackRef = useRef({ id: "", playing: false, seconds: 0, startedAt: 0, lastRemarkAt: 0 });
  const mediaBusyRef = useRef(false);
  useEffect(() => {
    history.replaceState(null, "", location.pathname + (page === "後台管理" ? "#admin" : ""));
  }, [page]);
  useEffect(() => {
    readWorld()
      .then((w) => {
        ref.current = w;
        setWorld(w);
        navigator.storage?.persist?.().catch(() => {});
      })
      .catch((e) => setError(String(e)));
  }, []);
  function update(fn: (w: World) => World) {
    const next = fn(structuredClone(ref.current!));
    ref.current = next;
    setWorld(next);
    const saved = saveQueue.current.catch(() => {}).then(() => writeWorld(next));
    saveQueue.current = saved;
    saved.catch((e) => setError("儲存失敗，請即時匯出備份。" + e));
    return saved;
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function picture(file: File) {
    if (file.size > 2500000) throw Error("圖片最多 2.5 MB");
    return new Promise<string>((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result));
      r.onerror = () => no(r.error);
      r.readAsDataURL(file);
    });
  }
  function useVoiceRequest() {
    const today = new Date().toISOString().slice(0, 10);
    const usage = ref.current!.voiceUsage;
    const count = usage?.date === today ? usage.count : 0;
    if (count >= 20) throw Error("今日已達 20 次 Fish 語音請求上限");
    update((w) => {
      w.voiceUsage = { date: today, count: count + 1 };
      return w;
    });
  }
  async function speak(message: Message, autoplay = false) {
    const current = ref.current!;
    if (!current.fishKey || !current.fishVoiceId)
      throw Error("請先在設定輸入 Fish API Key 及 Voice ID");
    useVoiceRequest();
    const audio = await fishSpeech(current.fishKey, voiceId(current.fishVoiceId), message.text);
    update((w) => {
      const target = w.messages.find((m) => m.id === message.id);
      if (target) target.audio = audio;
      return w;
    });
    if (autoplay && callRef.current) {
      try {
        await new Audio(audio).play();
      } catch {
        setCallStatus("聲音已生成，請按下方播放鍵。");
      }
    }
  }
  async function sendTurn(text: string, audio?: string, medium: Message["medium"] = "text") {
    if (!text.trim() || busy || !ref.current) return;
    const before = ref.current;
    const msg: Message = {
      id: id(), actor: "user", text: text.trim(), audio, medium, created: Date.now(),
    };
    update((w) => {
      w.messages.push(msg);
      return w;
    });
    end.current?.scrollIntoView();
    await run(async () => {
      let result;
      if (before.apiKey && !before.model?.startsWith("mock")) result = await answer(before, medium === "call" ? "call" : "chat", text);
      else
        result = {
          ja: "うん、聞いてるよ。続き、話して？",
          zh: "嗯，我聽緊。你繼續講吖。",
          calls: before.calls,
        };
      const reply: Message = {
        id: id(), actor: "hinata", text: result.ja, zh: result.zh,
        medium, created: Date.now(),
      };
      update((w) => {
        w.calls = result.calls;
        if ("usage" in result && result.usage)
          w.usage?.unshift({ id: id(), ...result.usage, created: Date.now() });
        w.messages.push(reply);
        if (
          "memory" in result &&
          result.memory &&
          !w.memories.some((m) => m.content === result.memory)
        )
          w.memories.unshift({
            id: id(),
            content: result.memory,
            kind: "聊天記憶",
            scope: "private",
            created: Date.now(),
            source: msg.id,
          });
        return w;
      });
      if ("search" in result && result.search) {
        const found = await songSearch(result.search);
        if (found[0])
          update((w) => {
            w.messages.at(-1)!.link = found[0];
            w.media.push({
              id: id(),
              kind: "music",
              title: found[0].title,
              url: found[0].url,
              seconds: 0,
              saved: false,
              created: Date.now(),
            });
            return w;
          });
      }
      if (medium === "call" && callRef.current) {
        setCallStatus("翔陽講緊…");
        await speak(reply, true);
        if (callRef.current) setCallStatus("到你講，按『開始講』。");
      }
    });
  }
  async function send() {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    await sendTurn(text);
  }
  function deleteMessage(messageId: string) {
    if (!confirm("刪除呢則訊息？由佢建立的未鎖定記憶亦會刪除。")) return;
    void update((w) => {
      const index = w.messages.findIndex((message) => message.id === messageId);
      if (index < 0) return w;
      const redacted = [messageId];
      for (let i = index + 1; i < w.messages.length; i++) {
        if (w.messages[i].actor === "user") break;
        redacted.push(w.messages[i].id);
      }
      w.redactedSources = [...new Set([...(w.redactedSources || []), ...redacted])];
      w.messages.splice(index, 1);
      w.memories = w.memories.filter((memory) => memory.source !== messageId || memory.locked);
      return w;
    });
  }
  function stopRecording() {
    if (recordTimer.current) clearTimeout(recordTimer.current);
    if (recorder.current?.state === "recording") recorder.current.stop();
  }
  async function startRecording(forCall = false) {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
      throw Error("呢個瀏覽器唔支援咪高峰錄音");
    if (forCall && (!ref.current?.apiKey || !ref.current?.fishKey || !ref.current?.fishVoiceId))
      throw Error("語音通話需要 DeepSeek Key、Fish Key 同 Voice ID");
    const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.current = mic;
    const preferred = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"]
      .find((kind) => MediaRecorder.isTypeSupported(kind));
    const capture = new MediaRecorder(mic, preferred ? { mimeType: preferred, audioBitsPerSecond: 64000 } : { audioBitsPerSecond: 64000 });
    const chunks: Blob[] = [];
    recorder.current = capture;
    capture.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    capture.onstop = () => {
      setRecording(false);
      mic.getTracks().forEach((track) => track.stop());
      stream.current = null;
      const blob = new Blob(chunks, { type: capture.mimeType || preferred || "audio/webm" });
      if (!blob.size) return setError("錄音係空嘅，請再試一次。");
      if (blob.size > 3_000_000) return setError("錄音太大，請錄短一點。");
      void run(async () => {
        const audio = await dataUrl(blob);
        if (forCall) {
          if (!callRef.current) return;
          setCallStatus("Fish 轉寫緊…");
          useVoiceRequest();
          const words = await fishTranscribe(ref.current!.fishKey!, blob);
          if (!callRef.current) return;
          setCallStatus("我 · " + words);
          await sendTurn(words, audio, "call");
        } else {
          setClip({ audio, blob });
          setTranscript("");
        }
      });
    };
    capture.start();
    setRecording(true);
    setCallStatus(forCall ? "聆聽中；講完按『講完，送出』。" : "錄音中");
    recordTimer.current = setTimeout(stopRecording, forCall ? 24000 : 60000);
  }
  async function hinataPost() {
    if (ref.current?.model?.startsWith("mock")) return setError("請先選用已連接的聊天模型。");
    await run(async () => {
      const r = await answer(
        ref.current!,
        "post",
        "你今天想分享甚麼生活片段？",
      );
      update((w) => {
        w.calls = r.calls;
        w.posts.unshift({
          id: id(),
          actor: "hinata",
          text: r.ja,
          created: Date.now(),
          likes: [],
          comments: [],
        });
        return w;
      });
    });
  }
  async function share() {
    const text = draft.trim();
    if (!text) return;
    update((w) => {
      w.posts.unshift({
        id: id(),
        actor: "user",
        text,
        created: Date.now(),
        likes: [],
        comments: [],
      });
      return w;
    });
    setDraft("");
  }
  function download() {
    const copy = structuredClone(ref.current!);
    copy.apiKey = "";
    copy.fishKey = "";
    copy.calls = { date: "", count: 0 };
    copy.voiceUsage = { date: "", count: 0 };
    const blob = new Blob([JSON.stringify(copy)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download =
      "across-worlds-phone-" + new Date().toISOString().slice(0, 10) + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function importFile(file: File) {
    const next = importWorld(JSON.parse(await file.text()));
    if (!confirm("匯入會取代手機現有資料。建議先匯出備份。繼續？")) return;
    next.apiKey = ref.current!.apiKey;
    next.fishKey = ref.current!.fishKey;
    await saveQueue.current;
    ref.current = next;
    await writeWorld(next);
    setWorld(next);
    setError("");
  }
  async function mediaResponse(mediaId: string, scene = "", automatic = false) {
    const snapshot = ref.current;
    const item = snapshot?.media.find((m) => m.id === mediaId);
    if (!snapshot?.apiKey || snapshot.model?.startsWith("mock") || !item || mediaBusyRef.current) return;
    const mediaItem = item;
    mediaBusyRef.current = true;
    playbackRef.current.lastRemarkAt = Date.now();
    setMediaStatus("翔陽諗緊而家適唔適合講嘢…");
    try {
      const description = scene.trim();
      const previous = (item.notes || []).slice(-5).map((n) => (n.actor === "user" ? "朋友" : "翔陽") + "：" + n.text);
      const input = JSON.stringify({
        activity: item.kind === "music" ? "一起聽歌" : "一起看影片",
        title: item.title,
        progressSeconds: Math.floor(playbackRef.current.id === item.id ? playbackRef.current.seconds : item.seconds),
        evidence: description ? "以下是朋友對片段的描述，並非你親自看見或聽見" : "只有標題與進度；沒有畫面、音訊或字幕",
        friendDescription: description || null,
        recentConversation: previous,
        initiation: automatic ? "如果無貼題想法可以保持安靜" : "朋友邀請你講兩句",
      });
      const result = await answer(snapshot, "media", input);
      await update((w) => {
        w.calls = result.calls;
        w.usage?.unshift({ id: id(), ...result.usage, created: Date.now() });
        if (result.ja.trim()) {
          const target = w.media.find((m) => m.id === mediaId);
          if (target) {
            target.notes ||= [];
            target.notes.push({
            id: id(), actor: "hinata", text: result.ja, zh: result.zh,
            seconds: Math.floor(playbackRef.current.seconds || mediaItem.seconds),
            created: Date.now(), evidence: description ? "user-description" : "title",
            });
          }
          if (target && !w.memories.some((m) => m.source === "media:" + mediaId))
            w.memories.unshift({
              id: id(), content: "與朋友一起" + (mediaItem.kind === "music" ? "聽" : "看") + "《" + mediaItem.title + "》",
              kind: "共同娛樂", scope: "private", source: "media:" + mediaId,
              created: Date.now(),
            });
        }
        return w;
      });
      setMediaStatus(result.ja.trim() ? "翔陽剛剛分享咗想法。" : "翔陽今次選擇保持安靜。");
    } catch (reason) {
      setMediaStatus("暫時未能取得翔陽回應：" + String(reason));
    } finally {
      mediaBusyRef.current = false;
    }
  }
  useEffect(() => {
    const timer = setInterval(() => {
      const frequency = ref.current?.companionFrequency || 0;
      const state = playbackRef.current;
      if (!frequency || !ref.current?.apiKey || ref.current.model?.startsWith("mock") || !state.playing || !state.id || !state.startedAt || mediaBusyRef.current) return;
      if (Date.now() - state.startedAt < frequency * 1000 || Date.now() - state.lastRemarkAt < frequency * 1000) return;
      void mediaResponse(state.id, "", true);
    }, 5000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (page !== "一起聽歌" && page !== "一起睇戲") playbackRef.current.playing = false;
  }, [page]);
  if (!world) return <p>載入中… {error}</p>;
  const visible = world.media.filter((m) =>
    page === "一起聽歌" ? m.kind === "music" : m.kind === "video",
  );
  const active = visible.find((m) => m.id === selected) || visible[0];
  let mode: ReturnType<typeof resolveMedia> | undefined;
  try {
    if (active) mode = active.url.startsWith("data:video/")
      ? { mode: "upload", video: "", playlist: "" }
      : resolveMedia(active.url);
  } catch {}
  const companionPage = ["陪伴", "一起聽歌", "一起睇戲"].includes(page);
  const avatar = world.avatar || "./hinata.jpg";
  if (page === "後台管理")
    return (
      <BrowserAdmin
        world={world}
        update={update}
        exit={() => setPage("聊天")}
        openSettings={() => setPage("設定")}
        download={download}
        importFile={importFile}
        picture={picture}
        error={error}
      />
    );
  return (
    <div className={"phone " + (world.dark ? "dark" : "")}>
      <header className="phoneHeader">
        {page === "聊天" ? (
          <>
            <img className="headerAvatar" src={avatar} alt="日向翔陽" />
            <div className="identity">
              <strong>日向翔陽</strong>
              <small><i />{world.apiKey ? "私人對話" : "本機測試模式"}</small>
            </div>
            <div className="headerTools">
              <button
                title="語音通話"
                aria-label="語音通話"
                onClick={() => {
                  callRef.current = true;
                  setCallOpen(true);
                  setCallStatus("按『開始講』，你講完後翔陽會回應。");
                }}
              ><Phone /></button>
              <button
                title={world.translation ? "收起繁中翻譯" : "顯示繁中翻譯"}
                aria-label={world.translation ? "收起繁中翻譯" : "顯示繁中翻譯"}
                className={world.translation ? "selected" : ""}
                onClick={() => update((w) => { w.translation = !w.translation; return w; })}
              ><Languages /></button>
              <button title="設定" aria-label="設定" onClick={() => setPage("設定")}><Settings2 /></button>
            </div>
          </>
        ) : (
          <>
            {["一起聽歌", "一起睇戲", "設定"].includes(page) && (
              <button title="返回" aria-label="返回" onClick={() => setPage(page === "設定" ? "聊天" : "陪伴")}><ArrowLeft /></button>
            )}
            <strong className="pageTitle">{page === "回憶" ? "共同回憶" : page}</strong>
            {page !== "設定" && <button className="headerEnd" title="設定" aria-label="設定" onClick={() => setPage("設定")}><Settings2 /></button>}
          </>
        )}
      </header>
      <main
        className={page === "聊天" ? "chatPage" : "contentPage"}
        style={page === "聊天" ? { backgroundImage: `linear-gradient(var(--shade),var(--shade)),url(${world.background || "./river.jpg"})` } : undefined}
      >
        {page === "聊天" && (
          <>
            <div className="phoneThread">
              {!world.apiKey && <p className="testHint">測試模式 · 到設定輸入 DeepSeek API Key 後先會產生真正回覆。</p>}
              {world.messages.map((m, i) => {
                const previous = world.messages[i - 1];
                const day = !previous || new Date(previous.created).toDateString() !== new Date(m.created).toDateString();
                return (
                  <React.Fragment key={m.id}>
                    {day && <div className="dayStamp">{new Date(m.created).toLocaleDateString("zh-HK", { month: "long", day: "numeric" })}</div>}
                    <div className={"chatMessage " + (m.actor === "user" ? "mine" : "")}>
                      {m.actor === "hinata" && <img className="messageAvatar" src={avatar} alt="" />}
                      <div className="messageBody">
                        <div className="bubble">
                          <div>{link(m.text)}</div>
                          {m.image && <img src={m.image} alt="分享的圖片" />}
                          {m.audio && <audio controls src={m.audio} />}
                          {world.translation && m.zh && <div className="translation">{m.zh}</div>}
                          {m.link && <p className="sourceCard"><a href={m.link.url} target="_blank" rel="noreferrer">{m.link.title} · {m.link.source} ↗</a></p>}
                          {m.actor === "hinata" && !m.audio && world.fishKey && world.fishVoiceId && (
                            <button className="listenButton" aria-label="生成語音" disabled={busy} onClick={() => void run(() => speak(m))}>♫ 日向聲音</button>
                          )}
                        </div>
                        <small className="messageTime">{new Date(m.created).toLocaleTimeString("zh-HK", { hour: "2-digit", minute: "2-digit" })}{m.actor === "user" && <CheckCheck size={14} />}<button className="messageDelete" title="刪除訊息" aria-label="刪除訊息" onClick={() => deleteMessage(m.id)}><Trash2 size={13} /></button></small>
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
              <div ref={end} />
            </div>
            <div className="phoneDock">
              {recording && !callOpen && (
                <button className="recordStop" aria-label="停止錄音" onClick={stopRecording}>● 錄音中 · 按此停止</button>
              )}
              <div className="composer">
                <label className="attachButton" title="分享圖片" aria-label="分享圖片">
                  <Plus />
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void run(async () => {
                        const image = await picture(f);
                        update((w) => { w.messages.push({ id: id(), actor: "user", text: "分享咗一張相片", image, created: Date.now() }); return w; });
                      });
                    }}
                  />
                </label>
                <input
                  aria-label="訊息"
                  placeholder="輸入訊息…"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") void send(); }}
                />
                <button title="錄語音訊息" aria-label="錄語音訊息" disabled={busy || recording} onClick={() => void run(() => startRecording())}><Mic /></button>
                <button className="sendButton" aria-label="傳送" title="傳送" disabled={busy || !draft.trim()} onClick={() => void send()}><Send /></button>
              </div>
            {clip && !callOpen && (
              <section className="voicePanel">
                <strong>語音訊息</strong>
                <audio controls src={clip.audio} />
                <p className="hint">翔陽需要文字先可以理解錄音。你可以用 Fish 轉寫，或者自己輸入。</p>
                <button
                  disabled={busy || !world.fishKey}
                  onClick={() => void run(async () => {
                    useVoiceRequest();
                    setTranscript(await fishTranscribe(ref.current!.fishKey!, clip.blob));
                  })}
                >
                  Fish 轉文字
                </button>
                <input
                  aria-label="語音文字"
                  placeholder="錄音內容（可修改）"
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                />
                <div className="row">
                  <button
                    className="pill"
                    disabled={busy || !transcript.trim()}
                    onClick={() => {
                      const recording = clip.audio;
                      const words = transcript.trim();
                      setClip(undefined);
                      setTranscript("");
                      void sendTurn(words, recording, "voice");
                    }}
                  >傳送語音</button>
                  <button onClick={() => setClip(undefined)}>取消</button>
                </div>
              </section>
            )}
            {callOpen && (
              <section className="voicePanel" aria-label="語音通話">
                <strong>與翔陽逐輪通話</strong>
                <p>{callStatus}</p>
                <p className="hint">每輪按鈕錄音；Fish 轉寫、DeepSeek 回覆、Fish 生成日文聲音。Fish 轉寫可能收費。未接入持續串流通話。</p>
                <div className="row">
                  <button
                    className="pill"
                    disabled={busy}
                    onClick={() => recording ? stopRecording() : void run(() => startRecording(true))}
                  >{recording ? "講完，送出" : "開始講"}</button>
                  <button onClick={() => {
                    callRef.current = false;
                    stopRecording();
                    setCallOpen(false);
                    setCallStatus("");
                  }}>掛斷</button>
                </div>
              </section>
            )}
            </div>
          </>
        )}
        {page === "朋友圈" && (
          <>
            <div className="socialCover" style={{ backgroundImage: `url(${world.background || "./river.jpg"})` }}>
              <img src={avatar} alt="日向翔陽" />
              <strong>朋友圈</strong>
            </div>
            <textarea
              placeholder="今日有咩想分享？"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <div className="row">
              <button className="pill" onClick={share}>
                發佈
              </button>
              <button
                disabled={busy || !world.apiKey}
                onClick={() => void hinataPost()}
              >
                請翔陽分享近況
              </button>
            </div>
            {world.posts.map((p) => (
              <article key={p.id} className="socialPost">
                <div className="postIdentity">
                  {p.actor === "hinata" ? <img src={avatar} alt="" /> : <span className="userFace"><UserRound /></span>}
                  <div><b>{p.actor === "user" ? "我" : "日向翔陽"}</b><small>{date(p.created)}</small></div>
                </div>
                <p>{p.text}</p>
                {p.image && <img src={p.image} />}
                <div className="row">
                  <button
                    onClick={() =>
                      update((w) => {
                        const x = w.posts.find((x) => x.id === p.id)!;
                        x.likes = x.likes.includes("user")
                          ? x.likes.filter((a) => a !== "user")
                          : [...x.likes, "user"];
                        return w;
                      })
                    }
                  >
                    <Heart fill={p.likes.includes("user") ? "currentColor" : "none"} /> {p.likes.length}
                  </button>
                  <button
                    onClick={() => {
                      const text = prompt("留言");
                      if (text?.trim())
                        update((w) => {
                          w.posts
                            .find((x) => x.id === p.id)!
                            .comments.push({
                              id: id(),
                              actor: "user",
                              text: text.trim(),
                              created: Date.now(),
                            });
                          return w;
                        });
                    }}
                  >
                    <MessageCircle /> {p.comments.length}
                  </button>
                </div>
                {p.comments.map((c) => (
                  <p key={c.id}>
                    <small>{c.actor === "user" ? "我" : "翔陽"}</small> {c.text}
                  </p>
                ))}
              </article>
            ))}
            {!world.posts.length && <p className="empty">仲未有人發佈。</p>}
          </>
        )}
        {page === "陪伴" && (
          <section className="companionHome">
            <p className="eyebrow">同一個世界，一齊留喺呢段時間</p>
            <h2>今日想同翔陽做咩？</h2>
            <button onClick={() => setPage("一起聽歌")}>
              <span className="tileIcon"><Headphones /></span>
              <span><strong>一起聽歌</strong><small>共同歌單 · {world.media.filter((m) => m.kind === "music").length} 首</small></span>
              <span className="tileArrow">›</span>
            </button>
            <button onClick={() => setPage("一起睇戲")}>
              <span className="tileIcon"><Images /></span>
              <span><strong>一起睇戲</strong><small>觀看清單 · {world.media.filter((m) => m.kind === "video").length} 部</small></span>
              <span className="tileArrow">›</span>
            </button>
          </section>
        )}
        {(page === "一起聽歌" || page === "一起睇戲") && (
          <>
            <div className="mediaTabs">
              <button className={page === "一起睇戲" ? "active" : ""} onClick={() => { setPage("一起睇戲"); setSelected(""); }}>一起睇戲</button>
              <button className={page === "一起聽歌" ? "active" : ""} onClick={() => { setPage("一起聽歌"); setSelected(""); }}>一起聽歌</button>
            </div>
            <h2>{page === "一起聽歌" ? "我哋嘅共同歌單" : "我哋嘅放映室"}</h2>
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                try {
                  const url = new URL(query);
                  const kind = page === "一起聽歌" ? "music" : "video";
                  const item: Media = {
                    id: id(),
                    kind,
                    title: mediaTitle.trim() || url.hostname + url.pathname,
                    url: url.href,
                    seconds: 0,
                    saved: false,
                    created: Date.now(),
                  };
                  update((w) => {
                    w.media.unshift(item);
                    return w;
                  });
                  setSelected(item.id);
                  setQuery("");
                  setMediaTitle("");
                } catch {
                  setError("請輸入完整連結");
                }
              }}
            >
              <input
                placeholder="貼上 YouTube 或媒體連結"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <input aria-label="媒體名稱" placeholder="名稱（可選）" value={mediaTitle} onChange={(event) => setMediaTitle(event.target.value)} />
              <button className="pill">加入清單</button>
            </form>
            {page === "一起聽歌" && (
              <form className="row" onSubmit={(event) => {
                event.preventDefault();
                void run(async () => setSongResults(await songSearch(songQuery.trim())));
              }}>
                <input aria-label="搜尋歌曲" placeholder="歌名、歌手或關鍵字" value={songQuery} onChange={(event) => setSongQuery(event.target.value)} required />
                <button className="pill" disabled={busy}>搜尋歌曲</button>
              </form>
            )}
            {songResults.length > 0 && page === "一起聽歌" && (
              <section className="songResults">
                <small>Apple Music 公開目錄 · 打開原站播放</small>
                {songResults.map((song) => <div className="row" key={song.url}>
                  <a href={song.url} target="_blank" rel="noreferrer">{song.title} ↗</a>
                  <button onClick={() => {
                    const media: Media = { id: id(), kind: "music", title: song.title, url: song.url, seconds: 0, saved: false, created: Date.now() };
                    void update((w) => { w.media.unshift(media); return w; });
                    setSelected(media.id);
                  }}>加入共同歌單</button>
                </div>)}
              </section>
            )}
            {active && (
              <>
                <h2>{active.title}</h2>
                {mode && (
                  <PhonePlayer
                    key={active.id}
                    media={active}
                    mode={mode}
                    save={(position) =>
                      update((w) => {
                        const item = w.media.find((m) => m.id === active.id);
                        if (item) {
                          item.seconds = position.seconds;
                          item.track = position.track;
                        }
                        return w;
                      })
                    }
                    playback={(position, playing) => {
                      const state = playbackRef.current;
                      if (state.id !== active.id) {
                        state.id = active.id;
                        state.startedAt = 0;
                        state.lastRemarkAt = 0;
                      }
                      state.seconds = position.seconds;
                      if (playing && !state.playing) state.startedAt = Date.now();
                      if (!playing) state.startedAt = 0;
                      state.playing = playing;
                    }}
                  />
                )}
                <section className="mediaTogether">
                  <div className="row">
                    <strong>翔陽發言</strong>
                    <select aria-label="翔陽發言頻率" value={world.companionFrequency || 0} onChange={(event) => void update((w) => { w.companionFrequency = Number(event.target.value) as World["companionFrequency"]; return w; })}>
                      <option value="0">只在我邀請時</option>
                      <option value="90">偶爾 · 最少隔 90 秒</option>
                      <option value="300">安靜 · 最少隔 5 分鐘</option>
                    </select>
                  </div>
                  <p className="hint">YouTube 官方播放器只提供標題及進度，翔陽無法直接聽到音訊或讀取對白。若想佢談具體片段，可提供你看到或聽到的內容。</p>
                  <textarea aria-label="片段描述" placeholder="而家片段或一句對白（可選）" value={mediaScene} onChange={(event) => setMediaScene(event.target.value)} />
                  <div className="row">
                    <input aria-label="媒體留言" placeholder="同翔陽講兩句…" value={mediaTalk} onChange={(event) => setMediaTalk(event.target.value)} />
                    <button className="pill" disabled={mediaBusyRef.current || !mediaTalk.trim()} onClick={() => {
                      const text = mediaTalk.trim();
                      setMediaTalk("");
                      void update((w) => {
                        const target = w.media.find((m) => m.id === active.id)!;
                        target.notes ||= [];
                        target.notes.push({ id: id(), actor: "user", text, seconds: Math.floor(playbackRef.current.seconds || active.seconds), created: Date.now(), evidence: mediaScene.trim() ? "user-description" : "title" });
                        w.memories.unshift({ id: id(), content: "與翔陽一起" + (active.kind === "music" ? "聽" : "看") + "《" + active.title + "》時，朋友說：「" + text.slice(0, 160) + "」", kind: "共同娛樂", scope: "private", source: "media:" + active.id, created: Date.now() });
                        return w;
                      }).then(() => {
                        if (ref.current?.apiKey) void mediaResponse(active.id, mediaScene);
                        else setMediaStatus("留言已保存。連接聊天模型後翔陽先可以回應。");
                      });
                    }}>同翔陽交流</button>
                  </div>
                  <button disabled={!world.apiKey || mediaBusyRef.current} onClick={() => void mediaResponse(active.id, mediaScene)}>即刻試翔陽會否發言</button>
                  {mediaStatus && <p role="status">{mediaStatus}</p>}
                  {(active.notes || []).map((note) => <article key={note.id} className="mediaNote">
                    <strong>{note.actor === "hinata" ? "日向翔陽" : "我"} · {Math.floor(note.seconds / 60)}:{String(note.seconds % 60).padStart(2, "0")}</strong>
                    <p>{note.text}</p>
                    {world.translation && note.zh && <p className="translation">{note.zh}</p>}
                    {note.actor === "hinata" && world.fishKey && world.fishVoiceId && <button onClick={() => void run(async () => {
                      useVoiceRequest();
                      setSampleVoice(await fishSpeech(ref.current!.fishKey!, voiceId(ref.current!.fishVoiceId!), note.text));
                    })}>生成日向語音</button>}
                  </article>)}
                  {sampleVoice && <audio controls src={sampleVoice} />}
                </section>
              </>
            )}
            {visible.map((m) => (
              <article key={m.id} className="row">
                <button onClick={() => setSelected(m.id)}>{m.title}</button>
                <button
                  onClick={() =>
                    update((w) => {
                      const x = w.media.find((x) => x.id === m.id)!;
                      x.saved = !x.saved;
                      return w;
                    })
                  }
                >
                  {m.saved ? "★" : "☆"}
                </button>
              </article>
            ))}
          </>
        )}
        {page === "回憶" && (
          <>
            <p className="eyebrow">共同回憶</p>
            <h2>我哋留低嘅片段</h2>
            <section className="memoryGroup">
              <h3><Headphones /> 共同歌單</h3>
              {world.media.filter((m) => m.kind === "music").slice(0, 4).map((m) => (
                <button key={m.id} onClick={() => { setSelected(m.id); setPage("一起聽歌"); }}>{m.title}<small>{m.seconds > 0 ? "聽到 " + Math.floor(m.seconds / 60) + " 分鐘" : "已加入清單"}</small></button>
              ))}
              {!world.media.some((m) => m.kind === "music") && <small>未有共同選曲。</small>}
            </section>
            <section className="memoryGroup">
              <h3><Images /> 觀看清單</h3>
              {world.media.filter((m) => m.kind === "video").slice(0, 4).map((m) => (
                <button key={m.id} onClick={() => { setSelected(m.id); setPage("一起睇戲"); }}>{m.title}<small>{m.seconds > 0 ? "睇到 " + Math.floor(m.seconds / 60) + " 分鐘" : "已加入清單"}</small></button>
              ))}
              {!world.media.some((m) => m.kind === "video") && <small>未有觀看項目。</small>}
            </section>
            <h3>共同記憶</h3>
            {world.memories.map((m) => (
              <article key={m.id}>
                <small>
                  {m.kind} · {date(m.created)} · {m.source}
                </small>
                <p>{m.content}</p>
                <button
                  onClick={() => {
                    const text = prompt("修改記憶", m.content);
                    if (text?.trim())
                      update((w) => {
                        w.memories.find((x) => x.id === m.id)!.content =
                          text.trim();
                        return w;
                      });
                  }}
                >
                  修改
                </button>
                <button
                  onClick={() => {
                    if (confirm("刪除呢項記憶？"))
                      update((w) => {
                        w.memories = w.memories.filter((x) => x.id !== m.id);
                        return w;
                      });
                  }}
                >
                  刪除
                </button>
              </article>
            ))}
            {!world.memories.length && <p className="hint">重要嘅對話同經歷會喺呢度保存，你亦可以自己記低。</p>}
            <div className="row">
              <input
                placeholder="新增記憶"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <button
                onClick={() => {
                  if (draft.trim())
                    update((w) => {
                      w.memories.unshift({
                        id: id(),
                        content: draft.trim(),
                        kind: "共同經歷",
                        scope: "private",
                        created: Date.now(),
                        source: "user",
                      });
                      setDraft("");
                      return w;
                    });
                }}
              >
                記低
              </button>
            </div>
          </>
        )}
        {page === "設定" && (
          <>
            <h2>角色與資料</h2>
            <button className="pill" onClick={() => setPage("後台管理")}>開啟世界管理後台</button>
            <div className="row appearanceRow">
              <img className="headerAvatar" src={avatar} alt="日向頭像" />
              <label className="photoPick">更換日向頭像
                <input type="file" accept="image/*" onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void run(async () => { const data = await picture(f); update((w) => { w.avatar = data; return w; }); });
                }} />
              </label>
              <label className="photoPick">更換聊天背景
                <input type="file" accept="image/*" onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void run(async () => { const data = await picture(f); update((w) => { w.background = data; return w; }); });
                }} />
              </label>
              <button onClick={() => update((w) => { w.dark = !w.dark; return w; })}>
                {world.dark ? <Sun /> : <Moon />}{world.dark ? "淺色" : "深色"}
              </button>
            </div>
            <p className="hint">人設、版本、記憶及模型可以在「世界管理後台」編輯。</p>
            <label>
              DeepSeek API Key
              <input
                type="password"
                autoComplete="off"
                placeholder="只存在這部手機"
                value={world.apiKey}
                onChange={(e) =>
                  update((w) => {
                    w.apiKey = e.target.value.trim();
                    return w;
                  })
                }
              />
            </label>
            <p className="hint">
              金鑰儲存於呢個瀏覽器，並會直接傳到
              DeepSeek。匯出檔不包括金鑰。每日最多 20 次模型請求。
            </p>
            <h2>翔陽聲音 · Fish Audio</h2>
            <label>
              Fish API Key
              <input
                type="password"
                autoComplete="off"
                placeholder="只存在這部手機"
                value={world.fishKey || ""}
                onChange={(e) => update((w) => { w.fishKey = e.target.value.trim(); return w; })}
              />
            </label>
            <label>
              Voice ID 或 fish.audio/m/ 聲音連結
              <input
                placeholder="有使用權的聲音 ID"
                value={world.fishVoiceId || ""}
                onChange={(e) => update((w) => { w.fishVoiceId = e.target.value.trim(); return w; })}
                onBlur={() => {
                  if (ref.current?.fishVoiceId)
                    try {
                      const normalized = voiceId(ref.current.fishVoiceId);
                      update((w) => { w.fishVoiceId = normalized; return w; });
                    } catch (e) { setError((e as Error).message); }
                }}
              />
            </label>
            <p className="hint">
              <a href="https://fish.audio/app/developers/get-started/" target="_blank" rel="noreferrer">取得 Fish API Key ↗</a>
              {" · "}使用你有權使用的聲線。金鑰只儲喺呢個瀏覽器，不會放入備份。語音請求由手機直接送到 Fish；每天最多 20 次，TTS 用 s3-pro-free，轉寫用 transcribe-2-pro（可能收費）。
            </p>
            <button
              disabled={busy || !world.fishKey || !world.fishVoiceId}
              onClick={() => void run(async () => {
                const normalized = voiceId(ref.current!.fishVoiceId!);
                useVoiceRequest();
                setSampleVoice(await fishSpeech(ref.current!.fishKey!, normalized, "やあ、今日も一緒に話せてうれしいよ。"));
              })}
            >測試連線及試聽</button>
            {sampleVoice && <audio controls src={sampleVoice} />}
            <label>
              <input
                type="checkbox"
                checked={world.translation}
                onChange={(e) =>
                  update((w) => {
                    w.translation = e.target.checked;
                    return w;
                  })
                }
              />{" "}
              顯示即時翻譯
            </label>
            <div className="row">
              <button className="pill" onClick={download}>
                匯出備份
              </button>
              <label className="photoPick">
                匯入備份
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void run(() => importFile(f));
                  }}
                />
              </label>
            </div>
            <p className="hint">
              可以匯入手機版備份或桌面版「匯出資料」。手機瀏覽器資料可能被系統清理，請定期匯出。
            </p>
            <button
              onClick={() => {
                if (confirm("清除手機所有角色資料？")) {
                  const w = fresh();
                  ref.current = w;
                  setWorld(w);
                  void writeWorld(w);
                }
              }}
            >
              清除手機資料
            </button>
          </>
        )}
        {busy && <p role="status">翔陽回應緊…</p>}
        {error && <p role="alert">{error}</p>}
      </main>
      <nav className="phoneNav">
        {(["聊天", "朋友圈", "陪伴", "回憶"] as const).map((n, i) => {
          const Icon = [MessageCircle, Images, Headphones, BookHeart][i];
          return (
          <button
            key={n}
            className={page === n || (n === "陪伴" && companionPage) ? "active" : ""}
            onClick={() => {
              setPage(n);
              setDraft("");
              setError("");
            }}
          >
            <Icon fill={page === n || (n === "陪伴" && companionPage) ? "currentColor" : "none"} />
            <span>{n === "回憶" ? "共同回憶" : n}</span>
          </button>
          );
        })}
      </nav>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
