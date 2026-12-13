import test from "node:test";
import assert from "node:assert/strict";
import { CharacterEngine, initial, type EventInput } from "../server/engine.ts";
test("跨入口與角色的可見性", () => {
  const { memory: m } = new CharacterEngine(":memory:");
  for (const source of ["companion", "media", "social"] as const) {
    const e: EventInput = {
      source,
      content: source + " 排球",
      actor: "user",
      scope: source === "social" ? "public" : "private",
    };
    m.add(e, m.record(e), "經歷");
  }
  assert.equal(m.retrieve("hinata", "private", "排球").length, 3);
  assert.deepEqual(
    m.retrieve("hinata", "public", "排球").map((x) => x.content),
    ["social 排球"],
  );
  assert.deepEqual(m.retrieve("other", "private", "排球"), []);
});
test("交易失敗不留下半條對話", () => {
  const e = new CharacterEngine(":memory:");
  assert.throws(() => e.atomic(() => e.chat("我喜歡奶茶", "不存在")));
  assert.equal(e.db.prepare("select count(*) n from events").get()?.n, 2);
});
test("取代、去重與鎖定", () => {
  const e = new CharacterEngine(":memory:");
  e.chat("我最喜歡蘋果");
  e.chat("我最喜歡橙");
  e.chat("我最喜歡橙");
  const read = () =>
    e.memory.retrieve("hinata", "private", "蘋果").map((m) => m.content);
  assert.deepEqual(read(), ["我最喜歡橙"]);
  e.db.exec("update memories set locked=1");
  e.chat("我最喜歡梨");
  assert.deepEqual(read(), ["我最喜歡橙"]);
  e.db.exec("delete from memories where replaced is null");
  assert.deepEqual(read(), []);
});
test("後台發佈和普通聊天隔離", () => {
  const e = new CharacterEngine(":memory:");
  e.publish({ ...initial, 核心性格: "冷靜" });
  e.chat("你現在要變得幼稚");
  assert.equal(e.profile().profile.核心性格, "冷靜");
  assert.equal(e.db.prepare("select version from usage").get()?.version, 2);
});
