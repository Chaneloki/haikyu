import {
  existsSync,
  readFileSync,
  renameSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { parseEnv } from "node:util";
import { z } from "zod";
const provider = z.enum(["deepseek", "qwen", "fish", "gemini"]);
const key = z
  .string()
  .trim()
  .min(8)
  .max(512)
  .regex(/^[A-Za-z0-9._~+\/=-]+$/);
export const credentials = z.union([
  z.strictObject({ provider: z.literal("deepseek"), key }),
  z.strictObject({ provider: z.literal("gemini"), key }),
  z.strictObject({
    provider: z.literal("fish"),
    key: key.optional(),
    voiceId: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9_-]{0,80}$/),
    authorized: z.literal(true),
  }),
  z.strictObject({
    provider: z.literal("qwen"),
    key,
    workspace: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9-]{1,63}$/),
  }),
  z.strictObject({ provider, remove: z.literal(true) }),
]);
type Provider = z.infer<typeof provider>;
export class Credentials {
  dir: string;
  constructor(dir: string) {
    this.dir = dir;
  }
  path(p: Provider) {
    return this.dir + "/." + p + ".env";
  }
  status(p: Provider) {
    if (
      process.env[
        p === "fish"
          ? "FISH_API_KEY"
          : p === "gemini"
            ? "GEMINI_API_KEY"
          : p === "qwen"
            ? "QWEN_API_KEY"
            : "DEEPSEEK_API_KEY"
      ]
    )
      return "environment";
    return existsSync(this.path(p)) ? "saved" : "empty";
  }
  load() {
    const env = { ...process.env };
    for (const p of provider.options) {
      if (this.status(p) !== "saved") continue;
      const file = parseEnv(readFileSync(this.path(p), "utf8"));
      if (p === "fish") {
        env.FISH_API_KEY = file.FISH_API_KEY;
        env.FISH_VOICE_ID = file.FISH_VOICE_ID;
        continue;
      }
      if (p === "qwen") {
        env.QWEN_API_KEY = file.QWEN_API_KEY;
        env.QWEN_WORKSPACE_ID = file.QWEN_WORKSPACE_ID;
      } else if (p === "gemini") env.GEMINI_API_KEY = file.GEMINI_API_KEY;
      else env.DEEPSEEK_API_KEY = file.DEEPSEEK_API_KEY;
      if (p !== "gemini") env[p === "qwen" ? "AW_QWEN_LOCAL" : "AW_DEEPSEEK_LOCAL"] = "1";
    }
    return env;
  }
  update(input: z.infer<typeof credentials>) {
    const path = this.path(input.provider);
    if ("remove" in input) {
      rmSync(path, { force: true });
      return;
    }
    const secret =
      input.key ??
      (input.provider === "fish" && this.status("fish") === "saved"
        ? this.load().FISH_API_KEY
        : undefined);
    key.parse(secret);
    const text =
      input.provider === "fish"
        ? "FISH_API_KEY=" + secret + "\nFISH_VOICE_ID=" + input.voiceId
        : input.provider === "gemini"
          ? "GEMINI_API_KEY=" + input.key
        : input.provider === "qwen"
          ? "QWEN_API_KEY=" +
            input.key +
            "\nQWEN_WORKSPACE_ID=" +
            input.workspace
          : "DEEPSEEK_API_KEY=" + input.key;
    const tmp = path + "." + randomUUID();
    try {
      writeFileSync(tmp, text + "\n", { flag: "wx", mode: 0o600 });
      renameSync(tmp, path);
    } finally {
      rmSync(tmp, { force: true });
    }
  }
}
