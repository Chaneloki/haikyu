import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const requests: any[] = [];
page.setDefaultTimeout(6000);
page.on("pageerror", (error) => { throw error; });
await page.route("https://api.deepseek.com/chat/completions", async (route) => {
  const body = route.request().postDataJSON();
  requests.push(body);
  await route.fulfill({
    status: 200,
    headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" },
    body: JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        ja: "うん、覚えたよ。", zh: "嗯，我記住咗。",
        memory: requests.length === 1 ? "朋友喜歡紅茶" : null,
        search: null,
      }) } }],
      usage: { prompt_tokens: 80, completion_tokens: 20 },
    }),
  });
});

try {
  await page.goto("http://127.0.0.1:7778/phone.html");
  await page.getByRole("button", { name: "設定" }).click();
  await page.getByRole("textbox", { name: "DeepSeek API Key" }).fill("fixture-key");
  await page.getByRole("button", { name: "開啟世界管理後台" }).click();
  await page.getByRole("textbox", { name: "日向人設" }).fill("TEST PROFILE VERSION TWO");
  await page.getByRole("button", { name: "儲存草稿" }).click();
  await page.getByText("草稿已儲存", { exact: false }).waitFor();
  await page.getByRole("button", { name: "返回" }).click();
  await page.getByRole("textbox", { name: "訊息", exact: true }).fill("我喜歡紅茶");
  await page.getByRole("button", { name: "傳送" }).click();
  await page.getByText("うん、覚えたよ。").waitFor();
  assert.equal(requests.length, 1);
  assert.ok(!requests[0].messages[0].content.includes("TEST PROFILE VERSION TWO"));

  await page.getByRole("button", { name: "設定" }).click();
  await page.getByRole("button", { name: "開啟世界管理後台" }).click();
  await page.getByRole("button", { name: "發佈設定" }).click();
  await page.getByText("已發佈。下一輪", { exact: false }).waitFor();
  await page.getByRole("button", { name: "記憶", exact: true }).click();
  await page.getByText("朋友喜歡紅茶").waitFor();
  await page.getByRole("button", { name: "修改" }).click();
  await page.getByRole("textbox", { name: "記憶內容" }).fill("朋友喜歡烏龍茶");
  await page.getByRole("button", { name: "儲存記憶" }).click();
  await page.getByText("記憶已儲存", { exact: false }).waitFor();
  await page.getByRole("button", { name: "服務與用量" }).click();
  await page.getByRole("combobox", { name: "聊天模型" }).selectOption("deepseek-v4-pro");
  await page.getByText("已切換模型", { exact: false }).waitFor();
  await page.reload();
  await page.getByRole("combobox", { name: "聊天模型" }).count();
  await page.getByRole("button", { name: "返回" }).click();
  await page.getByRole("textbox", { name: "訊息", exact: true }).fill("你記得我喜歡什麼嗎？");
  await page.getByRole("button", { name: "傳送" }).click();
  await page.getByText("うん、覚えたよ。").nth(1).waitFor();
  assert.equal(requests.length, 2);
  assert.equal(requests[1].model, "deepseek-v4-pro");
  assert.ok(requests[1].messages[0].content.includes("TEST PROFILE VERSION TWO"));
  assert.ok(requests[1].messages[0].content.includes("朋友喜歡烏龍茶"));
  assert.ok(!JSON.stringify(requests[1]).includes("朋友喜歡紅茶"));

  await page.getByRole("button", { name: "設定" }).click();
  await page.getByRole("button", { name: "開啟世界管理後台" }).click();
  await page.getByRole("button", { name: "記憶", exact: true }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "刪除" }).click();
  await page.getByText("記憶已刪除").waitFor();
  await page.getByRole("button", { name: "返回" }).click();
  await page.getByRole("textbox", { name: "訊息", exact: true }).fill("你仲記得嗎？");
  await page.getByRole("button", { name: "傳送" }).click();
  await page.getByText("うん、覚えたよ。").nth(2).waitFor();
  assert.ok(!JSON.stringify(requests[2]).includes("朋友喜歡烏龍茶"));
  assert.ok(!JSON.stringify(requests[2]).includes("朋友喜歡紅茶"));
  await page.getByRole("button", { name: "設定" }).click();
  await page.getByRole("button", { name: "開啟世界管理後台" }).click();
  await page.getByRole("button", { name: "記憶", exact: true }).click();
  await page.getByRole("button", { name: "新增記憶" }).click();
  await page.getByRole("textbox", { name: "記憶內容" }).fill("朋友喜歡咖啡");
  await page.getByRole("button", { name: "儲存記憶" }).click();
  await page.getByText("朋友喜歡咖啡").waitFor();
  await page.getByRole("button", { name: "資料" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "清空全部記憶" }).click();
  await page.getByText("全部記憶已清空", { exact: false }).waitFor();
  await page.getByRole("button", { name: "返回" }).click();
  await page.getByRole("textbox", { name: "訊息", exact: true }).fill("你仲記得嗎？");
  await page.getByRole("button", { name: "傳送" }).click();
  await page.getByText("うん、覚えたよ。").nth(3).waitFor();
  assert.ok(!JSON.stringify(requests[3]).includes("朋友喜歡咖啡"));
  assert.equal(requests[3].messages.length, 2);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "刪除訊息" }).first().click();
  assert.equal(await page.getByText("我喜歡紅茶").count(), 0);
  await page.getByRole("button", { name: "設定" }).click();
  await page.getByRole("button", { name: "開啟世界管理後台" }).click();
  await page.getByRole("button", { name: "資料" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "清空聊天" }).click();
  await page.getByText("聊天紀錄已清空").waitFor();
  await page.reload();
  await page.getByRole("button", { name: "返回" }).click();
  assert.equal(await page.getByText("うん、覚えたよ。").count(), 0);
  console.log("PASS browser admin draft, publish, memory edit/delete, model switch and persisted context");
} finally {
  await browser.close();
}
