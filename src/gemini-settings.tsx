import { useEffect, useState } from "react";
import { defaultGeminiConfig, type GeminiConfig, type GeminiFeature } from "../shared/gemini";
import { providerMessage } from "../shared/provider-error";

type Settings = {
  config: GeminiConfig;
  credential: string;
  endpoint: string;
  provider: string;
  models: string[];
  implemented: GeminiFeature[];
  features: Record<GeminiFeature, string>;
  usage: { id: string | number; model: string; purpose: string; hkd: number; inputTokens: number; outputTokens: number; status: string; errorCode?: string }[];
};
async function request(path: string, body?: object): Promise<any> {
  const res = await fetch("/api/v1/gemini/" + path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Error(data.error || "FAILED");
  return data;
}
export function GeminiSettings({ browserLocal }: { browserLocal?: boolean }) {
  const [settings, setSettings] = useState<Settings>();
  const [config, setConfig] = useState<GeminiConfig>(defaultGeminiConfig());
  const [key, setKey] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => { const data = await request("settings") as Settings; setSettings(data); setConfig(data.config); };
  useEffect(() => { void load().catch((e) => setNotice(String(e))); }, []);
  const perform = async (fn: () => Promise<void>) => { setBusy(true); setNotice(""); try { await fn(); await load(); } catch (e) { const code = (e as Error).message; setNotice(providerMessage[code] || code); } finally { setBusy(false); } };
  if (!settings) return <p>載入 Gemini 設定中… {notice}</p>;
  return <details className="geminiSettings">
    <summary>Gemini · 媒體感知與用量 · {settings.credential === "empty" ? "未連接" : "已設定"}</summary>
    <p>{settings.provider} · {settings.endpoint}</p>
    <p>{browserLocal ? "金鑰儲存於此裝置的瀏覽器；瀏覽器會直接向 Google 發送請求。備份不包含金鑰。" : "金鑰只儲存在伺服器私人檔案，前端不會收到金鑰。"}</p>
    {settings.credential === "environment" ? <p>Gemini 金鑰由伺服器環境變數管理。</p> : <form onSubmit={(event) => { event.preventDefault(); void perform(async () => {
      if (browserLocal) await request("credentials", { key });
      else { const res = await fetch("/api/v1/providers/credentials", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider: "gemini", key }) }); if (!res.ok) throw Error("金鑰未能儲存"); }
      setKey(""); setNotice("金鑰已儲存；尚未發出測試請求。");
    }); }}>
      <label>Gemini API Key <input type="password" autoComplete="new-password" value={key} onChange={(e) => setKey(e.target.value)} minLength={8} required /></label>
      <button disabled={busy}>儲存金鑰</button>
      {settings.credential === "saved" && <button type="button" disabled={busy} onClick={() => void perform(async () => {
        if (browserLocal) await request("credentials", { remove: true });
        else { const res = await fetch("/api/v1/providers/credentials", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider: "gemini", remove: true }) }); if (!res.ok) throw Error("未能移除金鑰"); }
      })}>移除金鑰</button>}
    </form>}
    <label>媒體模型 <select value={config.model} onChange={(e) => setConfig({ ...config, model: e.target.value as GeminiConfig["model"] })}>{settings.models.map((m) => <option key={m}>{m}</option>)}</select></label>
    <label>備用模型（設定已保存，失敗自動切換尚未接入） <select value={config.fallback} onChange={(e) => setConfig({ ...config, fallback: e.target.value as GeminiConfig["fallback"] })}><option value="none">不使用</option>{settings.models.map((m) => <option key={m}>{m}</option>)}</select></label>
    <label>分析模式 <select value={config.mode} onChange={(e) => setConfig({ ...config, mode: e.target.value as GeminiConfig["mode"] })}><option value="economy">節省</option><option value="smart">智能</option><option value="deep">深度</option></select></label>
    <p>各功能獨立開關。灰色項目尚未接入，儲存後亦不會自行調用。</p>
    {Object.entries(settings.features).map(([feature, label]) => <label key={feature} className="geminiFeature"><input type="checkbox" disabled={!settings.implemented.includes(feature as GeminiFeature)} checked={config.enabled[feature as GeminiFeature]} onChange={(e) => setConfig({ ...config, enabled: { ...config.enabled, [feature]: e.target.checked } })} />{label}{!settings.implemented.includes(feature as GeminiFeature) && <small> · 尚未接入</small>}</label>)}
    <label>每日上限 HK$ <input type="number" min="0" max="100" step="0.01" value={config.dailyHKD} onChange={(e) => setConfig({ ...config, dailyHKD: Number(e.target.value) })} /></label>
    <label>每月上限 HK$ <input type="number" min="0" max="100" step="0.01" value={config.monthlyHKD} onChange={(e) => setConfig({ ...config, monthlyHKD: Number(e.target.value) })} /></label>
    <div className="row"><button disabled={busy} onClick={() => void perform(async () => { await request("settings", config); setNotice("Gemini 設定已儲存。"); })}>儲存 Gemini 設定</button><button disabled={busy || settings.credential === "empty"} onClick={() => { if (confirm("發出一則短測試請求，可能產生費用。繼續？")) void perform(async () => { const result = await request("test", { confirmExternal: true }); setNotice("連線成功：" + (result.text || "OK")); }); }}>測試連線</button></div>
    {notice && <p role="status">{notice}</p>}
    <details><summary>Gemini 用量（估算 HK$）</summary>{settings.usage.map((row) => <p key={row.id}>{row.model} · {row.purpose} · {row.status}{row.errorCode ? " · " + row.errorCode : ""} · HK$ {row.hkd} · Token {row.inputTokens}/{row.outputTokens}</p>)}</details>
    <MediaDiagnostics />
  </details>;
}

