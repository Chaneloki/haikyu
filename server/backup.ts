import { DatabaseSync, backup } from "node:sqlite";
import { constants, copyFileSync, mkdirSync } from "node:fs";
process.umask(0o077);
const dir = process.env.DATA_DIR || "data";
const db = new DatabaseSync(dir + "/world.sqlite", { readOnly: true });
mkdirSync(dir + "/backups", { recursive: true });
const file = dir + "/backups/world-" + Date.now() + ".sqlite";
await backup(db, file);
db.close();
const copy = new DatabaseSync(file, { readOnly: true });
if (copy.prepare("pragma integrity_check").get()?.integrity_check !== "ok")
  throw Error("備份檢查失敗");
if (Number(copy.prepare("pragma user_version").get()?.user_version) >= 9) {
  const files = copy
    .prepare("select id from media_items where mode='upload'")
    .all();
  if (files.length) mkdirSync(file + ".media", { recursive: true });
  for (const row of files)
    copyFileSync(
      dir + "/media/" + row.id,
      file + ".media/" + row.id,
      constants.COPYFILE_FICLONE,
    );
}
copy.close();
console.log(file);
