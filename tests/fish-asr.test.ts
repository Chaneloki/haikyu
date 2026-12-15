import test from "node:test";
import assert from "node:assert/strict";
import { fishTranscribe } from "../src/phone-voice.ts";
import { answer } from "../src/phone-ai.ts";
import type { World } from "../src/phone-store.ts";

test("Fish receives WAV microphone audio with a WAV filename", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (_url, init) => {
      const audio = (init?.body as FormData).get("audio") as File;
      assert.equal(audio.name, "voice.wav");
      assert.equal(audio.type, "audio/wav");
      assert.equal((init?.body as FormData).get("diarize"), "false");
      assert.equal((init?.body as FormData).get("tag_audio_events"), "false");
      return Response.json({ text: "こんにちは" });
    };
    assert.equal(await fishTranscribe("fixture-key", new Blob(["RIFF"], { type: "audio/wav" })), "こんにちは");
  } finally { globalThis.fetch = original; }
});

test("Fish speaker and sound-event metadata do not enter Hinata's conversation", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ text: "<|speaker:0|> [機械的に合成された声]こんにちは、今日は元気ですか？" });
    assert.equal(await fishTranscribe("fixture-key", new Blob(["RIFF"], { type: "audio/wav" })), "こんにちは、今日は元気ですか？");
  } finally { globalThis.fetch = original; }
});

test("a call turn tells the character that speech recognition can be wrong", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (_url, init) => {
      const request = JSON.parse(String(init?.body));
      assert.match(request.messages[0].content, /同音錯字、漏字/);
      assert.match(request.messages[0].content, /意思不確定時/);
      assert.equal(request.messages.at(-1).content, "我想食日燒");
      return Response.json({ choices: [{ message: { content: JSON.stringify({ ja: "焼肉のこと？", zh: "你係講燒肉？" }) } }] });
    };
    const world = {
      apiKey: "fixture-key", model: "deepseek-flash", profile: "自然地說話。",
      calls: { date: "", count: 0 }, memories: [], messages: [],
    } as unknown as World;
    const result = await answer(world, "call", "我想食日燒");
    assert.equal(result.zh, "你係講燒肉？");
  } finally { globalThis.fetch = original; }
});
