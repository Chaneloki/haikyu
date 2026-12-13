import { sourceSchema } from "./discovery.ts";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { ApiError } from "./gateway.ts";
import type { SearchProvider } from "./contracts.ts";

export const media = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("image"),
    data: z.base64().max(4000000),
    vision: z.boolean(),
  }),
  z.strictObject({ kind: z.literal("voice"), data: z.base64().max(3200000) }),
  z.strictObject({ kind: z.literal("call") }),
  z.strictObject({ kind: z.literal("web") }),
  z.strictObject({
    kind: z.literal("lookup"),
    source: sourceSchema.optional(),
    query: z.string().trim().min(1).max(120),
  }),
]);
export type Attachment = z.infer<typeof media>;
export function wav(data: string) {
  const buf = Buffer.from(data, "base64");
  if (
    buf.length < 2048 ||
    buf.length > 2100000 ||
    buf.toString("ascii", 0, 4) !== "RIFF" ||
    buf.toString("ascii", 8, 16) !== "WAVEfmt " ||
    buf.readUInt32LE(16) !== 16 ||
    buf.readUInt16LE(20) !== 1 ||
    buf.readUInt16LE(22) !== 1 ||
    buf.readUInt32LE(24) !== 16000 ||
    buf.readUInt16LE(34) !== 16 ||
    buf.toString("ascii", 36, 40) !== "data" ||
    buf.readUInt32LE(40) !== buf.length - 44
  )
    throw new ApiError(400, "INVALID_AUDIO");
  return buf;
}
export function binary(a: Attachment) {
  if (a.kind === "voice") return { mime: "audio/wav", bytes: wav(a.data) };
  if (a.kind === "image") {
    const bytes = Buffer.from(a.data, "base64");
    if (
      bytes.length < 30 ||
      bytes.readUInt16BE() !== 0xffd8 ||
      bytes.readUInt16BE(bytes.length - 2) !== 0xffd9
    )
      throw new ApiError(400, "INVALID_IMAGE");
    return { mime: "image/jpeg", bytes };
  }
}
function command(bin: string, args: string[], input: Buffer | string) {
  return new Promise<Buffer>((resolve, reject) => {
    const child = execFile(
      bin,
      args,
      { encoding: "buffer", timeout: 35000, maxBuffer: 6000000 },
      (err, out) =>
        err ? reject(new ApiError(503, "LOCAL_AUDIO_FAILED")) : resolve(out),
    );
    child.stdin?.on("error", () => {}).end(input);
  });
}
const defaultModel = join(process.cwd(), "data/models/ggml-small-q5_1.bin");
export const modelPath = () => process.env.WHISPER_MODEL || defaultModel;
export async function transcribe(data: string, language: string) {
  const bytes = wav(data);
  if (!existsSync(modelPath())) throw new ApiError(503, "MODEL_MISSING");
  const out = await command(
    "whisper-cli",
    ["-m", modelPath(), "-l", language, "-np", "-otxt", "-of", "-", "-f", "-"],
    bytes,
  );
  return out.toString().trim().slice(0, 4000);
}
export async function localSpeech(text: string) {
  const tmp = mkdtempSync(join(tmpdir(), "aw-speech-"));
  try {
    const file = join(tmp, "speech.aiff");
    // Standard system voice only. Remove embedded macOS speech control syntax.
    await command(
      "/usr/bin/say",
      [
        "-v",
        process.env.JA_VOICE || "Eddy (日文（日本）)",
        "-r",
        "212",
        "-o",
        file,
      ],
      text
        .replace(/[\[\]]/g, "")
        .replace(/日向翔陽/g, "ひなたしょうよう")
        .replace(/([。！？])\s*/g, "$1[[slnc 320]] "),
    );
    return await command(
      "ffmpeg",
      [
        "-nostdin",
        "-loglevel",
        "error",
        "-i",
        file,
        "-t",
        "100",
        "-ac",
        "1",
        "-b:a",
        "96k",
        "-f",
        "mp3",
        "pipe:1",
      ],
      "",
    );
  } finally {
    rmSync(tmp, { force: true, recursive: true });
  }
}
export async function fishSpeech(
  text: string,
  env: NodeJS.ProcessEnv,
  transport = fetch,
) {
  if (!env.FISH_API_KEY || env.ALLOW_FISH_AUDIO === "no")
    throw new ApiError(403, "FISH_DISABLED");
  const res = await transport("https://api.fish.audio/v1/tts", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + env.FISH_API_KEY,
      model: "s3-pro-free",
    },
    body: JSON.stringify({
      text,
      format: "mp3",
      ...(env.FISH_VOICE_ID ? { reference_id: env.FISH_VOICE_ID } : {}),
    }),
  });
  if ([401, 403].includes(res.status)) throw new ApiError(502, "FISH_AUTH");
  if ([400, 404, 422].includes(res.status))
    throw new ApiError(502, "FISH_VOICE");
  if (res.status === 429) throw new ApiError(429, "FISH_LIMIT");
  if (!res.ok) throw new ApiError(502, "FISH_FAILED");
  const data = Buffer.from(await res.arrayBuffer());
  if (
    data.length < 64 ||
    data.length > 6000000 ||
    !(data.toString("ascii", 0, 3) === "ID3" || data.readUInt16BE(0) >= 0xffe0)
  )
    throw new ApiError(502, "FISH_FAILED");
  return data;
}
export class Wiki implements SearchProvider {
  async search({ query, limit }: { query: string; limit: number }) {
    try {
      return await this.lookup(query, limit);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 700));
      return this.lookup(query, limit);
    }
  }
  private async lookup(query: string, limit: number) {
    const params = new URLSearchParams({
      action: "query",
      generator: "search",
      gsrsearch: query,
      gsrlimit: String(limit),
      prop: "extracts",
      exintro: "1",
      explaintext: "1",
      exchars: "180",
      exlimit: String(limit),
      format: "json",
      formatversion: "2",
    });
    try {
      const res = await fetch("https://zh.wikipedia.org/w/api.php?" + params, {
        redirect: "error",
        signal: AbortSignal.timeout(6000),
        headers: { "User-Agent": "AcrossWorlds/1.0 (personal desktop app)" },
      });
      if (!res.ok) throw Error();
      const doc = z
        .object({
          error: z.unknown().optional(),
          query: z
            .object({
              pages: z.array(
                z.object({
                  pageid: z.int().positive(),
                  index: z.int(),
                  title: z.string(),
                  extract: z.string().optional(),
                }),
              ),
            })
            .optional(),
        })
        .parse(await res.json());
      if (doc.error) throw Error();
      return (doc.query?.pages ?? [])
        .sort((a, b) => a.index - b.index)
        .map((x) => ({
          title: x.title,
          url: "https://zh.wikipedia.org/?curid=" + x.pageid,
          snippet: (x.extract || "").slice(0, 300),
        }));
    } catch {
      throw new ApiError(502, "SEARCH_FAILED");
    }
  }
}

export async function transcribeSegment(file: string, seconds: number) {
  const length = Math.min(Math.floor(seconds), 8);
  const pcm = await command(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-protocol_whitelist",
      "file",
      "-format_whitelist",
      "mov,matroska,webm",
      "-ss",
      String(Math.max(0, seconds - length)),
      "-i",
      file,
      "-t",
      String(length),
      "-vn",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-f",
      "s16le",
      "pipe:1",
    ],
    "",
  );
  if (pcm.length < 2048) return "";
  const header = Buffer.alloc(44);
  header.write("RIFF");
  header.writeUInt32LE(pcm.length + 36, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24);
  header.writeUInt32LE(32000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return transcribe(Buffer.concat([header, pcm]).toString("base64"), "auto");
}
