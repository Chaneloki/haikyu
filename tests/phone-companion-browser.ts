import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const requests: any[] = [];
page.setDefaultTimeout(6000);
page.on("pageerror", (error) => { throw error; });
await page.route("https://www.youtube.com/iframe_api", (route) => route.fulfill({
  contentType: "application/javascript",
  body: `window.YT={Player:class {
    constructor(el,o){this.el=el;this.o=o;queueMicrotask(()=>o.events.onReady({target:this}))}
    cueVideoById(p){this.el.dataset.resume=p.startSeconds;this.o.events.onStateChange({data:1})}
    getCurrentTime(){return 42} getPlaylistIndex(){return 0} getPlayerState(){return 1} destroy(){}
  }};window.onYouTubeIframeAPIReady();`,
}));
await page.route("https://api.deepseek.com/chat/completions", async (route) => {
  requests.push(route.request().postDataJSON());
  await route.fulfill({
    status: 200,
    headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" },
    body: JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ ja: "一緒に見られてうれしい。", zh: "一齊睇幾開心。", memory: null, search: null }) } }],
      usage: { prompt_tokens: 100, completion_tokens: 30 },
    }),
  });
});

try {
  await page.clock.install();
  await page.goto("http://127.0.0.1:7778/phone.html");
  await page.getByRole("button", { name: "設定" }).click();
  await page.getByRole("textbox", { name: "DeepSeek API Key" }).fill("fixture-key");
  await page.getByRole("button", { name: "陪伴" }).click();
  await page.getByRole("button", { name: /一起睇戲/ }).first().click();
  await page.getByPlaceholder("貼上 YouTube 或媒體連結").fill("https://www.youtube.com/watch?v=VDdLF1YubI0");
  await page.getByRole("button", { name: "加入清單" }).click();
  await page.getByRole("combobox", { name: "翔陽發言頻率" }).selectOption("90");
  await page.locator("[data-resume]").waitFor({ state: "attached" });
  await page.clock.fastForward(91_000);
  await page.getByText("翔陽剛剛分享咗想法。").waitFor();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].model, "deepseek-flash");
  assert.ok(JSON.stringify(requests[0]).includes("只有標題與進度；沒有畫面、音訊或字幕"));
  await page.getByRole("textbox", { name: "片段描述" }).fill("主角剛剛說想回家");
  await page.getByRole("button", { name: "即刻試翔陽會否發言" }).click();
  await page.getByText("一緒に見られてうれしい。").nth(1).waitFor();
  assert.equal(requests.length, 2);
  assert.ok(JSON.stringify(requests[1]).includes("朋友對片段的描述"));
  assert.ok(JSON.stringify(requests[1]).includes("主角剛剛說想回家"));
  await page.reload();
  await page.getByRole("button", { name: "陪伴" }).click();
  await page.getByRole("button", { name: /一起睇戲/ }).first().click();
  await page.getByText("一緒に見られてうれしい。").first().waitFor();
  await page.getByRole("button", { name: "共同回憶" }).click();
  await page.getByText("與朋友一起看《", { exact: false }).waitFor();
  console.log("PASS browser companion 90s autonomous reaction, scene provenance and persistent notes");
} finally {
  await browser.close();
}
