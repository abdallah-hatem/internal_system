#!/bin/sh
# Start this isolated mockup at http://127.0.0.1:3188/store/
set -eu
cd "$(dirname "$0")"
root=$(cd ../../../.. && pwd)
preview=$(mktemp -d)
ln -s "$PWD" "$preview/store"
ln -s "$root/apps/site/src/fonts" "$preview/fonts"
ln -s "$root/apps/site/public/images/hero-headset.png" "$preview/headset.png"
for ext in js css; do
  curl -fsSL "https://unpkg.com/leaflet@1.9.4/dist/leaflet.$ext" -o "$preview/leaflet.$ext"
done
exec python3 -m http.server 3188 --directory "$preview" --bind 127.0.0.1
