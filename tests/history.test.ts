import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { CharacterEngine } from "../server/engine.ts";
import { Conversation } from "../server/conversation.ts";
import { Gateway } from "../server/gateway.ts";
import { erase, revision } from "../server/history.ts";
import { makeTurn } from "../server/rhythm.ts";

function fixture() {
  const e = new CharacterEngine(":memory:");
  const db = e.db;
  const c = new Conversation(new Gateway(e, {}));
  const key = randomUUID();
  c.enqueue("我喜歡豆漿", null, key);
  const id = String(db.prepare("select id from inbox").get()?.id);
  const reply = e.message("hinata", "そうなんだ", id);
  db.prepare("update messages set saved=1 where id=?").run(id);
  db.exec("insert into outbox(due,ja,zh)values(1,'はい','好')");
  const clear = (
    target: "messages" | "memories" | "both",
    includeLocked = false,
    token = revision(db),
  ) =>
    e.atomic(() =>
      erase(db, {
        type: "clear",
        confirm: true,
        target,
        includeLocked,
        revision: token,
      }),
    );
  return { db, e, c, id, reply, key, clear };
}
test("單則刪除解除引用、清理來源和待發，保留記憶並拒絕重送", () => {
  const { db, e, c, id, reply, key } = fixture();
  e.atomic(() => erase(db, { type: "removeMessage", id, forgetLinked: false }));
  assert.equal(
    db.prepare("select reply from messages where id=?").get(reply.id)?.reply,
    null,
  );
  assert.equal(db.prepare("select event from memories").get()?.event, null);
  assert.equal(e.memory.retrieve("hinata", "private", "豆漿").length, 1);
  assert.equal(
    db.prepare("select * from events where id=?").get(id),
    undefined,
  );
  assert.equal(c.status().pending, false);
  assert.throws(() => c.enqueue("我喜歡豆漿", null, key), /REQUEST_CONFLICT/);
  assert.deepEqual(db.prepare("pragma foreign_key_check").all(), []);
});
test("單則可同時移除直接關聯記憶", () => {
  const { db, e, id } = fixture();
  e.atomic(() => erase(db, { type: "removeMessage", id, forgetLinked: true }));
  assert.equal(e.memory.retrieve("hinata", "private", "豆漿").length, 0);
  assert.equal(db.prepare("select count(*) n from messages").get()?.n, 3);
});
test("清除記憶時保護鎖定項目、清除舊版本和管理員事件，不重播對話", () => {
  const { db, e, clear } = fixture();
  db.exec("update memories set locked=1");
  const a = {
    source: "admin",
    content: "舊名稱",
    actor: "user",
    scope: "private",
  } as const;
  e.memory.add(a, e.memory.record(a), "名字");
  e.chat("我最愛紅茶");
  e.chat("我最愛綠茶");
  clear("memories");
  assert.equal(db.prepare("select count(*) n from memories").get()?.n, 1);
  assert.equal(
    db.prepare("select count(*) n from events where source='admin'").get()?.n,
    0,
  );
  assert.deepEqual(makeTurn(e, ["上次"]).history, []);
  assert.equal(db.prepare("select count(*) n from messages").get()?.n, 8);
  clear("both", true);
  for (const table of ["messages", "events", "memories", "outbox", "inbox"])
    assert.equal(db.prepare("select count(*) n from " + table).get()?.n, 0);
  assert.equal(db.prepare("select count(*) n from usage").get()?.n, 2);
  assert.equal(e.profile().profile.名字, "日向翔陽");
  e.chat("你好");
  assert.equal(makeTurn(e, ["最近"]).history.length, 2);
});
test("拒絕用過期快照清空新訊息", () => {
  const { db, e, clear } = fixture();
  const token = revision(db);
  e.message("user", "剛傳送");
  assert.throws(() => clear("both", true, token), /HISTORY_CHANGED/);
  assert.equal(db.prepare("select count(*) n from messages").get()?.n, 5);
});
