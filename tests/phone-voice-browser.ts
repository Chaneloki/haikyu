import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
});
const context = await browser.newContext({ permissions: ["microphone"], acceptDownloads: true });
const page = await context.newPage();
page.setDefaultTimeout(8000);
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
let asr = 0, tts = 0, chat = 0;
await page.route("https://api.fish.audio/v1/asr", (route) => {
  asr++;
  assert.equal(route.request().headers().model, "transcribe-2-pro");
  assert.match(route.request().headers().authorization, /^Bearer fixture-fish$/);
  return route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ text: "今日練習點呀？" }),
  });
});
await page.route("https://api.fish.audio/v1/tts", (route) => {
  tts++;
  assert.equal(route.request().headers().model, "s3-pro-free");
  assert.equal(route.request().postDataJSON().reference_id, "fixtureVoice123");
  return route.fulfill({
    status: 200,
    contentType: "audio/mpeg",
    body: Buffer.concat([Buffer.from("ID3"), Buffer.alloc(253, 1)]),
  });
});
await page.route("https://api.deepseek.com/chat/completions", (route) => {
  chat++;
  return route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      ja: "今日はサーブを練習したよ。", zh: "今日練咗發球。", search: null, memory: null,
    }) } }] }),
  });
});
try {
  await page.goto("http://127.0.0.1:7778/phone.html");
  await page.getByRole("button", { name: "設定" }).click();
  await page.getByRole("textbox", { name: "DeepSeek API Key" }).fill("fixture-deepseek");
  await page.getByRole("textbox", { name: "Fish API Key" }).fill("fixture-fish");
  await page.getByRole("textbox", { name: /Voice ID/ }).fill("https://fish.audio/m/fixtureVoice123");
  await page.getByRole("textbox", { name: /Voice ID/ }).blur();
  await page.getByRole("button", { name: "測試連線及試聽" }).click();
  await page.locator("audio").first().waitFor();
  await page.getByRole("button", { name: "聊天" }).click();
  await page.getByRole("button", { name: "錄語音訊息" }).click();
  await page.getByRole("button", { name: "停止錄音" }).waitFor();
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "停止錄音" }).click();
  await page.getByRole("button", { name: "Fish 轉文字" }).waitFor();
  await page.getByRole("button", { name: "Fish 轉文字" }).click();
  await page.waitForFunction(() =>
    (document.querySelector('input[aria-label="語音文字"]') as HTMLInputElement)?.value === "今日練習點呀？",
  );
  assert.equal(await page.getByLabel("語音文字").inputValue(), "今日練習點呀？");
  await page.getByRole("button", { name: "傳送語音" }).click();
  await page.getByText("今日練咗發球。").waitFor();
  await page.getByRole("button", { name: "生成語音" }).click();
  await page.locator(".chatMessage audio").first().waitFor();
  await page.getByRole("button", { name: "語音通話" }).click();
  await page.getByRole("button", { name: "開始講" }).click();
  await page.getByRole("button", { name: "講完，送出" }).waitFor();
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "講完，送出" }).click();
  await page.getByText("到你講，按『開始講』。").waitFor();
  await page.getByRole("button", { name: "掛斷" }).click();
  await page.reload();
  assert.equal(await page.locator(".chatMessage audio").count(), 4);
  await page.getByRole("button", { name: "設定" }).click();
  const [backup] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "匯出備份" }).click(),
  ]);
  const path = await backup.path();
  assert.ok(path);
  const saved = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(saved.apiKey, "");
  assert.equal(saved.fishKey, "");
  assert.equal(saved.messages.filter((m: { audio?: string }) => m.audio).length, 4);
  assert.equal(asr, 2);
  assert.equal(tts, 3);
  assert.equal(chat, 2);
  assert.deepEqual(errors, []);
  console.log("PASS phone recorded voice, Fish ASR/TTS, turn-based call, persistence");
} finally {
  await browser.close();
}
