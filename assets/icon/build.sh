#!/usr/bin/env bash
# Renders the icon SVGs and rebuilds AppIcon.iconset, which electrobun.config.ts points at.
# Run after editing icon.svg or icon-small.svg:  assets/icon/build.sh
#
# Needs Google Chrome (headless, renders the SVG exactly like a browser),
# ImageMagick's `magick` (resizing) and `iconutil` (Command Line Tools, to check the set).
set -euo pipefail
cd "$(dirname "$0")"

CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

render() { # svg -> 1024 px transparent PNG
	"$CHROME" --headless=new --disable-gpu --hide-scrollbars \
		--default-background-color=00000000 --window-size=1024,1024 \
		--screenshot="$2" "file://$PWD/$1" >/dev/null 2>&1
}
render icon.svg "$tmp/big.png"
render icon-small.svg "$tmp/small.png"

rm -rf AppIcon.iconset && mkdir AppIcon.iconset
out() { # source px name
	magick "$tmp/$1.png" -filter Lanczos -resize "$2x$2" "AppIcon.iconset/$3"
}
# 16 and 32 px use the hand-tuned small art; everything from 64 px up uses the full icon.
out small 16 icon_16x16.png
out small 32 icon_16x16@2x.png
out small 32 icon_32x32.png
out big 64 icon_32x32@2x.png
out big 128 icon_128x128.png
out big 256 icon_128x128@2x.png
out big 256 icon_256x256.png
out big 512 icon_256x256@2x.png
out big 512 icon_512x512.png
cp "$tmp/big.png" AppIcon.iconset/icon_512x512@2x.png
cp "$tmp/big.png" icon-1024.png

iconutil -c icns AppIcon.iconset -o "$tmp/check.icns" # fails if the set is malformed
echo "AppIcon.iconset rebuilt"
