import { chromium } from "playwright";
import { DatabaseSync } from "node:sqlite";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const dir = mkdtempSync(tmpdir() + "/aw-");
const url = "http://127.0.0.1:14317";
async function start() {
  const child = spawn(
    process.execPath,
    [
      "--import",
      "data:text/javascript," +
        encodeURIComponent(`let attempts=0;globalThis.fetch=async (url,opts)=>{
 if(String(url).startsWith("https://openlibrary.org/search.json?") && attempts===2)return Response.json({docs:[{key:"/works/OL456W",title:"夜空",author_name:["fixture"]}]});
 if(String(url).startsWith("https://openlibrary.org/search.json?") && new URL(url).searchParams.get("q")==="星空")return Response.json({docs:[{key:"/works/OL123W",title:"星空",author_name:["fixture"]}]})
 const b=JSON.parse(opts.body)
 if(String(url).startsWith("https://test-workspace.ap-southeast-1.maas.aliyuncs.com/")){
 const selection=b.messages[1].content.includes("OL123W")?null:JSON.parse(b.messages[1].content).結果;
 if(!selection)attempts++;
 const reply=selection&&attempts===2?{pick:null}:selection?{pick:0,ja:"この本、気になる！",zh:"呢本書好似幾有趣！"}:{source:"books",query:"星空"};
 return Response.json({choices:[{message:{content:JSON.stringify(reply)}}],usage:{prompt_tokens:120,completion_tokens:50}})
 }
 if(url!=="https://api.fish.audio/v1/tts"||!b.text.startsWith("あ、もしもし？")||b.reference_id!=="fixturevoice"||opts.headers.model!=="s3-pro-free"||opts.headers.Authorization!=="Bearer sk-test-fixture-not-a-key") throw Error("Unexpected request")
 return new Response(Buffer.concat([Buffer.from("ID3"),Buffer.alloc(100)]))
}`),
      "server/index.ts",
    ],
    {
      env: {
        ...process.env,
        PORT: "14317",
        DATA_DIR: dir,
        APP_PASSWORD: "test-only",
        DEEPSEEK_API_KEY: "",
        QWEN_API_KEY: "",
        FISH_API_KEY: "",
        FISH_VOICE_ID: "",
        ALLOW_FISH_AUDIO: "",
        ALLOW_PAID_AI: "",
      },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  await once(child.stdout, "data");
  return child;
}
const browser = await chromium.launch({ channel: "chrome" });
let server = await start();
async function stop() {
  server.kill();
  await once(server, "exit");
}
try {
  const p = await browser.newPage({ viewport: { width: 1366, height: 810 } });
  p.setDefaultTimeout(4500);
  p.on("pageerror", console.error);
  const click = (name: string) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const wait = (t: string) => p.getByText(t, { exact: true }).first().waitFor();
  const login = async () => {
    await p.getByPlaceholder("私人密碼").fill("test-only");
    await click("登入");
    await wait("本機測試模式");
  };
  const send = async (t: string, expected: string) => {
    const n = await p.locator(".bubble").count();
    await p.getByPlaceholder("輸入訊息…").fill(t);
    await click("傳送");
    const reply = await p
      .locator(".bubble")
      .nth(n + 1)
      .innerText();
    assert.ok(reply.includes(expected), reply);
  };
  assert.equal((await fetch(url + "/api/state")).status, 401);
  await p.goto(url);
  await login();
  const input = p.getByPlaceholder("輸入訊息…");
  for (const value of ["喂", "聽我講", "我今日跑咗三步"]) {
    await input.fill(value);
    await click("傳送");
    await wait(value);
  }
  await p.reload();
  await wait("三步！？");
  await wait("……等等，點解第四步就停咗？");
  const burst = await (await p.request.get(url + "/api/v1/state")).json();
  assert.equal(burst.count, 1);
  assert.deepEqual(
    burst.messages.slice(-5).map((m: { actor: string }) => m.actor),
    ["user", "user", "user", "hinata", "hinata"],
  );
  await send("因為到咗喇", "啱啱好");
  await click("更多");
  await click("稍後補充 · 開");
  await wait("稍後補充 · 關");
  await click("更多");
  console.log("PASS 三則連發、重整、分段到達、接續玩笑、關閉補充");
  await click("查看個人資料");
  await wait("22 歲 · 生日 6 月 21 日");
  await click("關閉個人資料");
  await p.getByText("管理後台").first().click();
  await p.getByLabel("核心性格").fill("沉穩而敏銳");
  await click("儲存草稿");
  await wait("草稿已儲存 ×");
  await p.reload();
  await wait("已載入草稿");
  await click("發佈設定");
  await wait("已發佈，新對話即時生效 ×");
  await p.goto(url);
  await wait("本機測試模式");
  await send("介紹自己", "沉穩而敏銳");
  await send("今日放工後去咗西貢踩單車", "逆風");
  await send("我喜歡抹茶", "抹茶");
  await click("收起繁中翻譯");
  await p.getByTitle("顯示繁中翻譯").waitFor();
  await p.reload();
  await p.getByTitle("顯示繁中翻譯").waitFor();
  assert.equal(await p.locator(".translation").count(), 0);
  assert.match(await p.locator(".bubble [lang=ja]").last().innerText(), /覚え/);
  await click("顯示繁中翻譯");
  await p.locator(".translation").last().waitFor();
  await p.reload();
  await wait("我喜歡抹茶");
  await stop();
  server = await start();
  await p.reload();
  await login();
  await wait("我喜歡抹茶");
  await p.goto(url + "/admin#服務與用量");
  await p.getByLabel("測試模型").selectOption("mock-brief");
  await wait("已儲存 ×");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(url);
  await wait("本機測試模式");
  await send("介紹自己", "沉穩而敏銳");
  await send("你還記得我喜歡什麼嗎？", "抹茶");
  await send("其他事情", "嗯，我在聽");
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await p.goto(url + "/admin#記憶");
  await wait("我喜歡抹茶");
  assert.match(await p.locator("summary").first().innerText(), /聊天/);
  await click("編輯");
  await p.getByLabel("內容").fill("我喜歡烏龍茶");
  await click("儲存記憶");
  await wait("我喜歡烏龍茶");
  await p.goto(url);
  await wait("本機測試模式");
  await send("記得我喜歡什麼嗎？", "烏龍茶");
  await p.goto(url + "/admin#記憶");
  p.once("dialog", (d) => d.accept());
  await click("刪除");
  await wait("已刪除 ×");
  await p.goto(url);
  await wait("本機測試模式");
  await send("我喜歡什麼？", "想不起來");
  await send("上次同你傾過啲咩？", "西貢踩單車");
  await click("共同回憶");
  await wait("我們記得的事");
  await click("聊天");
  const first = p.locator(".msg").first();
  await first.hover();
  await first.getByTitle("收藏").click();
  await first.getByTitle("取消收藏").waitFor({ state: "attached" });
  await click("共同回憶");
  await wait("嘿，收得到嗎？我是日向翔陽！");
  await click("聊天");
  await p.locator(".mine").last().hover();
  await p.getByTitle("加入記憶").last().click();
  assert.equal(await p.getByLabel("內容").inputValue(), "上次同你傾過啲咩？");
  await p.getByLabel("內容").fill("我哋講過踩單車");
  await click("儲存記憶");
  await wait("我哋講過踩單車");
  await p.goto(url + "/admin#外觀");
  await p.getByLabel("avatar").setInputFiles("public/hinata.jpg");
  await wait("已儲存 ×");
  const endpoint = url + "/api/v1/";
  const post = async (path: string, data: object, key = crypto.randomUUID()) =>
    p.request.post(endpoint + path, {
      data,
      headers: { Origin: url, "Idempotency-Key": key },
    });
  const key = crypto.randomUUID();
  assert.equal(
    (await post("messages", { content: "你好" }, key)).status(),
    200,
  );
  assert.equal(
    (await post("messages", { content: "你好" }, key)).status(),
    200,
  );
  assert.equal(
    (await post("messages", { content: "再見" }, key)).status(),
    409,
  );
  assert.equal(
    (await post("providers/select", { model: "deepseek-flash" })).status(),
    403,
  );
  assert.equal(
    (await post("providers/test", { model: "mock-local" })).status(),
    200,
  );
  assert.equal((await post("messages", { content: "" })).status(), 400);
  assert.equal((await post("search", { query: "" })).status(), 400);
  const messages = await (
    await p.request.get(endpoint + "messages?limit=3")
  ).json();
  assert.equal(messages.items.length, 3);
  assert.notEqual(messages.items[2].content, "你好");
  assert.equal((await p.request.get(endpoint + "openapi.json")).status(), 200);
  console.log(
    "PASS 日文、即時繁中翻譯、廣東話跨重啟回想、v1 請求去重與外部服務閘門",
  );
  await p.goto(url + "/admin#服務與用量");
  const testDeep = p
    .locator(".provider")
    .filter({ hasText: "deepseek-flash" })
    .getByRole("button");
  await testDeep.waitFor();
  assert.ok(await testDeep.isDisabled());
  const sample = "sk-test-fixture-not-a-key";
  await p.getByLabel("DeepSeek API Key").fill(sample);
  await click("儲存金鑰");
  await wait("DeepSeek · 金鑰已儲存");
  assert.ok(await testDeep.isEnabled());
  p.once("dialog", (d) => d.dismiss());
  await testDeep.click();
  await p.goto(url + "/admin#聲音");
  assert.equal(
    (await post("audio/preview", { confirmExternal: false })).status(),
    400,
  );
  assert.equal(
    (await post("audio/preview", { confirmExternal: true })).status(),
    403,
  );
  await p.getByLabel("Fish API Key").fill(sample);
  await p
    .getByLabel("Voice ID 或聲音連結")
    .fill("https://fish.audio/m/fixturevoice/");
  await p.getByLabel("我有權使用這把聲音").check();
  await click("儲存語音設定");
  await click("測試連線及試聽");
  await wait("連線成功，按播放試聽。");
  await click("設為日向預設聲音");
  await wait("改用本機聲音");
  for (const path of ["state", "providers", "export", "capabilities"]) {
    const res = await p.request.get(endpoint + path);
    assert.equal(res.status(), 200);
    assert.ok(!(await res.text()).includes(sample));
  }
  await stop();
  server = await start();
  await p.goto(url);
  await login();
  await wait("日向聲音");
  await click("語音通話");
  assert.ok(await p.locator(".voice input[type=checkbox]").isChecked());
  await click("關閉視窗");
  await click("更多");
  await p.getByRole("link", { name: "日向聲音" }).click();
  await wait("改用本機聲音");
  assert.equal(await p.getByLabel("Fish API Key").inputValue(), "");
  p.once("dialog", (d) => d.accept());
  await click("移除語音設定");
  await wait("Fish Audio · 未連接");
  console.log("PASS Fish 試聲隔離、預設聲線跨重啟、播放及通話選擇、移除");
  await p.goto(url + "/admin#服務與用量");
  await wait("DeepSeek · 金鑰已儲存");
  await p.getByText("DeepSeek · 金鑰已儲存").click();
  assert.equal(await p.getByLabel("DeepSeek API Key").inputValue(), "");
  p.once("dialog", (d) => d.accept());
  await click("移除金鑰");
  await wait("DeepSeek · 未連接");
  assert.ok(await testDeep.isDisabled());
  await p.getByText("Qwen（新加坡） · 未連接").click();
  await p.getByLabel("新加坡 Workspace ID").fill("test-workspace");
  await p.getByLabel("Qwen（新加坡） API Key").fill(sample);
  await p
    .locator("details")
    .filter({ hasText: "Qwen（新加坡）" })
    .getByText("儲存金鑰")
    .click();
  await wait("Qwen（新加坡） · 金鑰已儲存");
  const status = await (await p.request.get(endpoint + "providers")).json();
  assert.equal(
    status.models.find((m: { id: string }) => m.id === "qwen3.7-plus").status,
    "ready",
  );
  assert.equal(status.calls.length, 0);
  console.log("PASS API 金鑰儲存、取消、重啟、移除、Qwen 工作區及匯出隔離");
  const exported = await (await p.request.get(url + "/api/export")).json();
  assert.ok(
    exported.settings.some(
      (s: { key: string; value: string }) =>
        s.key === "avatar" && s.value.startsWith("data:image/jpeg"),
    ),
  );
  const file = execFileSync(process.execPath, ["server/backup.ts"], {
    env: { ...process.env, DATA_DIR: dir },
  })
    .toString()
    .trim();
  const db = new DatabaseSync(file, { readOnly: true });
  assert.equal(
    db.prepare("select count(*) n from messages").get()?.n,
    exported.messages.length,
  );
  db.close();
  await p.goto(url);
  await wait("本機測試模式");
  const firstBubble = p.locator(".msg").first();
  await firstBubble.hover();
  await firstBubble.getByTitle("刪除訊息").click();
  await click("取消");
  assert.equal(await p.locator(".msg").count(), exported.messages.length);
  await firstBubble.hover();
  await firstBubble.getByTitle("刪除訊息").click();
  await click("確認刪除");
  await p.locator("dialog").waitFor({ state: "detached" });
  assert.equal(await p.locator(".msg").count(), exported.messages.length - 1);
  await click("更多");
  await click("清除紀錄");
  await click("清空聊天");
  await click("確認清空");
  await p.locator(".msg").first().waitFor({ state: "detached" });
  await p.reload();
  await wait("本機測試模式");
  assert.equal(await p.locator(".msg").count(), 0);
  await p.goto(url + "/admin#記憶");
  await wait("我哋講過踩單車");
  await click("清空記憶");
  await click("確認清空");
  await wait("已清除所選記憶 ×");
  const cleared = await (await p.request.get(endpoint + "state")).json();
  assert.equal(cleared.memories.length, 0);
  assert.equal(cleared.messages.length, 0);
  assert.equal(cleared.count, exported.usage.length);
  console.log(
    "PASS 手機取消、刪除單則、清空聊天、重載、後台清空記憶及用量保留",
  );
  assert.equal(
    (
      await post("providers/select", {
        model: "qwen3.7-plus",
        confirmExternal: true,
      })
    ).status(),
    200,
  );
  assert.equal(
    (await post("preferences/discovery", { enabled: true })).status(),
    403,
  );
  assert.equal((await post("discovery/now", {})).status(), 400);
  await p.goto(url);
  await click("更多");
  p.once("dialog", (d) => d.accept());
  await click("主動分享 · 即刻試一次");
  await wait("翔陽分享 · Open Library");
  await p.reload();
  await wait("翔陽分享 · Open Library");
  const snapshot = await (await p.request.get(endpoint + "state")).json();
  assert.equal(snapshot.conversation.discovery, false);
  assert.equal(snapshot.providers.calls.length, 2);
  assert.equal(snapshot.messages[0].actor, "hinata");
  await click("更多");
  p.once("dialog", (d) => d.accept());
  await click("主動分享 · 即刻試一次");
  await wait("翔陽搵到嘅內容");
  await wait("夜空");
  await click("關閉預覽");
  await p.reload();
  await wait("翔陽分享 · Open Library");
  assert.equal(await p.locator(".msg").count(), 1);
  assert.equal(await p.getByText("夜空", { exact: true }).count(), 0);
  console.log("PASS 未揀選時可預覽來源，重載不留紀錄");
  console.log("PASS 模擬 Qwen 自選關鍵字及 Open Library、確認及重載");
  console.log("PASS 收藏、圖片、匯出及 SQLite 備份");
  console.log(
    "PASS 登入、桌面、草稿、發佈、重新整理、重啟、切換、手機、回想、來源、修正、刪除",
  );
} finally {
  await browser.close();
  await stop();
  rmSync(dir, { recursive: true });
}
