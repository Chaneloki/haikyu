import { chromium } from "playwright";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const dir = mkdtempSync(tmpdir() + "/aw-media-");
const url = "http://127.0.0.1:14328";
execFileSync("say", [
  "-v",
  "Eddy (日文（日本）)",
  "-o",
  dir + "/talk.aiff",
  "こんにちは、今日はいい天気ですね。",
]);
execFileSync("ffmpeg", [
  "-loglevel",
  "error",
  "-i",
  dir + "/talk.aiff",
  "-af",
  "apad=pad_dur=3",
  "-ar",
  "48000",
  "-ac",
  "1",
  dir + "/talk.wav",
]);
const server = spawn(process.execPath, ["server/index.ts"], {
  env: {
    ...process.env,
    PORT: "14328",
    DATA_DIR: dir,
    APP_PASSWORD: "",
    ALLOW_PAID_AI: "no",
    FISH_API_KEY: "",
    DEEPSEEK_API_KEY: "",
    QWEN_API_KEY: "",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
await once(server.stdout, "data");
const browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    "--use-file-for-fake-audio-capture=" + dir + "/talk.wav",
  ],
});
const p = await browser.newPage({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
});
p.on("pageerror", (e) => console.log(e.message));
p.on("console", (m) => {
  if (m.type() === "error") console.log(m.text().slice(0, 120));
});
p.setDefaultTimeout(15500);
const click = (name: string) =>
  p.getByRole("button", { name, exact: true }).first().click();
const wait = (t: string) => p.getByText(t, { exact: true }).first().waitFor();
const idle = async () => {
  await p.waitForFunction(
    async () =>
      !(await (await fetch("/api/state")).json()).conversation.pending,
  );
};
try {
  await p.goto(url);
  await wait("本機測試模式");
  await click("更多");
  await click("主動分享 · 即刻試一次");
  await wait("請先到後台「服務與用量」連接並選用聊天服務。 ×");
  await p.reload();
  await wait("本機測試模式");
  await click("分享");
  await click("相片");
  await p.getByLabel("選擇相片").setInputFiles("public/river.jpg");
  await p.getByPlaceholder("想同翔陽講啲咩？").fill("今日河邊");
  await click("傳送相片");
  await p.locator(".photo img").waitFor();
  await p.reload();
  await p.waitForFunction(
    () => document.querySelector<HTMLImageElement>(".photo img")?.naturalWidth,
  );
  await idle();
  await click("分享");
  await click("聯網搜尋及分享");
  await p.getByLabel("網上搜尋").fill("排球");
  await p.locator(".mediaSheet form button").click();
  await p.locator(".msg:not(.mine) .sourceCard").waitFor();
  await click("分享");
  await click("聯網搜尋及分享");
  await click("自己搜尋");
  await p.getByLabel("網上搜尋").fill("排球");
  await p.locator(".mediaSheet form button").click();
  await click("分享給日向");
  await p.locator(".bubble .external").first().waitFor();
  await idle();
  console.log("PASS JPEG reload and live Wiki search/share");
  await click("語音訊息");
  await click("開始錄音");
  await wait("停止錄音");
  await p.waitForTimeout(3800);
  await click("停止錄音");
  await wait("傳送語音");
  const caption = await p.getByPlaceholder("修正或補充轉寫內容").inputValue();
  console.log("Transcript length", caption.length);
  await p.getByPlaceholder("修正或補充轉寫內容").fill("こんにちは");
  await click("傳送語音");
  await p.locator(".bubble audio").waitFor();
  await idle();
  await p.reload();
  await p.waitForFunction(
    () =>
      Number(
        document.querySelector<HTMLAudioElement>(".bubble audio")?.duration,
      ) > 1,
  );
  await p
    .locator(".thread .msg:last-child .bubble small")
    .filter({ hasText: "語音訊息" })
    .waitFor();
  await p.locator(".thread .msg:last-child .listen button").click();
  await wait("停止");
  await click("停止");
  assert.ok((await p.locator(".bubble audio").boundingBox())!.width >= 160);
  assert.ok((await p.locator("header").boundingBox())!.y >= 0);
  assert.ok(caption.length > 0);
  console.log("PASS voice message and TTS");
  await p.screenshot({ path: "/tmp/aw-media-view.jpg" });
  await click("語音通話");
  await p.getByLabel("辨識語言").selectOption("ja");
  await click("開始通話");
  await wait("翔陽講緊嘢");
  await wait("聆聽中 · 停頓後自動送出");
  await click("暫停");
  await click("掛斷");
  const s = await (await p.request.get(url + "/api/state")).json();
  assert.equal(
    s.messages.filter((m: { medium: string }) => m.medium === "call").length,
    2,
  );
  assert.equal(s.providers.calls.length, 0);
  console.log(
    "PASS hands-free speech → local STT → Mock → Japanese audio → listen → mute → hangup",
  );
} catch (e) {
  await p.screenshot({ path: "/tmp/aw-media-err.jpg" });
  throw e;
} finally {
  await browser.close();
  server.kill();
  await once(server, "exit");
  rmSync(dir, { recursive: true });
}
