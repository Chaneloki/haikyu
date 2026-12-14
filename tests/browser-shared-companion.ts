import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors: string[] = [];
page.setDefaultTimeout(6000);
page.on("pageerror", (error) => errors.push(error.message));
await page.route("https://www.youtube.com/iframe_api", (route) => route.fulfill({
  contentType: "application/javascript",
  body: `window.YT={Player:class {
    constructor(el,o){this.el=el;this.o=o;queueMicrotask(()=>o.events.onReady({target:this}))}
    cueVideoById(p){this.el.dataset.resume=p.startSeconds;this.o.events.onStateChange({data:1})}
    getCurrentTime(){return 42} getPlaylistIndex(){return 0} getPlayerState(){return 1} destroy(){}
  }};window.onYouTubeIframeAPIReady();`,
}));

try {
  await page.goto("http://127.0.0.1:7778/browser.html#companion");
  await page.getByRole("textbox", { name: "媒體連結" }).fill("https://www.youtube.com/watch?v=VDdLF1YubI0");
  await page.getByRole("textbox", { name: "媒體名稱" }).fill("共同看的影片");
  await page.getByRole("button", { name: "加入清單" }).click();
  await page.getByPlaceholder("同翔陽講兩句…").fill("呢段幾好笑");
  await page.getByRole("button", { name: "同翔陽交流" }).click();
  await page.getByText("一緒に見てるよ。").waitFor();
  await page.locator("[data-resume]").waitFor({ state: "attached" });
  await page.waitForFunction(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("across-worlds-phone");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const world = await new Promise<{ media: { seconds: number }[] }>((resolve, reject) => {
      const request = db.transaction("world").objectStore("world").get("main");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return world.media[0]?.seconds === 42;
  });
  await page.reload();
  await page.getByText("一緒に見てるよ。").waitFor();
  await page.locator('[data-resume="42"]').waitFor({ state: "attached" });
  await page.goto("http://127.0.0.1:7778/phone.html");
  await page.getByRole("button", { name: "陪伴" }).click();
  await page.getByRole("button", { name: /一起睇戲/ }).first().click();
  await page.getByText("共同看的影片").first().waitFor();
  await page.getByText("呢段幾好笑").waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS original companion shares media, progress and discussion with browser local world");
} finally {
  await browser.close();
}
