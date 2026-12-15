import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";

const port = "14593", base = "http://127.0.0.1:" + port;
const server = spawn("./node_modules/.bin/vite", ["preview", "--host", "127.0.0.1", "--port", port, "--bypass-lock"], { stdio: ["ignore", "pipe", "inherit"] });
await once(server.stdout, "data");
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(25_000);
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.route("https://www.youtube.com/iframe_api", (route) => route.fulfill({ contentType: "application/javascript", body: `
    window.YT={Player:class {
      t=0; constructor(el,o){this.o=o;queueMicrotask(()=>o.events.onReady({target:this}))}
      cueVideoById(){this.o.events.onStateChange({data:2})}
      getCurrentTime(){return this.t} getPlaylistIndex(){return 0} getPlayerState(){return 2} getDuration(){return 24}
      seekTo(n){this.t=n} destroy(){}
    }};window.onYouTubeIframeAPIReady();` }));
  let calls = 0, failGemini = false;
  let releaseGemini!: () => void;
  const geminiGate = new Promise<void>((resolve) => { releaseGemini = resolve; });
  await page.route("https://generativelanguage.googleapis.com/v1beta/interactions", async (route) => {
    calls++;
    const body = route.request().postDataJSON();
    assert.deepEqual(body.input[0].processing.content_layers, ["transcript"]);
    assert.equal(body.input[0].processing.start_offset, undefined);
    assert.equal(body.input[0].processing.end_offset, undefined);
    if (failGemini) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: { message: "User location is not supported for the API use." } }) });
    await geminiGate;
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ status: "completed", output_text: JSON.stringify({ cues: [{ start: 1, end: 2, text: "heard in the full video" }], summary: "" }), usage: { total_input_tokens: 300, total_output_tokens: 40 } }) });
  });
  await page.goto(base + "/browser.html#companion");
  await page.waitForFunction(() => (document.querySelector("#root")?.textContent?.length || 0) > 20);
  await page.evaluate(async () => {
    const settings = await (await fetch("/api/v1/gemini/settings")).json();
    settings.config.enabled.youtube = true;
    settings.config.enabled.transcript = true;
    settings.config.enabled.plot = true;
    await fetch("/api/v1/gemini/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings.config) });
    await fetch("/api/v1/gemini/credentials", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: "fixture-key" }) });
  });
  await page.goto(base + "/browser.html?url=" + encodeURIComponent("https://www.youtube.com/watch?v=dQw4w9WgXcQ") + "&title=Auto%20transcript%20fixture#companion");
  await page.waitForFunction(() => (document.querySelector("#root")?.textContent?.length || 0) > 20);
  await page.getByText("Gemini 正以一次請求生成全片逐字稿", { exact: false }).waitFor();
  assert.equal(calls, 1);
  releaseGemini();
  await page.getByText("請求已完成", { exact: false }).waitFor();
  const item = await page.evaluate(async () => (await (await fetch("/api/v1/media/library")).json()).items[0]);
  const context = await page.evaluate(async (id) => (await (await fetch("/api/v1/media/context/" + id)).json()), item.id);
  assert.equal(calls, 1);
  assert.equal(context.cues[0].text, "heard in the full video");
  assert.deepEqual(context.watched, []);
  await page.getByText("heard in the full video").first().waitFor();
  await page.reload();
  const library = await page.evaluate(async () => (await (await fetch("/api/v1/media/library")).json()).items);
  assert.equal(library.length, 1);
  failGemini = true;
  await page.goto(base + "/browser.html?url=" + encodeURIComponent("https://www.youtube.com/watch?v=6YIsxfqqMiU") + "#companion");
  await page.getByText("Google Gemini Developer API 拒絕目前網絡出口所在地", { exact: false }).waitFor();
  const settings = await page.evaluate(async () => (await (await fetch("/api/v1/gemini/settings")).json()));
  assert.equal(settings.usage[0].errorCode, "GEMINI_REGION_UNAVAILABLE");
  assert.equal(settings.usage[0].status, "rejected");
  assert.equal(settings.usage[0].hkd, 0);
  assert.equal(calls, 2);
  await page.reload();
  await page.getByText("Google Gemini Developer API 拒絕目前網絡出口所在地", { exact: false }).waitFor();
  assert.equal(calls, 2);
  assert.deepEqual(problems, []);
  console.log("PASS mobile browser sends one whole-video transcript request on share, announces completion and keeps unwatched scenes gated");
} finally {
  await browser.close();
  server.kill();
  await once(server, "exit");
}
