import { useEffect, useRef, useState } from "react";
import type { Item } from "../shared/playback";
type YPlayer = {
  destroy(): void;
  getCurrentTime(): number;
  getPlaylistIndex(): number;
  getPlayerState(): number;
  getDuration?(): number;
  seekTo(seconds: number, allowSeekAhead?: boolean): void;
  cuePlaylist(o: object): void;
  cueVideoById(o: object): void;
};
type YApi = { Player: new (el: HTMLElement, opts: object) => YPlayer };
declare global {
  interface Window {
    YT?: YApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}
let loading: Promise<YApi> | undefined;
function youtube() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  return (loading ??= new Promise<YApi>((ok, no) => {
    const s = document.createElement("script");
    const failed = () => {
      clearTimeout(timer);
      s.remove();
      loading = undefined;
      no(Error("YOUTUBE_UNAVAILABLE"));
    };
    const timer = setTimeout(failed, 15000);
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timer);
      ok(window.YT!);
    };
    s.onerror = failed;
    s.src = "https://www.youtube.com/iframe_api";
    document.head.append(s);
  }));
}
export type Position = { seconds: number; track: number };
export function SharedPlayer({
  item,
  onTick,
  videoRef,
  subtitle,
  seekTo,
  onDuration,
}: {
  item: Item;
  onTick: (p: Position, flush: boolean, playing: boolean) => void;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  subtitle: string;
  seekTo?: number | null;
  onDuration?: (duration: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null),
    [failure, fail] = useState<number | "network" | null>(null),
    [manual, setManual] = useState(String(Math.floor(item.seconds)));
  const didPlay = useRef(false);
  const tick = useRef(onTick);
  const playerRef = useRef<YPlayer | undefined>(undefined);
  tick.current = onTick;
  useEffect(() => {
    if (item.mode !== "youtube") {
      const el = videoRef.current;
      const flush = () => {
        if (el && didPlay.current)
          tick.current({ seconds: el.currentTime, track: 0 }, true, false);
      };
      window.addEventListener("pagehide", flush);
      return () => {
        window.removeEventListener("pagehide", flush);
        flush();
      };
    }
    let closed = false,
      player: YPlayer | undefined,
      interval: ReturnType<typeof setInterval> | undefined,
      started = false,
      knownDuration = 0;
    const sample = (flush = false) => {
      const duration = player?.getDuration?.() || 0;
      if (duration > 0 && Math.abs(duration - knownDuration) > 1) {
        knownDuration = duration;
        onDuration?.(duration);
      }
      if (started && player?.getCurrentTime) {
        tick.current(
          {
            seconds: player.getCurrentTime() || 0,
            track: Math.max(0, player.getPlaylistIndex() || 0),
          },
          flush,
          player.getPlayerState() === 1,
        );
      }
    };
    youtube()
      .then((api) => {
        if (closed || !host.current) return;
        const el = document.createElement("div");
        host.current.append(el);
        player = new api.Player(el, {
          width: "100%",
          height: "100%",
          playerVars: { origin: location.origin, controls: 1, playsinline: 1 },
          events: {
            onReady: ({ target: p }: { target: YPlayer }) => {
              if (closed) return;
              if (item.playlist)
                p.cuePlaylist({
                  listType: "playlist",
                  list: item.playlist,
                  index: item.track,
                  startSeconds: item.seconds,
                });
              else
                p.cueVideoById({
                  videoId: item.video,
                  startSeconds: item.seconds,
                });
            },
            onStateChange: ({ data }: { data: number }) => {
              if (data === 1) started = true;
              if ([0, 1, 2].includes(data)) sample(true);
            },
            onError: ({ data }: { data: number }) => fail(data),
          },
        });
        playerRef.current = player;
        interval = setInterval(() => sample(), 1000);
      })
      .catch(() => {
        if (!closed) fail("network");
      });
    const leave = () => sample(true);
    window.addEventListener("pagehide", leave);
    return () => {
      closed = true;
      leave();
      window.removeEventListener("pagehide", leave);
      clearInterval(interval);
      player?.destroy();
      playerRef.current = undefined;
    };
  }, [item.id]);
  useEffect(() => {
    if (seekTo === null || seekTo === undefined) return;
    if (item.mode === "youtube") playerRef.current?.seekTo(seekTo, true);
    else if (videoRef.current) videoRef.current.currentTime = seekTo;
  }, [seekTo]);
  const manualMode = failure !== null || item.mode === "external";
  return (
    <section className="sharedPlayer">
      {item.mode === "youtube" && <div className="ytScreen" ref={host} />}
      {(item.mode === "direct" || item.mode === "upload") && (
        <video
          controls
          playsInline
          ref={videoRef}
          preload="metadata"
          src={item.url}
          onError={() => fail("network")}
          onLoadedMetadata={(e) => {
            e.currentTarget.currentTime = item.seconds;
            onDuration?.(e.currentTarget.duration);
          }}
          onPlaying={() => {
            didPlay.current = true;
          }}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (!v.paused)
              tick.current({ seconds: v.currentTime, track: 0 }, false, true);
          }}
          onPause={(e) =>
            didPlay.current &&
            tick.current(
              { seconds: e.currentTarget.currentTime, track: 0 },
              true,
              false,
            )
          }
          onSeeked={(e) =>
            didPlay.current &&
            tick.current(
              { seconds: e.currentTarget.currentTime, track: 0 },
              true,
              !e.currentTarget.paused,
            )
          }
        >
          {subtitle && (
            <track
              key={subtitle}
              default
              kind="subtitles"
              src={subtitle}
              label="字幕"
            />
          )}
        </video>
      )}
      {manualMode && (
        <p>
          {failure === 101 || failure === 150
            ? "呢部影片嘅擁有者限制咗外部嵌入。可以喺 YouTube 觀看，返嚟後手動同步進度。"
            : failure === 100
              ? "呢部影片已移除或設為私人。可以開原站查看。"
              : failure === 153
                ? "YouTube 無法確認播放器來源。可以開原站觀看，返嚟後手動同步進度。"
                : failure !== null
                  ? "播放器未能播放呢個項目，可以開原檔或原站繼續。"
            : "呢個來源使用外部播放器。返嚟後可以記低進度。"}
        </p>
      )}
      <div className="mediaActions">
        <a href={item.url} target="_blank" rel="noreferrer">
          開啟{item.mode === "upload" ? "原檔" : "原站"} ↗
        </a>
        {(manualMode || item.mode === "youtube") && (
          <details>
            <summary>手動同步</summary>
            <label>
              播放秒數{" "}
              <input
                type="number"
                min="0"
                max="604800"
                value={manual}
                onChange={(e) => setManual(e.target.value)}
              />
            </label>
            <button
              onClick={() => {
                const seconds = Number(manual);
                if (
                  Number.isFinite(seconds) &&
                  seconds >= 0 &&
                  seconds <= 604800
                )
                  tick.current({ seconds, track: item.track }, true, false);
              }}
            >
              記低進度
            </button>
          </details>
        )}
      </div>
    </section>
  );
}
