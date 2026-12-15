import type { GeminiConfig } from "../shared/gemini";
import { geminiHttpError, networkError } from "../shared/provider-error";

export async function geminiBrowserCall(key: string, config: GeminiConfig, input: unknown[], maxOutput = 1024) {
  if (!key) throw Error("GEMINI_KEY_MISSING");
  const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    signal: AbortSignal.timeout(maxOutput <= 512 ? 60000 : maxOutput > 8192 ? 600000 : 180000),
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ model: config.model, input, store: false, generation_config: { max_output_tokens: maxOutput, thinking_level: config.mode === "deep" && maxOutput > 512 ? "medium" : "low" } }),
  }).catch((error) => { throw Error(networkError(error, "GEMINI")); });
  if (!response.ok) throw Error(await geminiHttpError(response));
  const result = await response.json();
  const output = String(result.output_text || (result.steps || []).filter((step: any) => step.type === "model_output")
    .flatMap((step: any) => step.content || []).filter((part: any) => part.type === "text")
    .map((part: any) => String(part.text || "")).join("\n")).trim();
  if (result.status !== "completed" || !output) throw Error(result.status === "incomplete" ? "GEMINI_OUTPUT_LIMIT" : "GEMINI_INCOMPLETE");
  const inputTokens = Number(result.usage?.total_input_tokens || 0);
  const outputTokens = Number(result.usage?.total_output_tokens || 0) + Number(result.usage?.total_thought_tokens || 0);
  const rate = Date.now() < Date.UTC(2027, 0, 1) ? [0.75, 3.75] : [1.5, 7.5];
  const hkd = Math.ceil((inputTokens * rate[0] + outputTokens * rate[1]) * 8 / 1e6 * 10000) / 10000;
  return { text: output, model: config.model, inputTokens, outputTokens, estimatedHKD: hkd };
}
