import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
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
}: {
  media: Media;
  mode: ReturnType<typeof resolveMedia>;
  save: (position: Position) => void;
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
      onTick={(position, flush) => {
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
    [page, setPage] = useState("聊天"),
    [draft, setDraft] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [searchResults, setSearchResults] = useState<
      { title: string; url: string; source: string; snippet: string }[]
    >([]),
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState(""),
    [recording, setRecording] = useState(false),
    [clip, setClip] = useState<{ audio: string; blob: Blob }>(),
    [transcript, setTranscript] = useState(""),
    [callOpen, setCallOpen] = useState(false),
    [callStatus, setCallStatus] = useState(""),
    [sampleVoice, setSampleVoice] = useState("");
  const ref = useRef<World>(undefined);
  const end = useRef<HTMLDivElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const recordTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const callRef = useRef(false);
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
    writeWorld(next).catch((e) => setError("儲存失敗，請即時匯出備份。" + e));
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
      if (before.apiKey) result = await answer(before, medium === "call" ? "call" : "chat", text);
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
    ref.current = next;
    await writeWorld(next);
    setWorld(next);
    setError("");
  }
  if (!world) return <p>載入中… {error}</p>;
  const visible = world.media.filter((m) =>
    page === "一起聽歌" ? m.kind === "music" : m.kind === "video",
  );
  const active = visible.find((m) => m.id === selected) || visible[0];
  let mode: ReturnType<typeof resolveMedia> | undefined;
  try {
    if (active) mode = resolveMedia(active.url);
  } catch {}
  return (
    <div className="phone">
      <header>
        <strong>ACROSS WORLDS</strong>
        <small>{page}</small>
      </header>
      <main>
        {page === "聊天" && (
          <>
            {!world.apiKey && <p className="hint">測試模式：未連接 DeepSeek，翔陽暫時只會用固定回覆。可到設定輸入 API Key。</p>}
            <div>
              {world.messages.map((m) => (
                <div
                  key={m.id}
                  className={"msg " + (m.actor === "user" ? "mine" : "")}
                >
                  <small>
                    {m.actor === "user" ? "我" : "日向翔陽"} · {date(m.created)}
                  </small>
                  {link(m.text)}
                  {m.image && <img src={m.image} />}
                  {m.audio && <audio controls src={m.audio} />}
                  {m.actor === "hinata" && !m.audio && world.fishKey && world.fishVoiceId && (
                    <button
                      disabled={busy}
                      onClick={() => void run(() => speak(m))}
                    >
                      生成語音
                    </button>
                  )}
                  {world.translation && m.zh && <small>{m.zh}</small>}
                  {m.link && (
                    <p>
                      <a href={m.link.url} target="_blank" rel="noreferrer">
                        {m.link.title} · {m.link.source} ↗
                      </a>
                    </p>
                  )}
                </div>
              ))}
            </div>
            <div ref={end} />
            <div className="composer">
              <input
                aria-label="訊息"
                placeholder="同翔陽講兩句…"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void send();
                }}
              />
              <button
                className="pill"
                disabled={busy}
                onClick={() => void send()}
              >
                傳送
              </button>
            </div>
            <label className="photoPick">
              分享圖片
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f)
                    void run(async () => {
                      const image = await picture(f);
                      update((w) => {
                        w.messages.push({
                          id: id(),
                          actor: "user",
                          text: "分享咗一張相片",
                          image,
                          created: Date.now(),
                        });
                        return w;
                      });
                    });
                }}
              />
            </label>
            <div className="row">
              <button disabled={busy || recording} onClick={() => void run(() => startRecording())}>
                錄語音訊息
              </button>
              <button
                disabled={busy || recording}
                onClick={() => {
                  callRef.current = true;
                  setCallOpen(true);
                  setCallStatus("按『開始講』，你講完後翔陽會回應。");
                }}
              >
                語音通話
              </button>
            </div>
            {recording && !callOpen && (
              <button className="pill" onClick={stopRecording}>停止錄音</button>
            )}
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
          </>
        )}
        {page === "朋友圈" && (
          <>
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
              <article key={p.id}>
                <b>{p.actor === "user" ? "我" : "日向翔陽"}</b>{" "}
                <small>{date(p.created)}</small>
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
                    ♡ {p.likes.length}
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
                    留言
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
        {(page === "一起聽歌" || page === "一起睇戲") && (
          <>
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
                    title: url.hostname + url.pathname,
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
              <button className="pill">加入清單</button>
            </form>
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
                  />
                )}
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
            <h2>共同記憶</h2>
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
            <label>
              日向人設
              <textarea
                value={world.profile}
                onChange={(e) =>
                  update((w) => {
                    w.profile = e.target.value;
                    return w;
                  })
                }
              />
            </label>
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
      <nav>
        {["聊天", "朋友圈", "一起聽歌", "一起睇戲", "回憶", "設定"].map((n) => (
          <button
            key={n}
            className={page === n ? "active" : ""}
            onClick={() => {
              setPage(n);
              setDraft("");
              setError("");
            }}
          >
            {n}
          </button>
        ))}
      </nav>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
