import { chromium } from "playwright";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const dir = mkdtempSync(join(tmpdir(), "aw-watch-")),
  port = "14592",
  url = "http://127.0.0.1:" + port;
async function start() {
  const proc = spawn(process.execPath, ["server/index.ts"], {
    env: {
      ...process.env,
      PORT: port,
      DATA_DIR: dir,
      APP_PASSWORD: "",
      ALLOW_PAID_AI: "no",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await once(proc.stdout, "data");
  return proc;
}
let server = await start();
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.setDefaultTimeout(7000);
const messages: string[] = [];
page.on("pageerror", (e) => messages.push(e.message));
const file = join(dir, "test.mp4");
try {
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc=size=240x160:rate=15",
    "-t",
    "6",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    file,
  ]);
  await page.goto(url + "/#companion");
  await page.getByLabel("上傳影片").setInputFiles(file);
  const video = page.locator("video");
  await video.waitFor();
  await page.waitForFunction(
    () => document.querySelector("video")!.readyState >= 1,
  );
  await video.evaluate(async (v: HTMLVideoElement) => {
    v.muted = true;
    await v.play();
    v.currentTime = 2.2;
  });
  await page.waitForFunction(
    () => document.querySelector("video")!.currentTime > 2.5,
  );
  await video.evaluate((v: HTMLVideoElement) => v.pause());
  await page.getByLabel("收藏項目").click();
  await page.getByPlaceholder("同翔陽講兩句…").fill("我鍾意呢個轉場");
  await page.getByRole("button", { name: "同翔陽交流" }).click();
  await page.getByText("我鍾意呢個轉場", { exact: true }).waitFor();
  const lib = async () =>
    (await page.request.get(url + "/api/v1/media/library")).json();
  const initial = await lib();
  assert.ok(initial.items[0].seconds >= 2.2);
  assert.equal(initial.history.length, 1);
  assert.equal(initial.items[0].saved, 1);
  assert.equal(initial.notes.length, 2);
  const bytes = await page.request.get(url + initial.items[0].url, {
    headers: { Range: "bytes=0-31" },
  });
  assert.equal(bytes.status(), 206);
  assert.deepEqual(await bytes.body(), readFileSync(file).subarray(0, 32));
  await page.getByText("分享到朋友圈…").click();
  await page.getByText("發佈到朋友圈", { exact: true }).waitFor();
  assert.equal(
    await page.getByPlaceholder("今日有咩想分享？").inputValue(),
    "test.mp4",
  );
  await page.goto("about:blank");
  server.kill();
  await once(server, "exit");
  server = await start();
  await page.goto(url + "/#companion");
  await page.getByLabel("取消收藏").waitFor();
  await page.waitForFunction(
    () => document.querySelector("video")!.currentTime >= 2.2,
  );
  assert.equal((await lib()).history.length, 1);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "一起聽歌" }).click();
  await page
    .getByLabel("媒體連結")
    .fill("https://music.apple.com/jp/album/test");
  await page.getByLabel("媒體名稱").fill("測試選曲");
  await page.getByRole("button", { name: "加入清單" }).click();
  await page.getByText("手動同步", { exact: true }).click();
  await page.getByLabel("播放秒數").fill("81");
  await page.getByRole("button", { name: "記低進度" }).click();
  await page.getByText("進度 1:21").waitFor();
  const state = await (await page.request.get(url + "/api/v1/state")).json();
  assert.ok(
    state.memories.some((m: { content: string }) =>
      m.content.includes("我鍾意呢個轉場"),
    ),
  );
  assert.equal((await lib()).items.length, 2);
  // The SDK fixture checks the official cue, state and error callbacks without relying on third-party availability.
  await page.route("https://www.youtube.com/iframe_api", (r) =>
    r.fulfill({
      contentType: "application/javascript",
      body: `
 window.YT={Player:class {
 constructor(el,o){this.o=o;this.el=el;queueMicrotask(()=>o.events.onReady({target:this}))}
 cuePlaylist(p){this.el.dataset.list=p.list;this.el.dataset.resume=p.startSeconds;this.o.events.onStateChange({data:1});this.o.events.onError({data:101})}
 getCurrentTime(){return 33} getPlaylistIndex(){return 2} getPlayerState(){return 1} destroy(){}
 }};window.onYouTubeIframeAPIReady();`,
    }),
  );
  await page
    .getByLabel("媒體連結")
    .fill("https://music.youtube.com/playlist?list=PLdemo");
  await page.getByRole("button", { name: "加入清單" }).click();
  await page.locator('[data-list="PLdemo"]').waitFor({ state: "attached" });
  await page.getByText("呢部影片嘅擁有者限制咗外部嵌入", { exact: false }).waitFor();
  await page.waitForFunction(async () => {
    const l = await (await fetch("/api/v1/media/library")).json();
    return l.items.some(
      (i: { track: number; seconds: number }) =>
        i.track === 2 && i.seconds === 33,
    );
  });
  const list = (await lib()).items.find(
    (i: { playlist: string }) => i.playlist === "PLdemo",
  );
  await page.request.post(url + "/api/v1/media/transcript", {
    headers: { Origin: url },
    data: { id: list.id, track: 2, text: "1\n00:00:30,000 --> 00:00:32,000\n見えたよ" },
  });
  await page.request.post(url + "/api/v1/media/progress", {
    headers: { Origin: url },
    data: { id: list.id, session: crypto.randomUUID(), seconds: 33, track: 2, watched: [{ start: 0, end: 33 }] },
  });
  await page.clock.install();
  await page.getByLabel("翔陽發言").selectOption("90");
  await page.clock.fastForward(91_000);
  await page.getByText("翔陽剛剛分享咗想法。").waitFor();
  const denied = await page.request.post(url + "/api/v1/media/react", {
    headers: { Origin: url },
    data: {
      id: list.id,
      seconds: 0,
      text: "",
      subtitle: "protected",
      authorized: true,
    },
  });
  assert.equal(denied.status(), 403);
  assert.deepEqual(messages, []);
  console.log(
    "PASS 手機上傳、原生播放及 Range、收藏、翻譯討論和記憶、朋友圈草稿、重啟續播、桌面外部同步",
  );
} finally {
  await browser.close();
  server.kill();
  await once(server, "exit");
  rmSync(dir, { recursive: true, force: true });
}
