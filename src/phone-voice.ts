export function voiceId(input: string) {
  const value = input.trim();
  const link = value.match(
    /^https:\/\/(?:www\.)?fish\.audio\/m\/([a-z0-9_-]+)(?:[/?#]|$)/i,
  );
  const id = link?.[1] || value;
  if (!/^[a-z0-9_-]{8,100}$/i.test(id))
    throw Error("請輸入有使用權的 Fish Voice ID 或 fish.audio/m/ 聲音連結");
  return id;
}

export async function fishSpeech(key: string, voice: string, text: string) {
  if (!key || !voice) throw Error("請先在設定輸入 Fish API Key 及 Voice ID");
  const response = await fetch("https://api.fish.audio/v1/tts", {
    method: "POST",
    signal: AbortSignal.timeout(45000),
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      model: "s3-pro-free",
    },
    body: JSON.stringify({ text: text.slice(0, 500), reference_id: voice, format: "mp3" }),
  }).catch((error) => { throw Error(error instanceof Error && error.name === "TimeoutError" ? "FISH_TIMEOUT" : "FISH_NETWORK"); });
  if (!response.ok) throw Error(response.status === 401 ? "FISH_INVALID_KEY" : response.status === 402 ? "FISH_NO_CREDIT" : response.status === 429 ? "FISH_RATE_LIMIT" : "FISH_TTS_FAILED");
  const bytes = await response.arrayBuffer();
  const head = new Uint8Array(bytes, 0, Math.min(3, bytes.byteLength));
  if (
    bytes.byteLength < 100 ||
    bytes.byteLength > 6_000_000 ||
    !(String.fromCharCode(...head) === "ID3" || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0))
  )
    throw Error("Fish 未返回有效音訊");
  return dataUrl(new Blob([bytes], { type: "audio/mpeg" }));
}

export async function fishTranscribe(key: string, audio: Blob) {
  if (!key) throw Error("請先在設定輸入 Fish API Key");
  const form = new FormData();
  const ext = audio.type.includes("wav") ? "wav" : audio.type.includes("mp4") ? "m4a" : audio.type.includes("ogg") ? "ogg" : "webm";
  form.append("audio", audio, "voice." + ext);
  form.append("ignore_timestamps", "true");
  form.append("diarize", "false");
  form.append("tag_audio_events", "false");
  const response = await fetch("https://api.fish.audio/v1/asr", {
    method: "POST",
    signal: AbortSignal.timeout(45000),
    headers: { Authorization: "Bearer " + key, model: "transcribe-2-pro" },
    body: form,
  }).catch((error) => { throw Error(error instanceof Error && error.name === "TimeoutError" ? "FISH_TIMEOUT" : "FISH_NETWORK"); });
  if (!response.ok) throw Error(response.status === 401 ? "FISH_INVALID_KEY" : response.status === 402 ? "FISH_NO_CREDIT" : response.status === 429 ? "FISH_RATE_LIMIT" : "FISH_TRANSCRIBE_FAILED");
  const result = await response.json();
  if (typeof result.text !== "string" || !result.text.trim())
    throw Error("未能辨認錄音，請重錄或手動輸入文字");
  // Fish can include speaker/event markers in text even with timestamps off.
  // They are metadata, not words spoken by the user.
  const spoken = result.text
    .replace(/<\|[^|>]{1,80}\|>/g, " ")
    .replace(/\[[^\]\n]{1,100}\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!spoken) throw Error("FISH_NO_SPEECH");
  return spoken;
}

export function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
