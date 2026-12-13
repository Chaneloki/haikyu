#!/bin/sh
set -eu
for cmd in whisper-cli ffmpeg say shasum curl; do
  command -v "$cmd" >/dev/null || { echo "需要 $cmd，macOS 可用 brew install whisper-cpp ffmpeg"; exit 1; }
done
mkdir -p data/models
file=data/models/ggml-small-q5_1.bin
verify() {
  printf '%s  %s\n' ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb "$1" | shasum -a 256 -c -
}
if [ -f "$file" ]; then verify "$file"; exit; fi
tmp=$(mktemp "$file.XXXXXX")
trap 'rm -f "$tmp"' EXIT
curl -fsSL --retry 2 -o "$tmp" https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin
verify "$tmp"
mv -n "$tmp" "$file"
