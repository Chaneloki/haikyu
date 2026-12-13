import { z } from "zod";
import type { SearchProvider } from "./contracts.ts";

import { labels, type Source } from "../shared/sources.ts";
export const sourceSchema = z.enum(labelsToKeys());
function labelsToKeys() {
  return Object.keys(labels) as [Source, ...Source[]];
}
export type Article = {
  source?: Source;
  title: string;
  url: string;
  snippet: string;
};
function verified(row: Article, source: Source) {
  if ((row.source ?? "wiki") !== source) return false;
  return {
    wiki: /^https:\/\/zh\.wikipedia\.org\/\?curid=\d+$/,
    books: /^https:\/\/openlibrary\.org\/works\/OL\d+W$/,
    stories: /^https:\/\/news\.ycombinator\.com\/item\?id=\d+$/,
    music: /^https:\/\/music\.apple\.com\//,
    podcast: /^https:\/\/podcasts\.apple\.com\//,
  }[source].test(row.url);
}
export async function discover(
  provider: SearchProvider,
  query: string,
  source: Source = "wiki",
): Promise<Article | null> {
  try {
    const [result] = await provider.search({ query, limit: 1, source });
    if (!result || !verified(result, source)) return null;
    return result;
  } catch {
    return null;
  }
}

// Validate the shape of the outgoing public query, never prescribe its subject.
export const keyword = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[\p{L}\p{M}0-9 ·・-]+$/u)
  .refine(
    (q) =>
      !/[0-9]{5}|[A-Za-z0-9]{24}|https?|密碼|電話|住址|電郵|用戶|使用者/i.test(
        q,
      ),
  );
export const proposal = z.strictObject({
  source: sourceSchema,
  query: keyword,
});
export const idea = z.union([
  proposal.extend({ backup: proposal.optional().catch(undefined) }),
  z.object({ query: z.null() }),
]);
const line = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine(
    (text) => !/(?:https?:|www\.|\]\(|[a-z0-9-]+\.[a-z]{2,})/i.test(text),
  );
export const choice = z.union([
  z.strictObject({ pick: z.null() }),
  z.strictObject({ pick: z.int().nonnegative(), ja: line, zh: line }),
]);

export async function findSurprise(
  provider: SearchProvider,
  requests: z.infer<typeof proposal>[],
  seen: Set<string>,
  current: () => boolean,
  choose: (
    query: string,
    articles: Article[],
  ) => Promise<z.infer<typeof choice>>,
) {
  let reason = "NO_RESULTS";
  const pool = new Map<string, Article>();
  const terms: string[] = [];
  for (const request of requests) {
    if (!current()) return { reason: "BUSY" };
    let rows: Article[];
    try {
      rows = await provider.search({ ...proposal.parse(request), limit: 5 });
    } catch {
      reason = "SEARCH_FAILED";
      continue;
    }
    if (!rows.length) continue;
    const valid = rows.filter(
      (row) => row.snippet.trim() && verified(row, request.source),
    );
    const articles = valid.filter((row) => !seen.has(row.url)).slice(0, 5);
    if (!articles.length) {
      reason = valid.length ? "ALREADY_SHARED" : "UNVERIFIED_RESULTS";
      continue;
    }
    terms.push(request.query);
    for (const article of articles.slice(0, requests.length > 1 ? 3 : 5))
      pool.set(article.url, article);
  }
  if (!pool.size) return { reason };
  if (!current()) return { reason: "BUSY" };
  const articles = [...pool.values()];
  const selected = await choose(terms.join(" / "), articles);
  if (selected.pick === null)
    return { reason: "DECLINED_SHARE", preview: articles };
  if (!articles[selected.pick]) return { reason: "INVALID_PICK" };
  return {
    found: {
      ja: selected.ja,
      zh: selected.zh,
      article: articles[selected.pick],
    },
  };
}
