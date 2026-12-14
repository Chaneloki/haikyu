import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors: string[] = [];
page.setDefaultTimeout(6000);
page.on("pageerror", (error) => errors.push(error.message));

try {
  await page.goto("http://127.0.0.1:7778/browser.html#moments");
  await page.getByTitle("發佈動態").click();
  await page.getByPlaceholder("今日有咩想分享？").fill("今日睇咗個好有趣嘅影片");
  await page.getByRole("button", { name: "發佈到朋友圈" }).click();
  await page.locator(".momentText").getByText("今日睇咗個好有趣嘅影片").waitFor();
  await page.getByTitle("讚好").click();
  await page.getByTitle("留言", { exact: true }).click();
  await page.getByPlaceholder("寫留言…").fill("下次一齊睇");
  await page.getByTitle("送出留言").click();
  await page.getByText("下次一齊睇").waitFor();
  await page.getByRole("button", { name: "請翔陽回應" }).click();
  await page.getByText("うん、そうなんだ。").waitFor();
  await page.reload();
  await page.getByText("今日睇咗個好有趣嘅影片").waitFor();
  await page.getByText("うん、そうなんだ。").waitFor();
  await page.goto("http://127.0.0.1:7778/phone.html");
  await page.getByRole("button", { name: "朋友圈" }).click();
  await page.getByText("今日睇咗個好有趣嘅影片").waitFor();
  await page.getByText("下次一齊睇").waitFor();
  await page.getByText("うん、そうなんだ。").waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS original moments post, like, comment and Hinata reply persist in shared browser world");
} finally {
  await browser.close();
}
