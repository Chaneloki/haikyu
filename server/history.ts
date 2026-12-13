import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { ApiError } from "./gateway.ts";
import type { Action } from "./contracts.ts";

// Refuse stale bulk confirmations if another tab added or changed data.
export function revision(db: DatabaseSync) {
  const hash = createHash("sha256");
  for (const sql of [
    "select id,saved from messages order by rowid",
    "select id,content,locked,scope,importance,kind from memories order by rowid",
  ]) {
    for (const row of db.prepare(sql).iterate())
      hash.update(JSON.stringify(row));
  }
  return hash.digest("hex");
}

// Runs under the caller's write transaction.
export function erase(
  db: DatabaseSync,
  a: Extract<Action, { type: "removeMessage" | "clear" | "delete" }>,
) {
  if (a.type === "clear" && a.revision !== revision(db))
    throw new ApiError(409, "HISTORY_CHANGED");
  if (a.type === "delete") {
    if (
      !db.prepare("delete from memories where id=? and locked=0").run(a.id)
        .changes
    )
      throw new ApiError(409, "MEMORY_CONFLICT");
  }
  if (a.type === "clear" && a.target !== "messages") {
    db.prepare("delete from memories where locked=0 or ?=1").run(
      Number(a.includeLocked),
    );
  }
  if (
    a.type === "removeMessage" ||
    (a.type === "clear" && a.target !== "memories")
  ) {
    const id = a.type === "removeMessage" ? a.id : null;
    if (id && !db.prepare("select id from messages where id=?").get(id))
      throw new ApiError(404, "MESSAGE_NOT_FOUND");
    if (a.type === "removeMessage" && a.forgetLinked)
      db.prepare("delete from memories where event=? and locked=0").run(a.id);
    // Keep the content of explicitly retained memories, never an invisible copy of the deleted message.
    db.prepare(
      "update memories set event=null where event in (select id from messages where ? is null or id=?)",
    ).run(id, id);
    db.prepare("update messages set reply=null where ? is null or reply=?").run(
      id,
      id,
    );
    db.prepare("update usage set event=null where ? is null or event=?").run(
      id,
      id,
    );
    db.prepare(
      "insert or ignore into request_keys select requestKey,'','erased',? from inbox where ? is null or id=?",
    ).run(Date.now(), id, id);
    db.prepare("delete from inbox where ? is null or id=?").run(id, id);
    db.prepare("delete from messages where ? is null or id=?").run(id, id);
    db.prepare(
      "delete from events where source='chat' and (? is null or id=?) and not exists(select 1 from messages where messages.id=events.id)",
    ).run(id, id);
  }
  db.exec(`delete from events where source='admin' and not exists(select 1 from memories where memories.event=events.id);
 delete from outbox;
 update dialogue set boundary=(select coalesce(max(rowid),0) from events)`);
}
