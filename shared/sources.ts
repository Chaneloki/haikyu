export const labels = {
  wiki: "中文維基百科",
  music: "Apple Music",
  podcast: "Apple Podcasts",
  books: "Open Library",
  stories: "Hacker News",
} as const;
export type Source = keyof typeof labels;
