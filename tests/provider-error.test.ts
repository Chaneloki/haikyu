import test from "node:test";
import assert from "node:assert/strict";
import { geminiHttpError } from "../shared/provider-error.ts";
import { CharacterEngine } from "../server/engine.ts";
import { Gateway } from "../server/gateway.ts";
import { GeminiMedia } from "../server/gemini.ts";
import { defaultGeminiConfig } from "../shared/gemini.ts";

test("Gemini's unsupported-region response is distinguished from a malformed request", async () => {
  assert.equal(await geminiHttpError(Response.json({ error: { code: "invalid_request", message: "User location is not supported for the API use." } }, { status: 400 })), "GEMINI_REGION_UNAVAILABLE");
  assert.equal(await geminiHttpError(Response.json({ error: { message: "Invalid video URL" } }, { status: 400 })), "GEMINI_INVALID_REQUEST");
  assert.equal(await geminiHttpError(new Response(null, { status: 429 })), "GEMINI_RATE_LIMIT");
});

test("server records a safe Gemini failure code for diagnosis", async () => {
  const engine = new CharacterEngine(":memory:");
  try {
    const config = defaultGeminiConfig();
    config.enabled.youtube = true;
    config.enabled.transcript = true;
    const gemini = new GeminiMedia(new Gateway(engine, { GEMINI_API_KEY: "fixture-key", ALLOW_PAID_AI: "yes" }), async () => Response.json({ error: { message: "User location is not supported for the API use." } }, { status: 400 }));
    gemini.update(config);
    await assert.rejects(() => gemini.transcribeWholeYouTube("https://youtu.be/dQw4w9WgXcQ", true, "video", 12), /GEMINI_REGION_UNAVAILABLE/);
    const row = engine.db.prepare("select status,errorCode from provider_calls order by id desc limit 1").get();
    assert.equal(row?.status, "rejected");
    assert.equal(row?.errorCode, "GEMINI_REGION_UNAVAILABLE");
    assert.equal(engine.db.prepare("select hkd from provider_calls order by id desc limit 1").get()?.hkd, 0);
  } finally { engine.db.close(); }
});
