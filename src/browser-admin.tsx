import React, { useState } from "react";
import { ArrowLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import type { Memory, World } from "./phone-store";
import "./browser-admin.css";

type Update = (change: (world: World) => World) => Promise<void>;
type Tab = "人格" | "記憶" | "版本" | "服務與用量" | "資料";
const tabs: Tab[] = ["人格", "記憶", "版本", "服務與用量", "資料"];

function fields(text: string): Record<string, string> | null {
  try {
    const value = JSON.parse(text);
    if (
      value &&
      !Array.isArray(value) &&
      typeof value === "object" &&
      Object.values(value).every((part) => typeof part === "string")
    ) return value;
  } catch { /* Natural language profile. */ }
  return null;
}

function sourceIds(world: World, memory: Memory) {
  const index = world.messages.findIndex((message) => message.id === memory.source);
  if (index < 0) return [];
  const ids = [world.messages[index].id];
  for (let i = index + 1; i < world.messages.length; i++) {
    if (world.messages[i].actor === "user") break;
    ids.push(world.messages[i].id);
  }
  return ids;
}

export function BrowserAdmin({
  world, update, exit, openSettings, download, importFile, error,
}: {
  world: World;
  update: Update;
  exit: () => void;
  openSettings: () => void;
  download: () => void;
  importFile: (file: File) => Promise<void>;
  picture: (file: File) => Promise<string>;
  error: string;
}) {
  const [tab, setTab] = useState<Tab>("人格");
  const [profile, setProfile] = useState(world.profileDraft ?? world.profile);
  const [field, setField] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Memory | null>(null);
  const [note, setNote] = useState("");
  const [testing, setTesting] = useState(false);
  const [keyDraft, setKeyDraft] = useState(world.apiKey);
  const parsed = fields(profile);
  const model = world.model || "deepseek-flash";
  const usage = world.usage || [];
  const total = usage.reduce((sum, item) => sum + item.inputTokens + item.outputTokens, 0);

  async function save(change: (w: World) => World, message: string) {
    setNote("");
    try {
      await update(change);
      setNote(message);
    } catch (reason) {
      setNote("儲存失敗：" + String(reason));
    }
  }

  async function testConnection() {
    if (!world.apiKey) return setNote("請先儲存 DeepSeek API Key。");
    if (!confirm("會向 DeepSeek 傳送固定測試字句，可能產生費用。繼續？")) return;
    setTesting(true);
    setNote("連線測試中…");
    try {
      const response = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + world.apiKey,
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: "Reply with OK only." }],
          max_tokens: 16,
        }),
      });
      if (!response.ok) throw Error("HTTP " + response.status);
      const data = await response.json();
      if (!data.choices?.[0]?.message?.content) throw Error("沒有收到有效回覆");
      setNote("連線成功 · " + String(data.choices[0].message.content).slice(0, 60));
      if (data.usage)
        await update((w) => {
          w.usage ||= [];
          w.usage.unshift({
            id: crypto.randomUUID(), model,
            inputTokens: Number(data.usage.prompt_tokens || 0),
            outputTokens: Number(data.usage.completion_tokens || 0),
            created: Date.now(),
          });
          return w;
        });
    } catch (reason) {
      setNote("連線失敗：" + String(reason));
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className={"browserAdmin" + (world.dark ? " dark" : "")}>
      <header className="adminHeader">
        <button onClick={exit}><ArrowLeft /> 返回</button>
        <strong>世界管理</strong>
        <button onClick={openSettings}>外觀與聲音</button>
      </header>
      <nav className="adminTabs" aria-label="後台分頁">
        {tabs.map((name) => (
          <button key={name} className={tab === name ? "active" : ""} onClick={() => { setTab(name); setNote(""); }}>
            {name}
          </button>
        ))}
      </nav>
      <main className="adminContent">
        {tab === "人格" && (
          <>
            <div className="adminIdentity">
              <img src={world.avatar || "./hinata.jpg"} alt="日向翔陽" />
              <div><h2>日向翔陽 · v{world.profileVersion || 1}</h2><p>發佈後，下一輪對話會使用新版人設。</p></div>
            </div>
            {parsed ? (
              <section className="adminPanel">
                <h3>人物設定</h3>
                {Object.entries(parsed).map(([name, value]) => (
                  <label key={name}>{name}
                    <textarea value={value} rows={Math.max(3, Math.min(7, Math.ceil(value.length / 30)))} onChange={(event) => setProfile(JSON.stringify({ ...parsed, [name]: event.target.value }))} />
                  </label>
                ))}
                <div className="adminRow"><input aria-label="自訂欄位名稱" placeholder="自訂欄位名稱" value={field} onChange={(event) => setField(event.target.value)} />
                  <button onClick={() => { if (field.trim() && !(field.trim() in parsed)) { setProfile(JSON.stringify({ ...parsed, [field.trim()]: "" })); setField(""); } }}><Plus /> 新增欄位</button>
                </div>
              </section>
            ) : (
              <section className="adminPanel">
                <label>日向人設
                  <textarea aria-label="日向人設" rows={13} value={profile} onChange={(event) => setProfile(event.target.value)} />
                </label>
                <p>可以用自然語言寫完整設定。日常聊天不會改動此欄。</p>
              </section>
            )}
            <div className="adminActions">
              <button onClick={() => void save((w) => { w.profileDraft = profile; return w; }, "草稿已儲存，正式人設未改變。")}>儲存草稿</button>
              <button className="primary" disabled={!profile.trim()} onClick={() => void save((w) => {
                if (w.profile !== profile) {
                  const oldVersion = w.profileVersion || 1;
                  const versions = w.profileVersions || [];
                  if (!versions.some((v) => v.version === oldVersion)) versions.push({ version: oldVersion, body: w.profile, created: Date.now() });
                  versions.push({ version: oldVersion + 1, body: profile, created: Date.now() });
                  w.profileVersions = versions;
                  w.profileVersion = oldVersion + 1;
                  w.profile = profile;
                }
                delete w.profileDraft;
                return w;
              }, "已發佈。下一輪對話會使用新版人設。")}>發佈設定</button>
            </div>
          </>
        )}
        {tab === "記憶" && (
          <>
            <div className="adminRow">
              <input aria-label="搜尋記憶" placeholder="搜尋記憶" value={query} onChange={(event) => setQuery(event.target.value)} />
              <button onClick={() => setEditing({ id: "", content: "", kind: "共同經歷", scope: "private", source: "user", created: Date.now() })}><Plus /> 新增記憶</button>
            </div>
            {editing && (
              <section className="adminPanel memoryEditor">
                <h3>{editing.id ? "修改記憶" : "新增記憶"}</h3>
                <label>內容<textarea aria-label="記憶內容" value={editing.content} onChange={(event) => setEditing({ ...editing, content: event.target.value })} /></label>
                <div className="adminRow">
                  <label>類型<input value={editing.kind} onChange={(event) => setEditing({ ...editing, kind: event.target.value })} /></label>
                  <label>範圍<select value={editing.scope} onChange={(event) => setEditing({ ...editing, scope: event.target.value as Memory["scope"] })}><option value="private">私人</option><option value="public">公開</option></select></label>
                  <label className="adminCheck"><input type="checkbox" checked={!!editing.locked} onChange={(event) => setEditing({ ...editing, locked: event.target.checked })} /> 鎖定</label>
                </div>
                <div className="adminActions">
                  <button onClick={() => setEditing(null)}>取消</button>
                  <button className="primary" disabled={!editing.content.trim()} onClick={() => void save((w) => {
                    const old = w.memories.find((memory) => memory.id === editing.id);
                    if (old) {
                      w.redactedSources = [...new Set([...(w.redactedSources || []), ...sourceIds(w, old)])];
                      Object.assign(old, editing, { content: editing.content.trim() });
                    } else w.memories.unshift({ ...editing, id: crypto.randomUUID(), content: editing.content.trim() });
                    setEditing(null);
                    return w;
                  }, "記憶已儲存，往後對話會使用更新內容。")}>儲存記憶</button>
                </div>
              </section>
            )}
            {world.memories.filter((memory) => memory.content.toLowerCase().includes(query.toLowerCase())).map((memory) => (
              <article className="adminMemory" key={memory.id}>
                <div><strong>{memory.kind}</strong><small>{memory.scope === "private" ? "私人" : "公開"} · {new Date(memory.created).toLocaleString("zh-HK")}{memory.locked ? " · 已鎖定" : ""}</small></div>
                <p>{memory.content}</p>
                <small>來源：{memory.source === "user" ? "手動新增" : memory.source}</small>
                <div className="adminActions">
                  <button onClick={() => setEditing({ ...memory })}>修改</button>
                  <button className="danger" onClick={() => {
                    if (!confirm("刪除呢項記憶？往後對話不會再引用其原始訊息。")) return;
                    void save((w) => {
                      w.redactedSources = [...new Set([...(w.redactedSources || []), ...sourceIds(w, memory)])];
                      w.memories = w.memories.filter((item) => item.id !== memory.id);
                      setEditing(null);
                      return w;
                    }, "記憶已刪除。");
                  }}><Trash2 /> 刪除</button>
                </div>
              </article>
            ))}
            {!world.memories.length && <p>暫時未有長期記憶。</p>}
          </>
        )}
        {tab === "版本" && (
          <>
            <p>舊人設可以載入草稿，確認後再發佈；不會直接改動正式設定。</p>
            {[...(world.profileVersions || [])].reverse().map((version) => (
              <article className="adminMemory" key={version.version}>
                <strong>v{version.version}</strong> · {new Date(version.created).toLocaleString("zh-HK")}
                <details><summary>預覽</summary><pre>{version.body}</pre></details>
                <button onClick={() => { setProfile(version.body); setTab("人格"); setNote("版本已載入編輯器，發佈後才生效。"); }}>載入編輯 <ChevronRight /></button>
              </article>
            ))}
            {!(world.profileVersions || []).length && <p>發佈一次新版設定後，版本會顯示喺呢度。</p>}
          </>
        )}
        {tab === "服務與用量" && (
          <>
            <section className="adminPanel">
              <h3>聊天模型</h3>
              <label>模型<select aria-label="聊天模型" value={model} onChange={(event) => void save((w) => { w.model = event.target.value as World["model"]; return w; }, "已切換模型。人設與記憶保存在同一個本地世界。") }>
                <option value="deepseek-flash">DeepSeek Flash</option>
                <option value="deepseek-v4-pro">DeepSeek V4 Pro</option>
              </select></label>
              <label>DeepSeek API Key<input aria-label="後台 DeepSeek API Key" type="password" autoComplete="off" value={keyDraft} onChange={(event) => setKeyDraft(event.target.value)} /></label>
              <div className="adminActions">
                <button onClick={() => void save((w) => { w.apiKey = keyDraft.trim(); return w; }, "金鑰已保存在這部裝置。")}>儲存金鑰</button>
                <button disabled={testing || !world.apiKey} onClick={() => void testConnection()}>測試 API 連線</button>
              </div>
              <p>測試需要明確確認，可能收費。金鑰只留在此瀏覽器；在瀏覽器直接呼叫 API，沒有伺服器秘密保管。</p>
            </section>
            <section className="adminPanel">
              <h3>使用紀錄</h3>
              <p>今日模型請求：{world.calls.date === new Date().toISOString().slice(0, 10) ? world.calls.count : 0} / 20 · 已記錄 Token：{total}</p>
              <p>供應商回覆未提供 Token 用量的請求會記為 0。費用請以供應商帳單為準。</p>
              {usage.slice(0, 20).map((item) => <p key={item.id}>{new Date(item.created).toLocaleString("zh-HK")} · {item.model} · {item.inputTokens} 入 / {item.outputTokens} 出</p>)}
            </section>
          </>
        )}
        {tab === "資料" && (
          <section className="adminPanel">
            <h3>本地資料</h3>
            <p>聊天、記憶、人設、媒體清單都保存喺目前瀏覽器。換裝置需要先匯出，再喺新裝置匯入。</p>
            <div className="adminActions">
              <button className="primary" onClick={download}>匯出備份</button>
              <label className="adminImport">匯入備份<input type="file" accept="application/json,.json" onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importFile(file).then(() => setNote("匯入完成。")).catch((reason) => setNote("匯入失敗：" + String(reason)));
              }} /></label>
            </div>
            <p>備份不包含 DeepSeek 或 Fish API Key；請妥善保管聊天和記憶資料。</p>
            <h3>清除紀錄</h3>
            <p>聊天與記憶可以分開清除。清空記憶會重設模型的近期對話上下文；保留在畫面上的舊訊息亦不會再送入新請求。</p>
            <div className="adminActions">
              <button className="danger" onClick={() => {
                if (!confirm("清空全部聊天訊息？長期記憶會保留。建議先匯出備份。")) return;
                void save((w) => { w.messages = []; return w; }, "聊天紀錄已清空。");
              }}>清空聊天</button>
              <button className="danger" onClick={() => {
                if (!confirm("清空全部未鎖定記憶？鎖定記憶會保留。建議先匯出備份。")) return;
                void save((w) => {
                  w.memories = w.memories.filter((memory) => memory.locked);
                  w.contextCutoff = Date.now();
                  return w;
                }, "未鎖定記憶已清空，舊對話不再用於模型上下文。");
              }}>清空未鎖定記憶</button>
              <button className="danger" onClick={() => {
                if (!confirm("連鎖定記憶都清空？此操作無法在 App 內復原。")) return;
                void save((w) => {
                  w.memories = [];
                  w.contextCutoff = Date.now();
                  return w;
                }, "全部記憶已清空，舊對話不再用於模型上下文。");
              }}>清空全部記憶</button>
            </div>
          </section>
        )}
        {note && <p className="adminNotice" role="status">{note}</p>}
        {error && <p className="adminNotice" role="alert">{error}</p>}
      </main>
    </div>
  );
}
