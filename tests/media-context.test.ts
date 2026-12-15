import test from "node:test";
import assert from "node:assert/strict";
import { addWatched, contextAt, nextAnalysisClip, parseTimedText } from "../shared/media-context.ts";
import { CharacterEngine } from "../server/engine.ts";
import { Gateway } from "../server/gateway.ts";
import { GeminiMedia } from "../server/gemini.ts";
import { defaultGeminiConfig } from "../shared/gemini.ts";
import express from "express";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { installPlayback } from "../server/playback.ts";

test("SRT, VTT and LRC are parsed with real time marks", () => {
  assert.deepEqual(parseTimedText("1\n00:00:02,000 --> 00:00:04,000\nHello\n\n2\n00:00:05,000 --> 00:00:07,000\nBye").map((cue) => [cue.start, cue.end, cue.text]), [[2,4,"Hello"],[5,7,"Bye"]]);
  assert.equal(parseTimedText("WEBVTT\n\n00:02.000 --> 00:04.000\nこんにちは")[0].text, "こんにちは");
  assert.equal(parseTimedText("[00:02.50]lyric\n[00:05.00]next")[0].end, 5);
});

test("pause and jumps do not grant unwatched dialogue; rewind preserves watched context", () => {
  let intervals = addWatched([], 0, 1, true);
  intervals = addWatched(intervals, 1, 2, true);
  intervals = addWatched(intervals, 2, 60, true);
  intervals = addWatched(intervals, 60, 61, false);
  assert.deepEqual(intervals, [{ start: 0, end: 2 }]);
  intervals = addWatched(intervals, 60, 61, true);
  assert.equal(contextAt([{ start: 30, end: 31, text: "spoiler", source: "imported" }], intervals, 61).available, false);
  assert.equal(contextAt([{ start: 0, end: 1, text: "seen", source: "imported" }], intervals, 1).available, true);
});

test("incremental analysis selects played clips and never crosses a seek gap", () => {
  const intervals = [{ start: 0, end: 12 }, { start: 70, end: 102 }];
  assert.deepEqual(nextAnalysisClip(intervals, -1, 8, 45, 8), { start: 0, end: 8 });
  assert.deepEqual(nextAnalysisClip(intervals, 8, 12, 45, 20), null);
  assert.deepEqual(nextAnalysisClip(intervals, 8, 95, 45, 20), { start: 70, end: 95 });
  assert.deepEqual(nextAnalysisClip(intervals, 95, 102, 45, 20), null);
  assert.deepEqual(nextAnalysisClip(intervals, -1, 60, 45, 3), null);
});

test("Gemini is opt-in, clips YouTube requests, keeps key out of settings, and records usage", async () => {
  const engine = new CharacterEngine(":memory:");
  const calls: { url: string; init: RequestInit }[] = [];
  const gateway = new Gateway(engine, { GEMINI_API_KEY: "fixture-secret", ALLOW_PAID_AI: "yes" });
  const gemini = new GeminiMedia(gateway, async (url, init) => {
    calls.push({ url: String(url), init: init! });
    return Response.json({ status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: '{"cues":[],"summary":"observed"}' }] }], usage: { total_input_tokens: 300, total_output_tokens: 40 } });
  });
  try {
    await assert.rejects(() => gemini.analyzeYouTube("https://youtu.be/dQw4w9WgXcQ", 0, 20, true), /GEMINI_DISABLED/);
    const config = defaultGeminiConfig(); config.enabled.youtube = true; config.enabled.transcript = true;
    gemini.update(config);
    assert.ok(!JSON.stringify(gemini.settings()).includes("fixture-secret"));
    await assert.rejects(() => gemini.analyzeYouTube("https://youtu.be/dQw4w9WgXcQ", 0, 20, false), /GEMINI_DISABLED/);
    await assert.rejects(() => gemini.analyzeYouTube("https://youtu.be/dQw4w9WgXcQ", 0, 200, true), /INVALID_INTERVAL/);
    const result = await gemini.analyzeYouTube("https://youtu.be/dQw4w9WgXcQ", 10, 30, true);
    assert.equal(result.model, "gemini-3.8-flash");
    assert.equal(calls.length, 1);
    const body = JSON.parse(String(calls[0].init.body));
    assert.equal(body.store, false);
    assert.equal(body.input[0].processing.start_offset, "10s");
    assert.equal(body.input[0].processing.end_offset, "30s");
    assert.deepEqual(body.input[0].processing.content_layers, ["transcript"]);
    assert.equal(body.generation_config.thinking_level, "low");
    assert.equal(body.generation_config.max_output_tokens, 2048);
    assert.equal(engine.db.prepare("select count(*) n from provider_calls where status='estimated'").get()?.n, 1);
    const probe = await gemini.test(true);
    assert.equal(probe.text.includes("summary"), true);
    const probeBody = JSON.parse(String(calls[1].init.body));
    assert.equal(probeBody.generation_config.max_output_tokens, 512);
    const whole = await gemini.transcribeWholeYouTube("https://youtu.be/dQw4w9WgXcQ", true, "video", 240);
    assert.equal(whole.model, "gemini-3.8-flash");
    const wholeBody = JSON.parse(String(calls[2].init.body));
    assert.deepEqual(wholeBody.input[0].processing.content_layers, ["transcript"]);
    assert.equal(wholeBody.input[0].processing.start_offset, undefined);
    assert.equal(wholeBody.input[0].processing.end_offset, undefined);
    assert.equal(wholeBody.generation_config.max_output_tokens, 16384);
  } finally { engine.db.close(); }
});