function MediaDiagnostics() {
  const [items, setItems] = useState<{ id: string; title: string; seconds: number }[]>([]);
  const [selected, select] = useState("");
  const [data, setData] = useState<any>();
  const [error, setError] = useState("");
  const load = async () => {
    const r = await fetch("/api/v1/media/library");
    if (!r.ok) throw Error("未能讀取媒體清單");
    const list = (await r.json()).items as typeof items;
    setItems(list); select((old) => old || list[0]?.id || "");
  };
  useEffect(() => { void load().catch((e) => setError((e as Error).message)); }, []);
  const inspect = async () => {
    if (!selected) return;
    const r = await fetch("/api/v1/media/context/" + selected);
    if (!r.ok) throw Error("未能讀取媒體診斷");
    setData(await r.json());
  };
  const item = items.find((x) => x.id === selected);
  const diagnostic = data?.diagnostic;
  let context: any = diagnostic?.context;
  if (typeof context === "string") try { context = JSON.parse(context); } catch { /* Show raw. */ }
  return <details><summary>媒體感知診斷</summary>
    <p>只喺後台顯示，查看翔陽實際收到的逐字稿和已觀看片段。</p>
    <select value={selected} onChange={(e) => { select(e.target.value); setData(undefined); }}>{items.map((entry) => <option value={entry.id} key={entry.id}>{entry.title}</option>)}</select>
    <button onClick={() => void inspect().catch((e) => setError((e as Error).message))}>讀取診斷</button>
    {error && <p role="alert">{error}</p>}
    {data && <div className="diagnosticData">
      <p>目前保存進度：{item?.seconds ?? 0} 秒</p>
      <p>已觀看區間：{(data.watched || []).map((r: any) => `${r.start.toFixed(1)}–${r.end.toFixed(1)}s`).join("、") || "無"}</p>
      <p>逐字稿：{data.cues?.length || 0} 句；目前字幕：{data.cues?.find((cue: any) => cue.start <= (item?.seconds || 0) && cue.end >= (item?.seconds || 0))?.text || "無"}</p>
      <p>最近分析：{diagnostic?.lastAnalysis ? new Date(diagnostic.lastAnalysis).toLocaleString("zh-HK") : "無"}；原因：{diagnostic?.reason || "—"}</p>
      <pre>{JSON.stringify(context || { message: "尚未向角色提供媒體上下文" }, null, 2)}</pre>
    </div>}
  </details>;
}
