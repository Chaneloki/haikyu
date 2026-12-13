import test from "node:test";
import assert from "node:assert/strict";
import { Gateway } from "../server/gateway.ts";
import { CharacterEngine } from "../server/engine.ts";
import { openapi } from "../server/contracts.ts";
test("OpenAPI includes usable and planned resources", () => {
  const doc = openapi();
  assert.ok(doc.paths["/messages"].get && doc.paths["/messages"].post);
  assert.ok(
    JSON.stringify(doc.paths["/vision/analyze"]).includes("NOT_IMPLEMENTED"),
  );
});
test("Disabled by default, budget checked before transport", async () => {
  const e = new CharacterEngine(":memory:");
  let calls = 0;
  const g = new Gateway(e, { DEEPSEEK_API_KEY: "secret-fixture" }, async () => {
    calls++;
    throw Error();
  });
  await assert.rejects(g.run("deepseek-flash", "你好"), /PROVIDER_DISABLED/);
  g.env.ALLOW_PAID_AI = "yes";
  e.set("providerOptions", JSON.stringify({ ...g.config(), dailyHKD: 0 }));
  await assert.rejects(g.run("deepseek-flash", "你好"), /BUDGET_LIMIT/);
  assert.equal(calls, 0);
  assert.ok(!JSON.stringify(g.info()).includes("secret-fixture"));
});
test("DeepSeek and Qwen transport fixtures use current identity, edited memory and bilingual results", async () => {
  const e = new CharacterEngine(":memory:");
  e.chat("我鍾意牛奶");
  e.db.exec("update memories set content='我鍾意紅茶',slot=null");
  e.publish({ ...e.profile().profile, 核心性格: "冷靜細心" });
  const log: string[] = [];
  const g = new Gateway(
    e,
    {
      DEEPSEEK_API_KEY: "test",
      QWEN_API_KEY: "fake",
      QWEN_WORKSPACE_ID: "example",
      ALLOW_PAID_AI: "yes",
    },
    async (url, init) => {
      log.push(String(url) + " " + init?.body);
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({ ja: "覚えてるよ。", zh: "我記得。" }),
            },
          },
        ],
        usage: { prompt_tokens: 123, completion_tokens: 10 },
      });
    },
  );
  await g.run("deepseek-flash", "我鍾意咩？");
  await g.run("qwen3.7-plus", "仲記得嗎？");
  assert.match(log[0], /^https:\/\/api.deepseek.com\/chat\/completions /);
  assert.match(log[1], /example.ap-southeast-1.maas.aliyuncs.com/);
  for (const req of log) {
    assert.match(req, /冷靜細心/);
    assert.match(req, /紅茶/);
    assert.doesNotMatch(req, /牛奶/);
  }
  e.db.exec("delete from memories");
  await g.run("deepseek-v4-pro", "仲記得嗎？");
  assert.doesNotMatch(log[2], /牛奶|紅茶/);
  assert.equal(
    e.db
      .prepare("select count(*) n from messages where translation='我記得。'")
      .get()?.n,
    3,
  );
  assert.ok(g.totals().total > 0);
});
test("No partial chat or fake translation after upstream error", async () => {
  const e = new CharacterEngine(":memory:");
  const g = new Gateway(
    e,
    { ALLOW_PAID_AI: "yes", DEEPSEEK_API_KEY: "test" },
    async () => Response.json({ error: "failed" }, { status: 500 }),
  );
  await assert.rejects(g.run("deepseek-flash", "我鍾意茶"), /PROVIDER_FAILURE/);
  assert.equal(e.db.prepare("select count(*) n from messages").get()?.n, 2);
  assert.equal(g.info().calls[0].status, "uncertain");
});
