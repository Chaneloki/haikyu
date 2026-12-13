import { playbackWrites } from "./playback-schema.ts";
import { sourceSchema } from "./discovery.ts";
import { media as attachmentSchema } from "./media.ts";
import { credentials } from "./credentials.ts";
import { z } from "zod";
import { baseProfile } from "./engine.ts";
import { models, options } from "./gateway.ts";
const id = z.uuid(),
  content = z.string().trim().min(1).max(4000);
const profile = z
  .record(z.string().trim().min(1).max(50), z.string().max(30000))
  .refine(
    (v) =>
      Object.keys(baseProfile).every((key) => Object.hasOwn(v, key)) &&
      !!v.名字.trim() &&
      v.名字.length <= 40,
  );
const memory = z.object({
  id: id.optional(),
  fromMessage: id.optional(),
  content,
  kind: z.string().trim().min(1).max(50),
  scope: z.enum(["public", "private"]),
  importance: z.int().min(1).max(10),
});
export const writes = {
  "messages/delete": [
    "removeMessage",
    z.strictObject({ id, forgetLinked: z.boolean().default(false) }),
  ],
  "history/clear": [
    "clear",
    z.strictObject({
      target: z.enum(["messages", "memories", "both"]),
      includeLocked: z.boolean().default(false),
      revision: z.string().regex(/^[0-9a-f]{64}$/),
      confirm: z.literal(true),
    }),
  ],
  "messages/send": [
    "send",
    z.strictObject({
      content,
      reply: id.nullable().default(null),
      requestKey: id,
      attachment: attachmentSchema.optional(),
    }),
  ],
  "messages/typing": ["typing", z.strictObject({})],
  "preferences/voice": ["voiceDefault", z.strictObject({ fish: z.boolean() })],
  "discovery/now": [
    "discoverNow",
    z.strictObject({ confirmExternal: z.literal(true) }),
  ],
  "preferences/discovery": [
    "discovery",
    z.strictObject({
      enabled: z.boolean(),
      confirmExternal: z.boolean().optional(),
    }),
  ],
  "preferences/followups": [
    "followups",
    z.strictObject({ enabled: z.boolean() }),
  ],
  "providers/credentials": ["credentials", credentials],
  "preferences/translation": [
    "translation",
    z.strictObject({ enabled: z.boolean() }),
  ],
  messages: [
    "chat",
    z.strictObject({ content, reply: id.nullable().default(null) }),
  ],
  "messages/bookmark": ["save", z.strictObject({ id })],
  "profiles/publish": ["publish", z.strictObject({ profile })],
  "profiles/draft": ["draft", z.strictObject({ profile })],
  "providers/select": [
    "model",
    z.strictObject({ model: models, confirmExternal: z.boolean().optional() }),
  ],
  "providers/settings": ["settings", options],
  "providers/test": [
    "probe",
    z.strictObject({ model: models, confirmExternal: z.boolean().optional() }),
  ],
  images: [
    "image",
    z.strictObject({
      key: z.enum(["avatar", "background"]),
      value: z
        .string()
        .regex(/^(?:data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/=]+)?$/),
    }),
  ],
  memories: ["memory", memory],
  "memories/delete": ["delete", z.strictObject({ id })],
  "memories/lock": ["lock", z.strictObject({ id })],
} as const;
type Command<T> = T extends readonly [infer K, infer S extends z.ZodType]
  ? { type: K } & z.output<S>
  : never;
