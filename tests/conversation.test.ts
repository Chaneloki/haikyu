import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { CharacterEngine } from "../server/engine.ts";
import { Gateway } from "../server/gateway.ts";
import { Conversation } from "../server/conversation.ts";

const noon = Date.parse("2026-12-13T03:00:00Z");
const one = { ja: "そっか。", zh: "原來係咁。" };
const two = { ja: "おれも！", zh: "我都係！" };
const later = { ja: "あ、そうだ。", zh: "啊，係喎。" };
function setup(delay?: Promise<void>) {
  const engine = new CharacterEngine(":memory:");
  engine.set("model", "deepseek-flash");
  const requests: string[] = [];
  const gateway = new Gateway(
    engine,
    { ALLOW_PAID_AI: "yes", DEEPSEEK_API_KEY: "fixture" },
    async (_, init) => {
      requests.push(String(init?.body));
      if (delay) await delay;
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({ messages: [one, two], later }),
            },
          },
        ],
        usage: { prompt_tokens: 100, completion_tokens: 50 },
      });
    },
  );
  const c = new Conversation(gateway);
  function send(text: string, t = noon) {
    c.enqueue(text, null, randomUUID(), t);
  }
  const lines = () =>
    engine.db
      .prepare("select content from events where actor='hinata' order by rowid")
      .all()
      .slice(2)
      .map((x) => x.content);
  return { engine, c, send, requests, lines };
}
test("連發後停筆才一次推理，雙語分段、稍後補充及重啟去重", async () => {
  const { c, send, requests, lines, engine } = setup();
  send("喂");
  c.typing(noon + 1500);
  await c.tick(noon + 2100);
  assert.equal(requests.length, 0);
  send("我想講", noon + 2300);
  send("今日有好消息", noon + 3500);
  await c.tick(noon + 4300);
  assert.equal(requests.length, 0);
  await c.tick(noon + 5500);
  assert.equal(requests.length, 1);
  assert.deepEqual(
    JSON.parse(JSON.parse(requests[0]).messages[1].content).本次連發,
    ["喂", "我想講", "今日有好消息"],
  );
  assert.deepEqual(lines(), [one.ja]);
  const resumed = new Conversation(c.gateway, noon + 9000);
  await resumed.tick(noon + 9500);
  assert.deepEqual(lines(), [one.ja, two.ja]);
  await resumed.tick(noon + 72000);
  await resumed.tick(noon + 73000);
  assert.deepEqual(lines(), [one.ja, two.ja, later.ja]);
  assert.equal(engine.db.prepare("select count(*) n from usage").get()?.n, 1);
  assert.equal(requests.length, 1);
  assert.equal(resumed.status().pending, false);
});
test("等候模型期間可繼續發送，舊補充取消", async () => {
  let release!: () => void;
  const { c, send, requests, lines } = setup(
    new Promise<void>((r) => (release = r)),
  );
  send("今日點呀");
  const pending = c.tick(noon + 2000);
  assert.equal(c.processing, true);
  send("我瞓先，晚安", noon + 2500);
  release();
  await pending;
  await c.tick(noon + 5000);
  await c.tick(noon + 75000);
  assert.deepEqual(lines(), [one.ja, one.ja]);
  assert.equal(requests.length, 2);
  assert.equal(c.status().pending, false);
});
test("記憶修訂清空舊對話上下文及延後訊息", async () => {
  const { c, send, requests, engine } = setup();
  send("我喜歡豆漿");
  await c.tick(noon + 2000);
  engine.db.exec(
    "update memories set content='我喜歡綠茶',slot=null where kind='偏好'",
  );
  assert.equal(c.status().pending, false);
  send("記得嗎？", noon + 5000);
  await c.tick(noon + 8000);
  assert.doesNotMatch(requests[1], /豆漿/);
  assert.match(requests[1], /綠茶/);
});
test("關閉補充、冪等、低預算不重試", async () => {
  const { c, engine, requests } = setup();
  const key = randomUUID();
  c.enqueue("今日點呀", null, key, noon);
  c.enqueue("今日點呀", null, key, noon);
  assert.throws(() => c.enqueue("另一句", null, key, noon), /REQUEST_CONFLICT/);
  engine.set("followups", "off");
  await c.tick(noon + 2000);
  await c.tick(noon + 7000);
  assert.equal(c.status().pending, false);
  engine.set(
    "providerOptions",
    JSON.stringify({ ...c.gateway.config(), dailyHKD: 0 }),
  );
  c.enqueue("你好", null, randomUUID(), noon + 8000);
  await c.tick(noon + 11000);
  await c.tick(noon + 12000);
  assert.equal(c.status().error, "BUDGET_LIMIT");
  assert.equal(requests.length, 1);
});
test("開始輸入會取消稍後補充，並保留最近對話供下一輪接話", async () => {
  const { c, send, requests, lines } = setup();
  send("行山去唔去？");
  await c.tick(noon + 2100);
  await c.tick(noon + 6000);
  c.typing(noon + 7000);
  await c.tick(noon + 81000);
  assert.deepEqual(lines(), [one.ja, two.ja]);
  send("咁幾時好", noon + 82000);
  await c.tick(noon + 85000);
  const payload = JSON.parse(JSON.parse(requests[1]).messages[1].content);
  assert.deepEqual(
    payload.剛才對話.map((m: { content: string }) => m.content),
    ["行山去唔去？", one.ja, two.ja],
  );
});

