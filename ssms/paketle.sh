#!/usr/bin/env bash
# SSMS paketi: bash ssms/paketle.sh <çıktı.zip>. Windows için resmi (OpenJS imzalı) node.exe nodejs.org'dan alınır,
# yayımlanan SHA256 özetiyle doğrulanır; özet tutmazsa paket çıkmaz.
set -euo pipefail
CIKTI="$(realpath -m "$1")"; K="$(cd "$(dirname "$0")" && pwd)"; NODE=v24.24.0
G="$(mktemp -d)"; trap 'rm -rf "$G"' EXIT
Z="node-$NODE-win-x64.zip"
curl -fsSL --retry 3 -o "$G/$Z" "https://nodejs.org/dist/$NODE/$Z"
curl -fsSL --retry 3 -o "$G/ozet" "https://nodejs.org/dist/$NODE/SHASUMS256.txt"
(cd "$G" && grep "  $Z\$" ozet | sha256sum -c -)
unzip -q -j "$G/$Z" "${Z%.zip}/node.exe" "${Z%.zip}/LICENSE" -d "$G/node" # yıldızla alınmaz: npm klasöründe başka LICENSE dosyaları var
(cd "$K" && npm ci --silent && node build.mjs --node "$G/node/node.exe")
cp "$G/node/LICENSE" "$K/dist/NODE-LICENSE.txt"
mkdir -p "$G/p"; cp -r "$K/dist" "$G/p/query-map-ssms"
rm -f "$CIKTI"; (cd "$G/p" && zip -9qr "$CIKTI" query-map-ssms)
ls -l "$CIKTI"
