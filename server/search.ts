import { z } from "zod";
import type { SearchProvider } from "./contracts.ts";
import { ApiError } from "./gateway.ts";
import { Wiki } from "./media.ts";
import type { Article } from "./discovery.ts";
import type { Source } from "../shared/sources.ts";

const item = z.object({
  trackName: z.string(),
  trackViewUrl: z.string(),
  artistName: z.string(),
  collectionName: z.string().optional(),
  primaryGenreName: z.string().optional(),
});
const book = z.object({
  key: z.string().regex(/^\/works\/OL\d+W$/),
  title: z.string(),
  author_name: z.array(z.string()).optional(),
  first_publish_year: z.number().optional(),
});
const story = z.object({
  objectID: z.string().regex(/^\d+$/),
  title: z.string(),
  created_at: z.string(),
  points: z.number().nullable(),
});

export class OnlineSearch implements SearchProvider {
  async search({
    query,
    limit,
    source = "wiki",
  }: {
    query: string;
    limit: number;
    source?: Source;
  }): Promise<Article[]> {
    if (source === "wiki") return new Wiki().search({ query, limit });
    const url =
      source === "books"
        ? "https://openlibrary.org/search.json?" +
          new URLSearchParams({
            q: query,
            limit: String(limit),
            fields: "key,title,author_name,first_publish_year",
          })
        : source === "stories"
          ? "https://hn.algolia.com/api/v1/search?" +
            new URLSearchParams({
              tags: "story",
              query,
              hitsPerPage: String(limit),
            })
          : "https://itunes.apple.com/search?" +
            new URLSearchParams({
              term: query,
              country: "JP",
              entity: source === "music" ? "song" : "podcast",
              limit: String(limit),
            });
    try {
      const r = await fetch(url, {
        headers: { "User-Agent": "AcrossWorlds/1.0 (personal desktop app)" },
        redirect: "error",
        signal: AbortSignal.timeout(8500),
      });
      if (!r.ok) throw Error();
      const data = await r.json();
      if (source === "books")
        return z
          .array(z.unknown())
          .parse(data.docs)
          .flatMap((x) => {
            const row = book.safeParse(x).data;
            return row
              ? [
                  {
                    title: row.title.slice(0, 200),
                    source,
                    url: "https://openlibrary.org" + row.key,
                    snippet:
                      [
                        row.author_name?.slice(0, 3).join(", "),
                        row.first_publish_year,
                      ]
                        .filter(Boolean)
                        .join(" · ")
                        .slice(0, 300) || "Open Library",
                  },
                ]
              : [];
          });
      if (source === "stories")
        return z
          .array(z.unknown())
          .parse(data.hits)
          .flatMap((x) => {
            const row = story.safeParse(x).data;
            return row
              ? [
                  {
                    title: row.title.slice(0, 200),
                    source,
                    url: "https://news.ycombinator.com/item?id=" + row.objectID,
                    snippet:
                      "Hacker News · " +
                      row.created_at.slice(0, 10) +
                      " · " +
                      (row.points ?? 0) +
                      " points",
                  },
                ]
              : [];
          });
      return z
        .array(z.unknown())
        .parse(data.results)
        .flatMap((x) => {
          const row = item.safeParse(x).data;
          if (
            !row ||
            !row.trackViewUrl.startsWith(
              "https://" +
                (source === "music" ? "music" : "podcasts") +
                ".apple.com/",
            )
          )
            return [];
          return [
            {
              title: row.trackName.slice(0, 200),
              source,
              url: row.trackViewUrl,
              snippet: [
                row.artistName,
                row.collectionName,
                row.primaryGenreName,
              ]
                .filter(Boolean)
                .join(" · ")
                .slice(0, 300),
            },
          ];
        });
    } catch {
      throw new ApiError(502, "SEARCH_FAILED");
    }
  }
}
