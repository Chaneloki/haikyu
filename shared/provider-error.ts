// Expose stable failure categories without returning provider response bodies or keys.
export async function geminiHttpError(response: Response): Promise<string> {
  if (response.status === 400) {
    const body = await response.json().catch(() => ({}));
    const message = String(body?.error?.message || "");
    return /user location is not supported/i.test(message)
      ? "GEMINI_REGION_UNAVAILABLE"
      : "GEMINI_INVALID_REQUEST";
  }
  return ({
    401: "INVALID_KEY",
    402: "GEMINI_NO_CREDIT",
    403: "GEMINI_ACCESS_DENIED",
    404: "GEMINI_VIDEO_UNAVAILABLE",
    429: "GEMINI_RATE_LIMIT",
  } as Record<number, string>)[response.status] ||
    (response.status >= 500 ? "GEMINI_TEMPORARY" : "GEMINI_FAILURE");
}

export function networkError(error: unknown, prefix: string): string {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
    ? prefix + "_TIMEOUT"
    : prefix + "_NETWORK";
}

export function unbilledGeminiRejection(code: string): boolean {
  return [
    "GEMINI_REGION_UNAVAILABLE", "GEMINI_INVALID_REQUEST", "INVALID_KEY",
    "GEMINI_NO_CREDIT", "GEMINI_ACCESS_DENIED", "GEMINI_VIDEO_UNAVAILABLE",
    "GEMINI_RATE_LIMIT",
  ].includes(code);
}

export const providerMessage: Record<string, string> = {
  GEMINI_REGION_UNAVAILABLE: "Google Gemini Developer API 拒絕目前網絡出口所在地；呢個地區目前唔支援。請檢查官方可用地區，或使用其他已接入服務。",
  GEMINI_RATE_LIMIT: "Gemini 回傳 429（額度或請求頻率限制）。已停止自動重試，請喺 Google AI Studio 查看限額。",
  GEMINI_NO_CREDIT: "Gemini 回傳 402，預付額度可能已用完。",
  GEMINI_TIMEOUT: "Gemini 請求逾時；可稍後手動重試。",
  GEMINI_NETWORK: "無法連接 Gemini；請檢查裝置網絡。",
  GEMINI_TEMPORARY: "Gemini 服務暫時失敗，已停止自動重試。",
  GEMINI_INCOMPLETE: "Gemini 未完成回覆。",
  GEMINI_FORMAT: "Gemini 回覆格式無法解析。",
  GEMINI_OUTPUT_LIMIT: "Gemini 輸出長度不足，未能完成逐字稿。",
  FISH_INVALID_KEY: "Fish API Key 無效。",
  FISH_NO_CREDIT: "Fish 帳戶額度不足。",
  FISH_RATE_LIMIT: "Fish 請求過密，請稍後再試。",
  FISH_TIMEOUT: "Fish 語音服務逾時。",
  FISH_NETWORK: "無法連接 Fish 語音服務。",
  FISH_NO_SPEECH: "錄音未辨認到說話，請再講一次。",
  DEEPSEEK_NO_CREDIT: "DeepSeek 帳戶額度不足。",
  DEEPSEEK_RATE_LIMIT: "DeepSeek 請求過密，請稍後再試。",
  DEEPSEEK_OVERLOADED: "DeepSeek 服務正繁忙，請稍後再試。",
  DEEPSEEK_TIMEOUT: "DeepSeek 請求逾時。",
  DEEPSEEK_NETWORK: "無法連接 DeepSeek。",
  DEEPSEEK_SERVER_ERROR: "DeepSeek 服務暫時失敗。",
  DEEPSEEK_FORMAT: "DeepSeek 回覆格式無法解析。",
  PROVIDER_BUSY: "聊天服務回傳 429，請稍後再試。",
  PROVIDER_OVERLOADED: "聊天服務暫時繁忙，請稍後再試。",
  PROVIDER_TIMEOUT: "聊天服務請求逾時。",
  PROVIDER_NETWORK: "無法連接聊天服務。",
  INVALID_KEY: "API Key 無效。",
};
