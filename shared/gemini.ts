export const geminiFeatures = {
  chat: "日常文字聊天",
  image: "圖片理解",
  youtube: "YouTube 影片內容理解",
  upload: "上傳影片內容理解",
  frames: "影片畫面及場景分析",
  audio: "影片音訊理解",
  transcript: "自動生成影片逐字稿",
  music: "歌曲及音樂理解",
  lyrics: "自動生成歌曲時間標記內容",
  screen: "即時畫面感知",
  plot: "共同觀影劇情摘要",
  memory: "長期記憶整理",
  social: "朋友圈內容生成",
} as const;
export type GeminiFeature = keyof typeof geminiFeatures;
export const geminiImplemented: GeminiFeature[] = ["youtube", "transcript", "frames", "audio", "plot", "music", "lyrics"];
export type GeminiConfig = {
  model: "gemini-3.8-flash" | "gemini-3.6-flash";
  fallback: "none" | "gemini-3.8-flash" | "gemini-3.6-flash";
  mode: "economy" | "smart" | "deep";
  enabled: Record<GeminiFeature, boolean>;
  dailyHKD: number;
  monthlyHKD: number;
};
export function defaultGeminiConfig(): GeminiConfig {
  return {
    model: "gemini-3.8-flash", fallback: "none", mode: "economy",
    enabled: Object.fromEntries(Object.keys(geminiFeatures).map((key) => [key, false])) as GeminiConfig["enabled"],
    dailyHKD: 3, monthlyHKD: 30,
  };
}
