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
  await page.getByPlaceholder("只存在這部手機").fill("fixture-key");
  await page.getByRole("button", { name: "聊天" }).click();
  await page.getByLabel("訊息").fill("我喜歡紅茶");
  await page.getByRole("button", { name: "傳送" }).click();
  await page.getByText("我記得。").waitFor();
  await page.reload();
  await page.getByText("我記得。").waitFor();
  await page.getByLabel("訊息").fill("分享一首你鍾意嘅歌");
  await page.getByRole("button", { name: "傳送" }).click();
  await page.getByRole("link", { name: /見知らぬ糸/ }).waitFor();
  await page.getByRole("button", { name: "回憶" }).click();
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
  await page.getByRole("button", { name: "回憶" }).click();
  await page.getByText("朋友喜歡紅茶").waitFor();
  await page.reload();
  await page.getByRole("button", { name: "回憶" }).click();
  await page.getByText("朋友喜歡紅茶").waitFor();
  assert.deepEqual(failures, []);
  console.log(
    "PASS phone chat, reload, sourced memory, export without key, clear, import, reload",
  );
} finally {
  await browser.close();
}