export type Action = Command<(typeof writes)[keyof typeof writes]>;
export const reads = [
  "media/library",
  "media/file/{id}",
  "messages/status",
  "social/posts",
  "social/photo/{id}",
  "attachments/{id}",
  "state",
  "messages",
  "memories",
  "profiles",
  "providers",
  "usage",
  "capabilities",
  "events",
  "session",
  "export",
  "image/{key}",
  "openapi.json",
] as const;
const text = z.strictObject({ content });
const asset = z.strictObject({ assetId: id });
const search = z.strictObject({
  source: sourceSchema.optional(),
  query: z.string().trim().min(1).max(300),
  limit: z.int().min(1).max(20).default(5),
});
export const socialWrites = {
  "social/posts": z
    .strictObject({
      content: z.string().trim().max(1800),
      photo: z.base64().max(4000000).optional(),
      requestKey: id.optional(),
    })
    .refine((v) => !!(v.content || v.photo)),
  "social/comments": z.strictObject({
    postId: id,
    content: z.string().trim().min(1).max(600),
    parentId: id.optional(),
    requestKey: id.optional(),
  }),
  "social/reactions": z.strictObject({ postId: id, liked: z.boolean() }),
  "social/bookmark": z.strictObject({ postId: id, saved: z.boolean() }),
  "social/delete": z.strictObject({ id, confirm: z.literal(true) }),
  "social/profile": z.strictObject({
    name: z.string().trim().min(1).max(22),
    avatar: z.base64().max(180000).optional(),
  }),
  "social/settings": z.strictObject({
    replyLimit: z.int().min(1).max(5).default(1),
    enabled: z.boolean(),
    confirmExternal: z.boolean().default(false),
  }),
  "social/hinata": z.strictObject({
    target: id.optional(),
    confirmExternal: z.boolean().default(false),
  }),
};
export const services = {
  ...socialWrites,
  ...playbackWrites,
  search,
  "audio/transcribe": z.strictObject({
    data: z.base64().max(3200000),
    language: z.enum(["zh", "ja", "en", "auto"]).default("zh"),
  }),
  "audio/preview": z.strictObject({ confirmExternal: z.literal(true) }),
  "audio/speech": z.strictObject({
    id,
    voice: z.enum(["local", "fish"]),
    confirmExternal: z.boolean().default(false),
  }),
};
export const planned = {
  "ai/chat/quality": text,
  "ai/social": text,
  "ai/decision": text,
  "ai/memory/extract": text,
  "ai/embeddings": text,

  "realtime/sessions": z.strictObject({ audio: z.boolean() }),
  "vision/analyze": asset,
  "images/generate": text,
  "companion/sessions": z.strictObject({
    mode: z.enum([
      "timer",
      "study",
      "work",
      "exercise",
      "sleep",
      "free",
      "music",
      "video",
    ]),
    seconds: z.int().positive().optional(),
  }),
  "world/events": text,
  "notifications/read": z.strictObject({ id }),
};
export interface SearchProvider {
  search(
    input: z.output<typeof search>,
  ): Promise<{ title: string; url: string; snippet: string }[]>;
}
export type { MediaAdapter as MediaProvider } from "../shared/playback.ts";
export type FutureAdapters = {
  [K in keyof typeof planned]: (
    input: z.output<(typeof planned)[K]>,
  ) => Promise<unknown>;
};
export function openapi() {
  const paths: Record<string, Record<string, unknown>> = {};
  function add(
    method: string,
    key: string,
    schema?: z.ZodType,
    future = false,
  ) {
    const path = "/" + key;
    paths[path] ??= {};
    paths[path][method] = {
      ...(key === "login" ? { security: [] } : {}),
      operationId: method + "_" + key.replace(/[^a-zA-Z0-9]/g, "_"),
      ...(key === "attachments/{id}" ||
      key === "social/photo/{id}" ||
      key === "media/file/{id}"
        ? {
            parameters: [
              {
                in: "path",
                name: "id",
                required: true,
                schema: { type: "string", format: "uuid" },
              },
            ],
          }
        : {}),
      ...(key === "image/{key}"
        ? {
            parameters: [
              {
                in: "path",
                name: "key",
                required: true,
                schema: { type: "string", enum: ["avatar", "background"] },
              },
            ],
          }
        : {}),
      ...(["messages", "memories", "events", "usage"].includes(key) &&
      method === "get"
        ? {
            parameters: [
              {
                name: "limit",
                in: "query",
                schema: {
                  type: "integer",
                  minimum: 1,
                  maximum: 200,
                  default: 50,
                },
              },
              {
                name: "offset",
                in: "query",
                schema: { type: "integer", minimum: 0, default: 0 },
              },
            ],
          }
        : {}),
      ...(key === "messages" && method === "post"
        ? {
            parameters: [
              {
                name: "Idempotency-Key",
                in: "header",
                schema: { type: "string", format: "uuid" },
              },
            ],
          }
        : {}),
      ...(schema
        ? {
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: z.toJSONSchema(schema, { io: "input" }),
                },
              },
            },
          }
        : {}),
      "x-status": future ? "planned" : "available",
      responses: {
        ...(future
          ? { "501": { description: "NOT_IMPLEMENTED" } }
          : { "200": { description: "Success" } }),
        default: { description: "Request rejected" },
      },
    };
  }
  for (const [key, schema] of Object.entries(services))
    add("post", key, schema);
  for (const key of reads) add("get", key);
  for (const [key, [, schema]] of Object.entries(writes))
    add("post", key, schema);
  for (const [key, schema] of Object.entries(planned))
    add("post", key, schema, true);
  add("post", "login", z.strictObject({ password: z.string() }));
  add("post", "logout", z.strictObject({}));
  paths["/media/upload"] = {
    post: {
      operationId: "uploadMedia",
      "x-status": "available",
      parameters: [
        {
          in: "query",
          name: "title",
          required: true,
          schema: { type: "string", maxLength: 200 },
        },
      ],
      requestBody: {
        required: true,
        content: {
          "application/octet-stream": {
            schema: { type: "string", format: "binary" },
          },
        },
      },
      responses: { "200": { description: "Added media item" } },
    },
  };
  return {
    openapi: "3.1.0",
    info: { title: "ACROSS WORLDS", version: "1.0.0" },
    servers: [{ url: "/api/v1" }],
    paths,
    components: {
      securitySchemes: {
        session: { type: "apiKey", in: "cookie", name: "aw" },
      },
    },
    security: [{ session: [] }],
  };
}
