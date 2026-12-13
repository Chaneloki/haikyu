import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const dir = mkdtempSync(tmpdir() + "/aw-feed-");
const url = "http://127.0.0.1:14338";
async function start() {
  const server = spawn(process.execPath, ["server/index.ts"], {
    env: {
      ...process.env,
      PORT: "14338",
      DATA_DIR: dir,
      APP_PASSWORD: "",
      ALLOW_PAID_AI: "no",
      DEEPSEEK_API_KEY: "",
      QWEN_API_KEY: "",
      FISH_API_KEY: "",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await once(server.stdout, "data");
  return server;
}
let server = await start();
async function stop() {
  server.kill();
  await once(server, "exit");
}
const browser = await chromium.launch({ channel: "chrome" });
const p = await browser.newPage({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
});
p.setDefaultTimeout(4500);
p.on("pageerror", console.error);
const click = (name: string) =>
  p.getByRole("button", { name, exact: true }).first().click();
const wait = (name: string) =>
  p.getByText(name, { exact: true }).first().waitFor();
try {
  await p.goto(url);
  await click("朋友圈");
  await wait("記低今日嘅小事");
  await click("分享生活");
  await p.getByPlaceholder("今日有咩想分享？").fill("今日河邊嘅風好舒服。");
  await p.getByLabel("動態相片").setInputFiles("public/river.jpg");
  await click("發佈到朋友圈");
  await wait("今日河邊嘅風好舒服。");
  await p.waitForFunction(
    () =>
      document.querySelector<HTMLImageElement>(".momentPic img")?.naturalWidth,
  );
  await click("讚好");
  await click("收藏動態");
  await click("留言");
  await p.getByPlaceholder("寫留言…").fill("你今日有冇出街？");
  await click("送出留言");
  await wait("你今日有冇出街？");
  await click("請翔陽回應");
  await wait("啊，我睇到你啱啱寫嘅嘢！");
  await p
    .locator(".commentLine")
    .last()
    .getByRole("button", { name: "回覆" })
    .click();
  await p.getByPlaceholder("回覆 日向翔陽…").fill("一齊踩單車？");
  await click("送出留言");
  await wait("一齊踩單車？");
  await click("朋友圈設定");
  await click("即刻請翔陽分享近況");
  await wait("返去嗰陣天空橙橙哋，我兜咗少少遠路。");
  await p.screenshot({ path: "/tmp/aw-social-mobile.jpg" });
  assert.ok(
    await p.evaluate(
      () => document.querySelector(".moments")!.scrollWidth <= innerWidth,
    ),
  );
  await click("朋友圈設定");
  await p.getByText("我嘅顯示名同頭像").click();
  await p.getByLabel("朋友圈顯示名").fill("茶茶");
  await p.getByLabel("選擇頭像").setInputFiles("public/river.jpg");
  await click("儲存個人資料");
  await wait("茶茶");
  await stop();
  server = await start();
  await p.setViewportSize({ width: 1280, height: 850 });
  await p.reload();
  await wait("茶茶");
  await wait("今日河邊嘅風好舒服。");
  await click("收藏");
  await wait("我的收藏");
  assert.equal(await p.locator(".moment").count(), 1);
  await p.getByTitle("取消讚好").waitFor();
  await p.waitForFunction(
    () =>
      document.querySelector<HTMLImageElement>(".momentPic img")?.naturalWidth,
  );
  await p.screenshot({ path: "/tmp/aw-social-desktop.jpg" });
  p.once("dialog", (d) => d.accept());
  await click("轉發給翔陽");
  await p
    .locator(".thread")
    .getByText(/今日河邊嘅風好舒服/)
    .waitFor();
  await p.waitForFunction(
    () =>
      document.querySelector<HTMLImageElement>(".thread .photo img")
        ?.naturalWidth,
  );
  await click("朋友圈");
  await click("我");
  await wait("今日河邊嘅風好舒服。");
  p.once("dialog", (d) => d.accept());
  await click("刪除動態");
  await wait("記低今日嘅小事");
  console.log(
    "PASS 手機及桌面發圖、留言及指定回覆、日文翻譯、讚好、收藏、個人頁、重啟、轉發及刪除",
  );
} catch (err) {
  await p.screenshot({ path: "/tmp/aw-social-error.jpg" });
  throw err;
} finally {
  await browser.close();
  await stop();
  rmSync(dir, { recursive: true });
}
