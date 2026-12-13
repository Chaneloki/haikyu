import { z } from "zod";
import { ApiError } from "./gateway.ts";

export async function searchYouTubeMusic(
  query: string,
  key: string,
  transport = fetch,
) {
  const url = new URL("https://youtube.googleapis.com/youtube/v3/search");
  url.search = new URLSearchParams({
    part: "snippet",
    type: "video",
    q: query,
    maxResults: "8",
    videoEmbeddable: "true",
    videoCategoryId: "10",
  }).toString();
  try {
    const r = await transport(url, {
      headers: { "X-Goog-Api-Key": key },
      signal: AbortSignal.timeout(8000),
      redirect: "error",
    });
    if (!r.ok) throw Error();
    const data = z
      .object({
        items: z.array(
          z.object({
            id: z.object({ videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/) }),
            snippet: z.object({ title: z.string(), channelTitle: z.string() }),
          }),
        ),
      })
      .parse(await r.json());
    return data.items.map(({ id, snippet }) => ({
      title: snippet.title,
      url: "https://www.youtube.com/watch?v=" + id.videoId,
      snippet: snippet.channelTitle,
    }));
  } catch {
    throw new ApiError(502, "SEARCH_FAILED");
  }
}
