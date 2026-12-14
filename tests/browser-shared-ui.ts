import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors: string[] = [];
const requests: any[] = [];
page.setDefaultTimeout(6000);
page.on("pageerror", (error) => errors.push(error.message));
await page.route("https://api.deepseek.com/chat/completions", async (route) => {
  requests.push(route.request().postDataJSON());
  await route.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" }, body: JSON.stringify({
    choices: [{ message: { content: JSON.stringify({ ja: "紅茶、覚えてるよ。", zh: "紅茶，我記得。", memory: null, search: null }) } }],
    usage: { prompt_tokens: 80, completion_tokens: 20 },
  }) });
});

try {
  await page.goto("http://127.0.0.1:7778/phone.html");
  await page.getByRole("textbox", { name: "訊息", exact: true }).fill("我喜歡紅茶");
  await page.getByRole("button", { name: "傳送" }).click();
  await page.getByText("うん、聞いてるよ。", { exact: false }).waitFor();
  await page.getByRole("button", { name: "共同回憶" }).click();
  await page.getByPlaceholder("新增記憶").fill("朋友喜歡紅茶");
  await page.getByRole("button", { name: "記低" }).click();
  await page.getByText("朋友喜歡紅茶").waitFor();
  await page.waitForFunction(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("across-worlds-phone");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const stored = await new Promise<{ memories: { content: string }[] }>((resolve, reject) => {
      const request = db.transaction("world").objectStore("world").get("main");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return stored.memories.some((memory) => memory.content === "朋友喜歡紅茶");
  });

  await page.goto("http://127.0.0.1:7778/browser.html");
  await page.getByText("我喜歡紅茶").waitFor();
  await page.goto("http://127.0.0.1:7778/browser.html#admin/記憶");
  await page.getByText("朋友喜歡紅茶").waitFor();
  await page.getByRole("button", { name: "人格", exact: true }).click();
  await page.getByRole("textbox", { name: "核心性格" }).fill("共用原版介面測試設定");
  await page.getByRole("button", { name: "發佈設定" }).click();
  await page.getByText("已發佈，新對話即時生效", { exact: false }).waitFor();
  await page.reload();
  await page.getByRole("textbox", { name: "核心性格" }).waitFor();
  assert.equal(await page.getByRole("textbox", { name: "核心性格" }).inputValue(), "共用原版介面測試設定");
  await page.goto("http://127.0.0.1:7778/browser.html#admin/服務與用量");
  await page.getByRole("button", { name: "儲存金鑰" }).waitFor();
  await page.getByPlaceholder("貼上供應商提供的金鑰").fill("fixture-key");
  await page.getByRole("button", { name: "儲存金鑰" }).click();
  await page.getByText("金鑰已儲存，尚未發出請求", { exact: false }).waitFor();
  assert.equal(await page.getByRole("combobox", { name: "測試模型" }).inputValue(), "mock-local");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("combobox", { name: "測試模型" }).selectOption("deepseek-flash");
  await page.getByRole("link", { name: "聊天", exact: true }).click();
  await page.getByPlaceholder("輸入訊息…").fill("你記得我喜歡紅茶嗎？");
  await page.getByTitle("傳送").click();
  await page.getByText("紅茶、覚えてるよ。").waitFor();
  assert.equal(requests.length, 1);
  assert.ok(requests[0].messages[0].content.includes("共用原版介面測試設定"));
  assert.ok(requests[0].messages[0].content.includes("朋友喜歡紅茶"));
  await page.goto("http://127.0.0.1:7778/phone.html");
  await page.getByRole("button", { name: "設定" }).click();
  await page.getByRole("button", { name: "開啟世界管理後台" }).click();
  await page.getByRole("textbox", { name: "核心性格" }).waitFor();
  assert.equal(await page.getByRole("textbox", { name: "核心性格" }).inputValue(), "共用原版介面測試設定");
  assert.deepEqual(errors, []);
  console.log("PASS original UI reads phone data, edits shared profile and persists across reload");
} finally {
  await browser.close();
}
