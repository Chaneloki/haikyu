import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Conversation } from "../server/conversation.ts";
import { CharacterEngine } from "../server/engine.ts";
import { Gateway } from "../server/gateway.ts";
import { makeTurn } from "../server/rhythm.ts";
const now = Date.parse("2026-12-13T04:00:00Z");
function setup(
  answers: unknown[] = [
    { source: "wiki", query: "玻璃浮球" },
    {
      pick: 1,
      ja: "この色、海に浮かべたら見つかるかな？",
      zh: "呢隻色，浮喺海上會搵到嗎？",
    },
    { source: "wiki", query: "玻璃浮球" },
  ],
) {
  const e = new CharacterEngine(":memory:");
  e.set("model", "deepseek-flash");
  e.set("discoveryConsent", "deepseek-flash");
  const calls: string[] = [];
  const g = new Gateway(
    e,
    { ALLOW_PAID_AI: "yes", DEEPSEEK_API_KEY: "fixture" },
    async (_, init) => {
      calls.push(String(init?.body));
      return Response.json({
        choices: [{ message: { content: JSON.stringify(answers.shift()) } }],
        usage: { prompt_tokens: 120, completion_tokens: 50 },
      });
    },
  );
  const queries: string[] = [];
  const c = new Conversation(g, now, {
    async search({ query }) {
      queries.push(query);
      return [
        ...(queries.length === 1
          ? [
              {
                title: "另一條目",
                snippet: "不相關",
                url: "https://zh.wikipedia.org/?curid=456",
              },
            ]
          : []),
        {
          title: query,
          url: "https://zh.wikipedia.org/?curid=123",
          snippet: "玻璃製成的浮球。",
        },
      ];
    },
  });
  const articles = () =>
    e.db
      .prepare(
        "select * from messages join events using(id) where article is not null",
      )
      .all();
  return { c, e, queries, articles, calls };
}
test("無新訊息時段主動發現、角色署名、重啟去重、舊來源不重發及用量紀錄", async () => {
  const { c, e, queries, articles } = setup();
  e.message("user", "私人內容");
  e.db.prepare("update events set created=?").run(now - 900000);
  await c.surprise(now);
  assert.deepEqual(queries, ["玻璃浮球"]);
  assert.equal(articles()[0]?.actor, "hinata");
  assert.match(String(articles()[0]?.japanese), /この色/);
  const restarted = new Conversation(c.gateway, now, c.provider);
  await restarted.surprise(now + 10000);
  assert.equal(queries.length, 1);
  await restarted.surprise(now + 86400000);
  assert.equal(queries.length, 2);
  assert.equal(articles().length, 1);
  assert.equal(
    e.db.prepare("select count(*) n from provider_calls").get()?.n,
    3,
  );
  assert.ok(
    makeTurn(e, ["咩顏色？"], undefined, now).history.some((m) =>
      m.content.includes("玻璃浮球"),
    ),
  );
});
test("深夜、關閉、正在輸入、要求安靜時不主動搜尋", async () => {
  const { c, e, queries } = setup();
  e.message("user", "一陣見");
  e.db.prepare("update events set created=?").run(now - 900000);
  await c.surprise(now + 11 * 3600000);
  e.set("discoveryConsent", "");
  await c.surprise(now);
  e.set("discoveryConsent", "deepseek-flash");
  c.typing(now);
  await c.surprise(now + 100);
  e.db.prepare("update events set content='晚安'").run();
  await c.surprise(now + 4000);
  assert.deepEqual(queries, []);
});
test("聊天只送模型提出的公開詞，搜尋途中打字會取消發送", async () => {
  const { c, queries, articles } = setup([
    {
      messages: [{ ja: "そうか", zh: "原來如此" }],
      search: { query: "水族館", source: "wiki" },
    },
  ]);
  c.enqueue("排球，私人內容", null, randomUUID(), now);
  await c.tick(now + 2000);
  await c.tick(now + 8000);
  const delivery = c.tick(now + 30000);
  c.typing(now + 30001);
  await delivery;
  assert.deepEqual(queries, ["水族館"]);
  assert.equal(articles().length, 0);
});
test("明確搜尋不被連發吞掉，拒絕不可信網址及虛構來源", async () => {
  const { c, queries, articles } = setup([
    { ja: "はい", zh: "好" },
    { ja: "どうも", zh: "唔使客氣" },
  ]);
  c.enqueue("幫我搵吓排球", null, randomUUID(), now, {
    kind: "lookup",
    query: "排球",
  });
  c.enqueue("多謝", null, randomUUID(), now + 5);
  await c.tick(now + 2500);
  assert.deepEqual(queries, ["排球"]);
  assert.equal(articles().length, 1);
  await c.tick(now + 4500);
  c.provider = {
    async search() {
      return [{ title: "x", snippet: "", url: "https://example.com/" }];
    },
  };
  c.enqueue("幫我搵吓單車", null, randomUUID(), now + 5000, {
    kind: "lookup",
    query: "單車",
  });
  await c.tick(now + 7500);
  assert.equal(articles().length, 1);
  assert.equal(c.status().error, null);
});
test("即時測試免等候、不代用戶發言、不佔每日配額或改開關、阻止重入", async () => {
  const { c, e, articles, queries } = setup();
  e.set("discoveryConsent", "");
  e.set("discoveryDay", "2026-12-13");
  const before = c.discoverNow();
  await assert.rejects(c.discoverNow(), /BUSY/);
  await before;
  assert.equal(articles().length, 1);
  assert.equal(articles()[0].actor, "hinata");
  assert.equal(
    e.db.prepare("select count(*) n from events where actor='user'").get()?.n,
    0,
  );
  assert.equal(e.get("discoveryDay"), "2026-12-13");
  assert.equal(e.get("discoveryConsent"), "");
  assert.equal(
    e.db.prepare("select lastLater from dialogue").get()?.lastLater,
    0,
  );
  await assert.rejects(c.discoverNow(), /ALREADY_SHARED/);
  assert.deepEqual(queries, ["玻璃浮球", "玻璃浮球"]);
  assert.equal(articles().length, 1);
});
test("模型決定任意新主題、依摘錄選第二項，來源只能來自搜尋", async () => {
  const { e, c, articles, calls } = setup();
  e.message("user", "私密對話");
  await c.discoverNow();
  assert.equal(
    JSON.parse(String(articles()[0].article)).url,
    "https://zh.wikipedia.org/?curid=123",
  );
  assert.ok(
    calls[0].includes("核心性格") && !calls.join("").includes("私密對話"),
  );
  assert.ok(calls[1].includes("玻璃製成的浮球") && !calls[1].includes("curid"));
  assert.deepEqual(
    c.gateway.info().calls.map((x) => x.purpose),
    ["discovery-share", "discovery-query"],
  );
});
test("拒絕網址、無效索引及選擇沉默都不發送，預算閘門有效", async () => {
  for (const answers of [
    [{ query: null }],
    [{ query: "https://invalid.test", source: "wiki" }],

    [
      { query: "琴", source: "wiki" },
      { pick: 7, ja: "あ", zh: "啊" },
    ],
  ]) {
    const { c, articles, queries } = setup(answers);
    await assert.rejects(c.discoverNow(), /NO_IDEA|INVALID_QUERY|INVALID_PICK/);
    assert.equal(articles().length, 0);
    if (answers.length === 0) assert.ok(queries.every((x) => x === "琴"));
  }
  const { c, e, calls } = setup();
  e.set(
    "providerOptions",
    JSON.stringify({ ...c.gateway.config(), dailyHKD: 0 }),
  );
  await assert.rejects(c.discoverNow(), /BUDGET_LIMIT/);
  assert.equal(calls.length, 0);
});
test("單次試用採用模型自行提出的後備搜尋，總共只用兩次模型請求", async () => {
  const { c, e, calls, articles } = setup([
    {
      source: "music",
      query: "星空",
      backup: { source: "books", query: "夜空" },
    },
    { pick: 0, ja: "この本、気になる。", zh: "呢本書我想睇。" },
  ]);
  const sent: string[] = [];
  c.provider = {
    async search({ source, query }) {
      sent.push(source + " " + query);
      return source === "books"
        ? [
            {
              source,
              title: "夜空",
              snippet: "書籍",
              url: "https://openlibrary.org/works/OL52W",
            },
          ]
        : [];
    },
  };
  await c.discoverNow();
  assert.deepEqual(sent, ["music 星空", "books 夜空"]);
  assert.equal(calls.length, 2);
  assert.equal(articles().length, 1);
  assert.equal(JSON.parse(e.get("lastDiscovery")).code, "SHARED");
  assert.ok(!e.get("lastDiscovery").includes("星空"));
});
test("只記錄狀態，區分查無結果和選擇不分享", async () => {
  const { c, e } = setup([{ source: "books", query: "夜空" }]);
  c.provider = {
    async search() {
      return [];
    },
  };
  await assert.rejects(c.discoverNow(), /NO_RESULTS/);
  assert.equal(JSON.parse(e.get("lastDiscovery")).code, "NO_RESULTS");
});
test("即時試用被拒時預覽兩組來源，背景保持安靜", async () => {
  const plan = {
    source: "wiki",
    query: "星空",
    backup: { source: "wiki", query: "夜空" },
  };
  const { c, e, articles, calls } = setup([
    plan,
    { pick: null },
    plan,
    { pick: null },
  ]);
  c.provider = {
    async search({ query }) {
      return [
        {
          title: query,
          url:
            "https://zh.wikipedia.org/?curid=" + (query === "星空" ? 123 : 321),
          snippet: "摘要",
        },
      ];
    },
  };
  const preview = await c.discoverNow();
  assert.deepEqual(
    preview?.map((row) => row.title),
    ["星空", "夜空"],
  );
  assert.equal(calls.length, 2);
  assert.equal(articles().length, 0);
  e.message("user", "一陣見");
  e.db.prepare("update events set created=?").run(now - 900000);
  assert.equal(await c.surprise(now), undefined);
  assert.equal(articles().length, 0);
  assert.equal(JSON.parse(e.get("lastDiscovery")).code, "DECLINED_SHARE");
});