test("media reply reads seen dialogue and excludes later transcript after seeking", async () => {
  const engine = new CharacterEngine(":memory:");
  engine.set("model", "deepseek-flash");
  const folder = mkdtempSync(join(tmpdir(), "aw-context-"));
  const prompts: string[] = [];
  const gateway = new Gateway(engine, { DEEPSEEK_API_KEY: "fixture", ALLOW_PAID_AI: "yes" }, async (_, init) => {
    prompts.push(String(init?.body));
    return Response.json({ choices: [{ message: { content: JSON.stringify({ ja: "そう思うよ。", zh: "我都咁諗。" }) } }], usage: { prompt_tokens: 100, completion_tokens: 20 } });
  });
  const app = express(); app.use(express.json()); installPlayback(app, engine, gateway, folder);
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/media/`;
  const post = async (path: string, body: object) => {
    const r = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (r.status !== 200) throw Error(path + ": " + r.status + " " + await r.text());
    return r.json();
  };
  try {
    const item = await post("add", { kind: "video", title: "fixture", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
    await post("transcript", { id: item.id, text: "1\n00:00:02,000 --> 00:00:04,000\nvisible line\n\n2\n00:00:20,000 --> 00:00:22,000\nfuture spoiler" });
    await post("progress", { id: item.id, session: crypto.randomUUID(), seconds: 21, track: 0, watched: [{ start: 0, end: 5 }] });
    await post("react", { id: item.id, seconds: 21, track: 0, text: "你覺得點？" });
    assert.ok(prompts.some((prompt) => prompt.includes("visible line")));
    assert.ok(prompts.every((prompt) => !prompt.includes("future spoiler")));
    const requestBody = JSON.parse(prompts.at(-1)!);
    assert.ok(requestBody.messages[0].content.includes("唔係上堂"));
    assert.ok(JSON.parse(requestBody.messages[1].content).剛才看過的對白.some((cue: { text: string }) => cue.text === "visible line"));
  } finally { server.close(); await once(server, "close"); engine.db.close(); rmSync(folder, { recursive: true, force: true }); }
});

test("pre-transcription can run on share but Hinata receives it only after playback", async () => {
  const engine = new CharacterEngine(":memory:");
  engine.set("model", "deepseek-flash");
  const prompts: string[] = [];
  const gateway = new Gateway(engine, { DEEPSEEK_API_KEY: "fixture", GEMINI_API_KEY: "fixture", ALLOW_PAID_AI: "yes" }, async (_, init) => {
    prompts.push(String(init?.body));
    return Response.json({ choices: [{ message: { content: JSON.stringify({ ja: "まだ見てない。", zh: "未睇過。" }) } }], usage: { prompt_tokens: 80, completion_tokens: 20 } });
  });
  const gemini = new GeminiMedia(gateway, async () => Response.json({ status: "completed", output_text: JSON.stringify({ cues: [{ start: 2, end: 4, text: "actual line" }], summary: "" }), usage: { total_input_tokens: 200, total_output_tokens: 60 } }));
  const config = defaultGeminiConfig(); config.enabled.youtube = true; config.enabled.transcript = true;
  gemini.update(config);
  const folder = mkdtempSync(join(tmpdir(), "aw-prepare-"));
  const app = express(); app.use(express.json()); installPlayback(app, engine, gateway, folder, undefined, gemini);
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/media/`;
  const post = async (path: string, body: object) => {
    const response = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (response.status !== 200) assert.fail(path + " " + response.status + " " + await response.text());
    return response.json();
  };
  try {
    const item = await post("add", { kind: "video", title: "fixture", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
    await post("prepare-whole", { id: item.id, duration: 8, confirmExternal: true });
    const context = await (await fetch(base + "context/" + item.id)).json();
    assert.equal(context.cues[0].text, "actual line");
    assert.deepEqual(context.watched, []);
    await post("react", { id: item.id, seconds: 4, track: 0, text: "講緊咩？" });
    assert.ok(prompts.every((prompt) => !prompt.includes("actual line")));
    await post("progress", { id: item.id, session: crypto.randomUUID(), seconds: 4, track: 0, watched: [{ start: 0, end: 4 }] });
    await post("react", { id: item.id, seconds: 4, track: 0, text: "依家呢？" });
    assert.ok(prompts.some((prompt) => prompt.includes("actual line")));
  } finally { server.close(); await once(server, "close"); engine.db.close(); rmSync(folder, { recursive: true, force: true }); }
});
