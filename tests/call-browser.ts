import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";

const port = "14594", base = "http://127.0.0.1:" + port;
const server = spawn("./node_modules/.bin/vite", ["preview", "--host", "127.0.0.1", "--port", port, "--bypass-lock"], { stdio: ["ignore", "pipe", "inherit"] });
await once(server.stdout, "data");
const browser = await chromium.launch({ channel: "chrome", args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
try {
  const page = await browser.newPage({ permissions: ["microphone"], viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15_000);
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  let asr = 0, chat = 0;
  await page.route("https://api.fish.audio/v1/asr", (route) => {
    asr++;
    assert.match(route.request().postData() || "", /filename="voice.wav"/);
    return route.fulfill({ contentType: "application/json", body: JSON.stringify({ text: "我想食日燒" }) });
  });
  await page.route("https://api.deepseek.com/chat/completions", (route) => {
    chat++;
    const body = route.request().postDataJSON();
    assert.match(body.messages[0].content, /同音錯字、漏字/);
    return route.fulfill({ contentType: "application/json", body: JSON.stringify({ choices: [{ message: { content: JSON.stringify({ ja: "焼肉のこと？", zh: "你係講燒肉？", search: null, memory: null }) } }] }) });
  });
  await page.route("https://api.fish.audio/v1/tts", (route) => route.fulfill({ contentType: "audio/mpeg", body: Buffer.concat([Buffer.from("ID3"), Buffer.alloc(250)]) }));
  await page.goto(base + "/browser.html");
  await page.getByPlaceholder("輸入訊息…").waitFor();
  await page.evaluate(async () => {
    const post = (path: string, body: object) => fetch("/api/v1/" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    await post("providers/credentials", { provider: "fish", key: "fixture-fish", voiceId: "fixtureVoice123" });
    await post("providers/credentials", { provider: "deepseek", key: "fixture-deepseek" });
    await post("providers/select", { model: "deepseek-flash", confirmExternal: true });
  });
  await page.reload();
  await page.getByTitle("語音通話").click();
  await page.getByRole("button", { name: "開始通話" }).click();
  await page.getByRole("button", { name: "講完，送出" }).waitFor();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "講完，送出" }).click();
  await page.getByText("我 · 我想食日燒").waitFor();
  await page.getByRole("dialog").getByText("你係講燒肉？").waitFor();
  assert.equal(await page.getByRole("textbox", { name: "修正或補充轉寫內容" }).count(), 0);
  assert.equal(asr, 1);
  assert.equal(chat, 1);
  assert.deepEqual(problems, []);
  console.log("PASS call sends WAV to Fish, preserves automatic turn-taking, and gives Hinata ASR uncertainty context");
} finally {
  await browser.close();
  server.kill();
  await once(server, "exit");
}
