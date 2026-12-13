export type Kind = "music" | "video";
export type Item = {
  id: string;
  kind: Kind;
  title: string;
  url: string;
  mode: "youtube" | "direct" | "upload" | "external";
  video: string;
  playlist: string;
  actor: string;
  created: number;
  saved: number;
  seconds: number;
  track: number;
  played: number | null;
};
export type Note = {
  id: string;
  item: string;
  actor: string;
  content: string;
  translation: string;
  seconds: number;
  track: number;
  created: number;
};
export type Library = {
  items: Item[];
  notes: Note[];
  history: { item: string; created: number; seconds: number; track: number }[];
};
export interface MediaAdapter {
  matches(url: URL): boolean;
  resolve(url: URL): Pick<Item, "mode" | "video" | "playlist">;
}
const youtube: MediaAdapter = {
  matches: (u) =>
    [
      "www.youtube.com",
      "m.youtube.com",
      "youtube.com",
      "youtu.be",
      "music.youtube.com",
    ].includes(u.hostname),
  resolve(u) {
    const [path, id] = u.pathname.slice(1).split("/");
    const vid =
      u.hostname === "youtu.be"
        ? path
        : path === "watch"
          ? u.searchParams.get("v")
          : ["shorts", "embed", "live"].includes(path)
            ? id
            : null;
    const video = vid && /^[A-Za-z0-9_-]{11}$/.test(vid) ? vid : "";
    const list = u.searchParams.get("list");
    const playlist =
      !video && list && /^[A-Za-z0-9_-]{2,100}$/.test(list) ? list : "";
    return {
      mode: video || playlist ? "youtube" : "external",
      video,
      playlist,
    };
  },
};
const direct: MediaAdapter = {
  matches: (u) =>
    u.protocol === "https:" &&
    /\.(mp4|mov|webm|m4v|mp3|m4a|ogg|wav)$/i.test(u.pathname),
  resolve: () => ({ mode: "direct", video: "", playlist: "" }),
};
export function resolveMedia(raw: string) {
  const u = new URL(raw);
  if (!["https:", "http:"].includes(u.protocol) || u.username || u.password)
    throw Error("INVALID_URL");
  return (
    [youtube, direct].find((a) => a.matches(u))?.resolve(u) ?? {
      mode: "external" as const,
      video: "",
      playlist: "",
    }
  );
}