import { fishSpeech, wav } from "../server/media.ts";
import { readFileSync } from "node:fs";
import { erase } from "../server/history.ts";
test("只有明確同意時當輪附相，後續不重送，刪除訊息一併移除相片", async () => {
  const { c, requests, engine, send } = setup();
  const data = readFileSync("public/river.jpg", "base64");
  for (const [i, vision] of [false, true].entries()) {
    const t = noon + i * 10000;
    c.enqueue("相片", null, randomUUID(), t, { kind: "image", vision, data });
    await c.tick(t + 2000);
    assert.equal(requests[i]?.includes(data), vision);
  }
  send("再講下", noon + 20000);
  await c.tick(noon + 22000);
  assert.equal(requests[2]?.includes(data), false);
  const id = String(
    engine.db.prepare("select id from attachments where vision=1").get()?.id,
  );
  erase(engine.db, { type: "removeMessage", id, forgetLinked: true });
  assert.equal(
    engine.db.prepare("select id from attachments where id=?").get(id),
    undefined,
  );
});
test("拒絕錯誤音訊，Fish 僅送日文和授權 ID 至測試模型", async () => {
  assert.throws(() => wav("AA=="), /INVALID_AUDIO/);
  await assert.rejects(fishSpeech("あ", {}), /FISH_DISABLED/);
  let calls = 0;
  await assert.rejects(
    fishSpeech(
      "こんにちは",
      { FISH_API_KEY: "fixture", FISH_VOICE_ID: "test" },
      async (url, init) => {
        calls++;
        assert.equal(String(url), "https://api.fish.audio/v1/tts");
        assert.equal(new Headers(init?.headers).get("model"), "s3-pro-free");
        assert.deepEqual(JSON.parse(String(init?.body)), {
          format: "mp3",
          text: "こんにちは",
          reference_id: "test",
        });
        return new Response(null, { status: 429 });
      },
    ),
    /FISH_LIMIT/,
  );
  assert.equal(calls, 1);
});

test("翔陽喺聊天揀搜尋詞，經真實結果先分享歌曲連結", async () => {
  const engine = new CharacterEngine(":memory:");
  engine.set("model", "deepseek-flash");
  engine.set("discoveryConsent", "deepseek-flash");
  const queries: string[] = [];
  let calls = 0;
  const gateway = new Gateway(
    engine,
    { ALLOW_PAID_AI: "yes", DEEPSEEK_API_KEY: "fixture" },
    async (_, init) => {
      calls++;
      const payload = JSON.parse(String(init?.body));
      if (calls === 2) assert.match(payload.messages[1].content, /見知らぬ糸/);
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify(
                calls === 1
                  ? {
                      messages: [one],
                      search: { source: "music", query: "スピッツ" },
                    }
                  : {
                      messages: [
                        {
                          ja: "この曲、気になるんだ。",
                          zh: "呢首歌令我好奇。",
                        },
                      ],
                    },
              ),
            },
          },
        ],
        usage: { prompt_tokens: 100, completion_tokens: 40 },
      });
    },
  );
  const provider = {
    async search(input: { query: string }) {
      queries.push(input.query);
      return [
        {
          source: "music" as const,
          title: "見知らぬ糸",
          url: "https://music.apple.com/jp/album/verified",
          snippet: "スピッツ",
        },
      ];
    },
  };
  const c = new Conversation(gateway, noon, provider);
  c.enqueue("分享一首你鍾意嘅歌畀我", null, randomUUID(), noon);
  await c.tick(noon + 2000);
  assert.deepEqual(queries, ["スピッツ"]);
  assert.equal(calls, 2);
  const shared = engine.db
    .prepare("select article from messages where article is not null")
    .get();
  assert.match(String(shared?.article), /music.apple.com/);
});
