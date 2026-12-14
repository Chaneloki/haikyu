import type { Source } from "../shared/sources";

export type SearchItem = { title: string; url: string; source: Source; snippet: string };

export async function browserSearch(query: string, source: Source, limit = 5): Promise<SearchItem[]> {
  const term = query.trim().slice(0, 180);
  if (!term) throw Error("INVALID_INPUT");
  const count = Math.max(1, Math.min(10, limit));
  let endpoint: string;
  if (source === "wiki") endpoint = "https://zh.wikipedia.org/w/api.php?" + new URLSearchParams({ action: "query", generator: "search", gsrsearch: term, gsrlimit: String(count), prop: "pageprops|info", inprop: "url", format: "json", origin: "*" });
  else if (source === "books") endpoint = "https://openlibrary.org/search.json?" + new URLSearchParams({ q: term, limit: String(count), fields: "key,title,author_name,first_publish_year" });
  else if (source === "stories") endpoint = "https://hn.algolia.com/api/v1/search?" + new URLSearchParams({ tags: "story", query: term, hitsPerPage: String(count) });
  else endpoint = "https://itunes.apple.com/search?" + new URLSearchParams({ term, country: "JP", entity: source === "music" ? "song" : "podcast", limit: String(count) });
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(8500) });
  if (!response.ok) throw Error("SEARCH_FAILED");
  const data = await response.json();
  if (source === "wiki") return Object.values((data.query?.pages || {}) as Record<string, any>).flatMap((page) => page.fullurl?.startsWith("https://zh.wikipedia.org/wiki/") ? [{ title: String(page.title).slice(0, 200), url: page.fullurl, source, snippet: "中文維基百科" }] : []);
  if (source === "books") return (Array.isArray(data.docs) ? data.docs : []).flatMap((row: any) => /^\/works\/OL\d+W$/.test(row.key) && typeof row.title === "string" ? [{ title: row.title.slice(0, 200), url: "https://openlibrary.org" + row.key, source, snippet: [row.author_name?.slice(0, 3).join(", "), row.first_publish_year].filter(Boolean).join(" · ") || "Open Library" }] : []);
  if (source === "stories") return (Array.isArray(data.hits) ? data.hits : []).flatMap((row: any) => /^\d+$/.test(row.objectID) && typeof row.title === "string" ? [{ title: row.title.slice(0, 200), url: "https://news.ycombinator.com/item?id=" + row.objectID, source, snippet: "Hacker News · " + String(row.created_at || "").slice(0, 10) }] : []);
  return (Array.isArray(data.results) ? data.results : []).flatMap((row: any) => typeof row.trackName === "string" && typeof row.trackViewUrl === "string" && row.trackViewUrl.startsWith(source === "music" ? "https://music.apple.com/" : "https://podcasts.apple.com/") ? [{ title: row.trackName.slice(0, 200), url: row.trackViewUrl, source, snippet: [row.artistName, row.collectionName, row.primaryGenreName].filter(Boolean).join(" · ").slice(0, 300) }] : []);
}
