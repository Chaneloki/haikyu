import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { CharacterEngine } from "../server/engine.ts";
import { Gateway } from "../server/gateway.ts";
import { Social } from "../server/social.ts";
import { openapi } from "../server/contracts.ts";
import { readFileSync } from "node:fs";
function setup() {
  const e = new CharacterEngine(":memory:");
  const wire: string[] = [];
  const g = new Gateway(
    e,
    { ALLOW_PAID_AI: "yes", DEEPSEEK_API_KEY: "fixture" },
    async (_, init) => {
      wire.push(String(init?.body));
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                ja: "今日は歩いて帰った。",
                zh: "今日行路返屋企。",
                like: true,
              }),
            },
          },
        ],
        usage: { prompt_tokens: 120, completion_tokens: 50 },
      });
    },
  );
  return { s: new Social(g), wire, e, g };
}
test("雙人動態無種子，發佈去重、讚好、收藏、留言串隔離及刪除", async () => {
  const { s, e } = setup();
  assert.ok(openapi().paths["/social/posts"].get);
  assert.equal(s.feed().items.length, 0);
  const body = {
    content: "今朝踩單車",
    requestKey: randomUUID(),
    photo: readFileSync("public/river.jpg", "base64"),
  };
  const id = (await s.write("social/posts", body)).items[0].id;
  assert.equal((await s.write("social/posts", body)).items.length, 1);
  await s.write("social/reactions", { postId: id, liked: true });
  await s.write("social/reactions", { postId: id, liked: true });
  assert.equal(s.feed().likes.length, 1);
  await s.write("social/bookmark", { postId: id, saved: true });
  assert.equal(s.item(id).saved, 1);
  assert.equal(s.item(id).photo, 1);
  const parent = (
    await s.write("social/comments", { postId: id, content: "河邊好舒服" })
  ).items[0].id;
  const other = (await s.write("social/posts", { content: "第二篇" })).items[0]
    .id;
  await assert.rejects(
    s.write("social/comments", {
      postId: other,
      parentId: parent,
      content: "錯誤留言串",
    }),
    /INVALID_THREAD/,
  );
  await s.write("social/hinata", { target: parent });
  assert.equal(s.feed().items[0].parent, parent);
  assert.equal(s.feed().items[0].actor, "hinata");
  assert.ok(
    e.memory
      .retrieve("hinata", "private", "踩單車")
      .some((row) => row.content.includes("踩單車")),
  );
  e.db.prepare("update memories set locked=1 where event=?").run(parent);
  await assert.rejects(
    s.write("social/delete", { id, confirm: true }),
    /LOCKED/,
  );
  assert.equal(s.feed().items.length, 4);
  e.db.exec("update memories set locked=0");
  await s.write("social/delete", { id, confirm: true });
  assert.equal(s.feed().items.length, 1);
  assert.equal(s.feed().likes.length, 0);
  assert.equal(
    e.db.prepare("select count(*) n from events where source='social'").get()
      ?.n,
    1,
  );
  assert.equal(
    e.db.prepare("select count(*) n from memories where source='social'").get()
      ?.n,
    1,
  );
});
test("公開提示只讀角色同公開記憶，無私訊、用戶資料或圖片。收費需確認", async () => {
  const { s, e, wire } = setup();
  e.chat("我最鍾意私訊標記");
  e.publish({
    ...e.profile().profile,
    核心性格: "人設更新測試",
    用戶資料與偏好: "私人資料標記",
  });
  e.set("model", "deepseek-flash");
  const id = (
    await s.write("social/posts", {
      content: "公園跑步",
      photo: readFileSync("public/river.jpg", "base64"),
    })
  ).items[0].id;
  await assert.rejects(
    s.write("social/hinata", { target: id }),
    /CONFIRM_REQUIRED/,
  );
  await assert.rejects(
    s.write("social/settings", { enabled: true }),
    /CONFIRM_REQUIRED/,
  );
  assert.equal(wire.length, 0);
  await s.write("social/hinata", { target: id, confirmExternal: true });
  assert.match(wire[0], /人設更新測試/);
  assert.match(wire[0], /公園跑步/);
  assert.doesNotMatch(wire[0], /私訊標記|私人資料標記|image_url|base64/);
  assert.equal(s.feed().likes[0].actor, "hinata");
  assert.equal(s.gateway.info().calls[0].purpose, "social");
});
test("自動回應及發文獨立每日額度，重建工作器不重發，停用即清除排程", async () => {
  const { s, e, g, wire } = setup();
  e.set("model", "deepseek-flash");
  const noon = Date.parse("2026-12-13T04:00:00Z");
  await s.write("social/settings", { enabled: true, confirmExternal: true });
  const postId = (await s.write("social/posts", { content: "今日河邊" }))
    .items[0].id;
  const comment = (
    await s.write("social/comments", { postId, content: "食飯先" })
  ).items[0].id;
  e.db.prepare("update social_jobs set due=?").run(noon);
  const resumed = new Social(g);
  await resumed.tick(noon);
  assert.equal(s.feed().items[0].parent, comment);
  await resumed.tick(noon + 30000);
  await new Social(g).tick(noon + 60000);
  assert.equal(wire.length, 2);
  assert.equal(
    s.feed().items.filter((item) => item.actor === "hinata").length,
    2,
  );
  await s.write("social/comments", { postId, content: "再講" });
  await s.write("social/settings", { enabled: false });
  assert.equal(s.feed().pending.length, 0);
  await s.tick(noon + 86400000);
  assert.equal(wire.length, 2);
});

test("朋友圈短留言回應當前發言，隔離其他動態並阻止自讚和重複回覆", async () => {
  const { s, e, wire } = setup();
  e.set("model", "deepseek-flash");
  const ice = (await s.write("social/hinata", { confirmExternal: true }))
    .items[0].id;
  e.db
    .prepare("update events set content=? where id=?")
    .run("冬アイスの話", ice);
  const cute = (
    await s.write("social/comments", { postId: ice, content: "cute" })
  ).items[0].id;
  await s.write("social/hinata", { target: cute, confirmExternal: true });
  const reply = JSON.parse(JSON.parse(wire.at(-1)!).messages[1].content);
  assert.equal(reply.要回覆的發言.內容, "cute");
  assert.equal(reply.原動態.內容, "冬アイスの話");
  assert.equal(reply.朋友顯示名, undefined);
  assert.equal(s.feed().likes.length, 0);
  await assert.rejects(
    s.write("social/hinata", { target: cute, confirmExternal: true }),
    /ALREADY_REPLIED/,
  );
  assert.equal(wire.length, 2);
  const missing = (await s.write("social/posts", { content: "miss shoyo" }))
    .items[0].id;
  await s.write("social/hinata", { target: missing, confirmExternal: true });
  const request = JSON.parse(JSON.parse(wire.at(-1)!).messages[1].content);
  assert.equal(request.要回覆的發言.內容, "miss shoyo");
  assert.doesNotMatch(JSON.stringify(request), /cute|冬アイス|公開記憶/);
  assert.deepEqual(
    s.feed().likes.map((like) => ({ ...like })),
    [{ post: missing, actor: "hinata" }],
  );
});
