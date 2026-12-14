export type Cue = {
  start: number;
  end: number;
  text: string;
  translation?: string;
  speaker?: string;
  source: "imported" | "gemini";
  uncertain?: boolean;
};
export type Interval = { start: number; end: number };

// Pick only a continuous interval the user actually played. Completed analysis
// ends are used as a cursor, so a timer never sends the same clip repeatedly.
export function nextAnalysisClip(intervals: Interval[], analyzedEnd: number, position: number, maxSeconds: number, minSeconds: number): Interval | null {
  const range = intervals.findLast((part) => part.start <= position && part.end >= position - 1);
  if (!range) return null;
  const end = Math.min(position, range.end);
  const start = Math.max(range.start, end - maxSeconds, analyzedEnd >= range.start && analyzedEnd <= end ? analyzedEnd : end - maxSeconds);
  return end - start >= minSeconds ? { start, end } : null;
}

const stamp = (value: string) => {
  const parts = value.replace(",", ".").split(":").map(Number);
  if (parts.length < 2 || parts.length > 3 || parts.some((x) => !Number.isFinite(x))) return NaN;
  return parts.reduce((seconds, x) => seconds * 60 + x, 0);
};

export function parseTimedText(input: string, source: Cue["source"] = "imported"): Cue[] {
  const text = input.replace(/^\uFEFF/, "").replace(/\r/g, "");
  const cues: Cue[] = [];
  if (/^\s*\[\d{1,2}:\d{2}/m.test(text)) {
    const lines = [...text.matchAll(/^\[(\d{1,2}:\d{2}(?:\.\d{1,3})?)\](.+)$/gm)];
    for (let i = 0; i < lines.length; i++) {
      const start = stamp(lines[i][1]);
      const end = i + 1 < lines.length ? stamp(lines[i + 1][1]) : start + 5;
      if (Number.isFinite(start) && end > start) cues.push({ start, end, text: lines[i][2].trim(), source });
    }
    return cues;
  }
  for (const block of text.split(/\n\s*\n/)) {
    const match = block.match(/(\d{1,2}:\d{2}:\d{2}[.,]\d{1,3}|\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[.,]\d{1,3}|\d{1,2}:\d{2}[.,]\d{1,3})/);
    if (!match) continue;
    const start = stamp(match[1]), end = stamp(match[2]);
    const words = block.slice(block.indexOf(match[0]) + match[0].length).trim().split("\n").map((line) => line.replace(/<[^>]+>/g, "").trim()).filter(Boolean).join(" ");
    if (Number.isFinite(start) && end > start && words) cues.push({ start, end, text: words, source });
  }
  return cues.sort((a, b) => a.start - b.start);
}

export function addWatched(intervals: Interval[], previous: number, next: number, playing: boolean): Interval[] {
  if (!playing || !Number.isFinite(previous) || !Number.isFinite(next) || previous < 0 || next <= previous || next - previous > 3) return intervals;
  const all = [...intervals, { start: previous, end: next }].sort((a, b) => a.start - b.start);
  const merged: Interval[] = [];
  for (const part of all) {
    const last = merged.at(-1);
    if (last && part.start <= last.end + 0.25) last.end = Math.max(last.end, part.end);
    else merged.push({ ...part });
  }
  return merged;
}

export const watched = (cue: Cue, intervals: Interval[]) =>
  intervals.some((range) => range.start <= cue.start + 0.5 && range.end >= cue.end - 0.5);

export function contextAt(cues: Cue[], intervals: Interval[], seconds: number, minutes = 3) {
  const visible = cues.filter((cue) => cue.end <= seconds + 0.5 && watched(cue, intervals));
  return {
    current: visible.filter((cue) => cue.start <= seconds && cue.end >= seconds),
    recent: visible.filter((cue) => cue.end >= seconds - minutes * 60).slice(-40),
    available: visible.length > 0,
  };
}
