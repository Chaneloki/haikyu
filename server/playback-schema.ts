import { z } from "zod";
const id = z.uuid(),
  kind = z.enum(["music", "video"]),
  url = z
    .url({ protocol: /^https?$/ })
    .max(3000)
    .refine((raw) => {
      if (!URL.canParse(raw)) return false;
      const u = new URL(raw);
      return !u.username && !u.password;
    });
const at = {
  id,
  seconds: z.number().min(0).max(604800),
  track: z.int().min(0).max(100000).default(0),
};
export const playbackWrites = {
  "media/resolve": z.strictObject({ url }),
  "media/add": z.strictObject({
    kind,
    url,
    title: z.string().trim().max(200).default(""),
  }),
  "media/search": z.strictObject({ query: z.string().trim().min(1).max(160) }),
  "media/recommend": z.strictObject({ confirmExternal: z.literal(true) }),
  "media/progress": z.strictObject({ ...at, session: z.uuid(), watched: z.array(z.strictObject({ start: z.number().min(0).max(604800), end: z.number().min(0).max(604800) })).max(500).optional() }),
  "media/favorite": z.strictObject({ id, saved: z.boolean() }),
  "media/react": z.strictObject({
    ...at,
    text: z.string().trim().max(1000),
    scene: z.string().trim().max(600).optional(),
    subtitle: z.string().max(600).optional(),
    frame: z.base64().max(150000).optional(),
    audio: z.boolean().default(false),
    automatic: z.boolean().default(false),
    preview: z.boolean().default(false),
    authorized: z.boolean().default(false),
  }),
};
