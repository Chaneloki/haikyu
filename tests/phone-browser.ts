import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  acceptDownloads: true,
});
const failures: string[] = [];
page.setDefaultTimeout(6000);
page.on("pageerror", (e) => failures.push(e.message));
let calls = 0;
await page.route("https://api.deepseek.com/chat/completions", (route) => {
  calls++;
  return route.fulfill({
    status: 200,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      choices: [
        {
          message: {
            content: JSON.stringify(
              calls === 1
                ? {
                    ja: "覚えてるよ。",
                    zh: "我記得。",
                    memory: "朋友喜歡紅茶",
                    search: null,
                  }
                : {
                    ja: "これ、聴いてみたい。",
                    zh: "我想試吓呢首。",
                    memory: null,
                    search: "スピッツ",
                  },
            ),
          },
        },
      ],
    }),
  });
});
await page.route("https://itunes.apple.com/search?*", (route) =>
  route.fulfill({
    status: 200,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      results: [
        {
          trackName: "見知らぬ糸",
          artistName: "スピッツ",
          trackViewUrl: "https://music.apple.com/jp/album/verified",
        },
      ],
    }),
  }),
);
try {
  await page.goto("http://127.0.0.1:7778/phone.html");
  await page.getByRole("button", { name: "設定" }).click();
  await page.getByRole("textbox", { name: "DeepSeek API Key" }).fill("fixture-key");
  await page.getByRole("button", { name: "聊天" }).click();
  await page.getByRole("textbox", { name: "訊息", exact: true }).fill("我喜歡紅茶");
  await page.getByRole("button", { name: "傳送" }).click();
  await page.getByText("我記得。").waitFor();
  await page.reload();
  await page.getByText("我記得。").waitFor();
  await page.getByRole("textbox", { name: "訊息", exact: true }).fill("分享一首你鍾意嘅歌");
  await page.getByRole("button", { name: "傳送" }).click();
  await page.getByRole("link", { name: /見知らぬ糸/ }).waitFor();
  await page.getByRole("button", { name: "共同回憶" }).click();
  await page.getByText("朋友喜歡紅茶").waitFor();
  await page.getByRole("button", { name: "設定" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "匯出備份" }).click(),
  ]);
  const path = await download.path();
  assert.ok(path);
  const copy = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(copy.apiKey, "");
  assert.equal(copy.messages.length, 4);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "清除手機資料" }).click();
  await page.getByRole("button", { name: "聊天" }).click();
  assert.equal(await page.getByText("我記得。").count(), 0);
  await page.getByRole("button", { name: "設定" }).click();
  page.once("dialog", (d) => d.accept());
  await page
    .locator('input[accept="application/json,.json"]')
    .setInputFiles(path);
  await page.getByRole("button", { name: "共同回憶" }).click();
  await page.getByText("朋友喜歡紅茶").waitFor();
  await page.reload();
  await page.getByRole("button", { name: "共同回憶" }).click();
  await page.getByText("朋友喜歡紅茶").waitFor();
  await page.route("https://www.youtube.com/iframe_api", (r) =>
    r.fulfill({
      contentType: "application/javascript",
      body: `window.YT={Player:class {
        constructor(el,o){this.o=o;this.el=el;queueMicrotask(()=>o.events.onReady({target:this}))}
        cueVideoById(p){this.el.dataset.resume=p.startSeconds;this.o.events.onStateChange({data:1});this.o.events.onError({data:150})}
        getCurrentTime(){return 42} getPlaylistIndex(){return 0} getPlayerState(){return 1} destroy(){}
      }};window.onYouTubeIframeAPIReady();`,
    }),
  );
  await page.getByRole("button", { name: "陪伴" }).click();
  await page.getByRole("button", { name: /一起聽歌/ }).first().click();
  await page.getByPlaceholder("貼上 YouTube 或媒體連結").fill("https://www.youtube.com/watch?v=VDdLF1YubI0");
  await page.getByRole("button", { name: "加入清單" }).click();
  await page.getByText("呢部影片嘅擁有者限制咗外部嵌入", { exact: false }).waitFor();
  await page.waitForFunction(async () => {
    const db = await new Promise<IDBDatabase>((ok, no) => {
      const request = indexedDB.open("across-worlds-phone");
      request.onsuccess = () => ok(request.result);
      request.onerror = () => no(request.error);
    });
    const world = await new Promise<{ media: { seconds: number }[] }>((ok, no) => {
      const request = db.transaction("world").objectStore("world").get("main");
      request.onsuccess = () => ok(request.result);
      request.onerror = () => no(request.error);
    });
    db.close();
    return world.media[0]?.seconds === 42;
  });
  await page.reload();
  await page.getByRole("button", { name: "陪伴" }).click();
  await page.getByRole("button", { name: /一起聽歌/ }).first().click();
  await page.locator('[data-resume="42"]').waitFor({ state: "attached" });
  assert.deepEqual(failures, []);
  console.log(
    "PASS phone chat, memory, backup, YouTube restriction, position persistence and resume",
  );
} finally {
  await browser.close();
}
