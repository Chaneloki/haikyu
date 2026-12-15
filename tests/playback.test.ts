import test from "node:test";
import assert from "node:assert/strict";
import { resolveMedia } from "../shared/playback.ts";
import { openapi } from "../server/contracts.ts";
test("YouTube Music songs, playlists and Shorts use only recognised hosts and IDs", () => {
  const song = "dQw4w9WgXcQ";
  for (const url of [
    "https://music.youtube.com/watch?v=" + song + "&list=RDabc",
    "https://youtu.be/" + song,
    "https://www.youtube.com/shorts/" + song,
  ])
    assert.deepEqual(resolveMedia(url), {
      mode: "youtube",
      video: song,
      playlist: "",
    });
  assert.equal(
    resolveMedia("https://music.youtube.com/playlist?list=PL123").playlist,
    "PL123",
  );
  for (const u of [
    "https://youtube.com.example.org/watch?v=" + song,
    "https://youtube.com/watch?v=wrong",
    "https://example.com/film",
  ])
    assert.equal(resolveMedia(u).mode, "external");
  assert.equal(
    resolveMedia("https://example.com/movie.MOV?signature=123").mode,
    "direct",
  );
  assert.throws(() => resolveMedia("javascript:alert(1)"));
  assert.throws(() => resolveMedia("https://user:pass@example.com"));
  assert.ok(
    JSON.stringify(openapi().paths["/media/search"]).includes("available"),
  );
});

import express from "express";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { CharacterEngine } from "../server/engine.ts";
import { Gateway } from "../server/gateway.ts";
import { installPlayback } from "../server/playback.ts";

test("Hinata chooses catalogue queries, recommends real results and carries the choice into the next turn", async () => {
  const e = new CharacterEngine(":memory:");
  e.set("model", "deepseek-flash");
  const dir = mkdtempSync(join(tmpdir(), "aw-music-")),
    app = express();
  app.use(express.json());
  const calls: string[] = [];
  const queries: string[] = [];
  const g = new Gateway(
    e,
    { ALLOW_PAID_AI: "yes", DEEPSEEK_API_KEY: "fixture" },
    async (_, init) => {
      const body = JSON.parse(String(init?.body));
      calls.push(body.messages[1].content);
      const data =
        calls.length === 1
          ? { query: "夜の帰り道" }
          : calls.length === 2
            ? { pick: 0, ja: "この名前、気になる。", zh: "呢個歌名令我好奇。" }
            : { ja: "そうだったね。", zh: "係呀，我記得。" };
      return Response.json({
        choices: [{ message: { content: JSON.stringify(data) } }],
        usage: { prompt_tokens: 120, completion_tokens: 30 },
      });
    },
  );
  installPlayback(app, e, g, dir, {
    async search({ query }) {
      queries.push(query);
      return [
        {
          source: "music",
          title: "帰り道",
          url: "https://music.apple.com/jp/album/fixture",
          snippet: "Artist · Album",
        },
      ];
    },
  });
  const s = app.listen(0, "127.0.0.1");
  await once(s, "listening");
  const address = s.address();
  assert.ok(address && typeof address !== "string");
  const post = async (path: string, body: object) => {
    const r = await fetch(
      "http://127.0.0.1:" + address.port + "/api/media/" + path,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    assert.equal(r.status, 200);
    return r.json();
  };
  try {
    const item = await post("recommend", { confirmExternal: true });
    assert.equal(item.actor, "hinata");
    assert.deepEqual(queries, ["夜の帰り道"]);
    assert.ok(
      e.memory
        .retrieve("hinata", "private", "帰り道")
        .some((m) => m.content.includes("帰り道")),
    );
    assert.ok(
      !e.memory
        .retrieve("hinata", "public", "帰り道")
        .some((m) => m.content.includes("帰り道")),
    );
    await post("react", { id: item.id, seconds: 10, text: "你點解揀呢首？" });
    assert.ok(calls[2].includes("呢個歌名令我好奇"));
    assert.equal(
      e.db.prepare("select count(*) n from media_notes").get()?.n,
      3,
    );
  } finally {
    s.close();
    await once(s, "close");
    e.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("自動觀影經過間隔後可判斷，毋須等待最近一次進度上傳", async () => {
  const e = new CharacterEngine(":memory:");
  const dir = mkdtempSync(join(tmpdir(), "aw-watch-auto-"));
  const app = express();
  app.use(express.json());
  installPlayback(app, e, new Gateway(e, { ALLOW_PAID_AI: "no" }), dir);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const post = async (path: string, body: object) => {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/media/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  try {
    const item = await post("add", {
      kind: "video",
      title: "測試影片",
      url: "https://www.youtube.com/watch?v=M7lc1UVf-VE",
    });
    const first = await post("react", {
      id: item.id,
      seconds: 324,
      track: 0,
      text: "",
      scene: "朋友話：片中人物正解釋今日的工作",
      automatic: true,
    });
    assert.equal(first.quiet, undefined);
    const second = await post("react", {
      id: item.id,
      seconds: 325,
      track: 0,
      text: "",
      automatic: true,
    });
    assert.deepEqual(second, { quiet: true, reason: "cooldown" });
    const preview = await post("react", {
      id: item.id,
      seconds: 326,
      track: 0,
      text: "",
      automatic: true,
      preview: true,
    });
    assert.equal(preview.quiet, undefined);
    const repeated = await post("react", {
      id: item.id,
      seconds: 327,
      track: 0,
      text: "",
      automatic: true,
      preview: true,
    });
    assert.deepEqual(repeated, { quiet: true, reason: "cooldown" });
    const empty = await post("add", { kind: "video", title: "未見內容", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
    assert.deepEqual(await post("react", { id: empty.id, seconds: 180, track: 0, text: "", automatic: true }), { quiet: true, reason: "no_new_moment" });
    assert.equal(e.db.prepare("select count(*) n from media_notes").get()?.n, 2);
  } finally {
    server.close();
    await once(server, "close");
    e.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

import { searchYouTubeMusic } from "../server/youtube.ts";
test("YouTube search restricts music and embedding and keeps the key out of URLs", async () => {
  const rows = await searchYouTubeMusic(
    "夢",
    "private-key",
    async (url, init) => {
      assert.ok(!String(url).includes("private-key"));
      assert.equal(
        new URL(String(url)).searchParams.get("videoEmbeddable"),
        "true",
      );
      assert.equal(
        new Headers(init?.headers).get("X-Goog-Api-Key"),
        "private-key",
      );
      return Response.json({
        items: [
          {
            id: { videoId: "M7lc1UVf-VE" },
            snippet: { title: "夢", channelTitle: "Artist" },
          },
        ],
      });
    },
  );
  assert.equal(resolveMedia(rows[0].url).mode, "youtube");
});
