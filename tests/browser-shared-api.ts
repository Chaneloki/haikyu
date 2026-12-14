import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
await page.route("https://itunes.apple.com/search?*", (route) => route.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" }, body: JSON.stringify({ results: [{ trackName: "Verified Song", trackViewUrl: "https://music.apple.com/jp/album/verified/123", artistName: "Singer" }] }) }));
await page.route("https://api.fish.audio/v1/asr", (route) => route.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" }, body: JSON.stringify({ text: "こんにちは" }) }));
await page.route("https://api.fish.audio/v1/tts", (route) => route.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "audio/mpeg" }, body: Buffer.concat([Buffer.from("ID3"), Buffer.alloc(140)]) }));
try {
  await page.goto("http://127.0.0.1:7778/browser.html");
  await page.getByPlaceholder("輸入訊息…").waitFor();
  const outcome = await page.evaluate(async () => {
    const post = async (path: string, body: object) => fetch("/api/v1/" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const fish = await post("providers/credentials", { provider: "fish", key: "fixture-key", voiceId: "fixture-voice-id" });
    const image = await post("messages", { content: "我的照片", attachment: { kind: "image", data: btoa("fake-jpeg"), vision: false } });
    const voice = await post("messages", { content: "こんにちは", attachment: { kind: "voice", data: btoa("RIFF" + "0".repeat(1500)) } });
    const transcribe = await post("audio/transcribe", { data: btoa("RIFF" + "0".repeat(1500)), language: "ja" });
    const search = await post("search", { source: "music", query: "Verified", limit: 5 });
    const before = await (await fetch("/api/v1/state")).json();
    const speech = await post("audio/speech", { id: before.messages.find((m: any) => m.actor === "hinata").id, voice: "fish", confirmExternal: true });
    const exportData = await (await fetch("/api/v1/export")).json();
    const clear = await post("history/clear", { target: "messages", confirm: true });
    const restore = await post("import", exportData);
    const after = await (await fetch("/api/v1/state")).json();
    return { statuses: [fish.status, image.status, voice.status, transcribe.status, search.status, speech.status, clear.status, restore.status],
      transcribed: (await transcribe.json()).text, found: (await search.json()).items[0], speechType: speech.headers.get("Content-Type"),
      imageUrl: before.messages.find((m: any) => m.medium === "image")?.assetUrl,
      audioUrl: before.messages.find((m: any) => m.medium === "voice" && m.actor === "user")?.assetUrl,
      backedUpKey: exportData.fishKey, restored: after.messages.length === before.messages.length };
  });
  assert.deepEqual(outcome.statuses, Array(8).fill(200));
  assert.equal(outcome.transcribed, "こんにちは");
  assert.equal(outcome.found.url, "https://music.apple.com/jp/album/verified/123");
  assert.equal(outcome.speechType, "audio/mpeg");
  assert.match(outcome.imageUrl, /^data:image\/jpeg;base64,/);
  assert.match(outcome.audioUrl, /^data:audio\/wav;base64,/);
  assert.equal(outcome.backedUpKey, "");
  assert.equal(outcome.restored, true);
  await page.reload();
  await page.getByText("我的照片").waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS shared browser image, voice, Fish, verified search and backup round trip");
} finally { await browser.close(); }
