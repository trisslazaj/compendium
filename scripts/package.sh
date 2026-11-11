#!/bin/sh
# Builds the release app and zips it for sharing:
#   artifacts/Compendium-<version>-macos-arm64.zip   (artifacts/ is git-ignored)
# then prints the path, its SHA-256, and the one step someone who downloads it has to take, because
# the app isn't signed or notarized.
#
#   ./hutch run package      (or: sh scripts/package.sh)
#
# The build replaces build/stable-macos-arm64/Compendium.app, so quit that copy first if it's running.
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

APP="build/stable-macos-arm64/Compendium.app"

fail() { printf 'package: %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] && [ "$(uname -m)" = "arm64" ] || fail "this builds the macOS Apple Silicon app, so it has to run on one"

# 1. The release build (the same as ./hutch run build).
./hutch run build

[ -d "$APP" ] || fail "the build didn't produce $APP"

# 2. The version the app itself reports, from the bundle that was just built.
VERSION="$(/usr/libexec/PlistBuddy -c "Print CFBundleVersion" "$APP/Contents/Info.plist" 2>/dev/null)" || fail "couldn't read the version from $APP"
[ -n "$VERSION" ] || fail "the app has no version in its Info.plist"

# 3. The ZIP. ditto keeps the bundle's symlinks, permissions and extended attributes, like Finder's
#    Compress; --keepParent puts Compendium.app itself at the top of the archive.
mkdir -p artifacts
ZIP="artifacts/Compendium-$VERSION-macos-arm64.zip"
rm -f "$ZIP"
ditto -c -k --keepParent "$APP" "$ZIP"

SHA="$(shasum -a 256 "$ZIP" | cut -d ' ' -f 1)"

printf '\n%s\n' "$ROOT/$ZIP"
printf 'SHA-256  %s\n\n' "$SHA"
cat <<'EOF'
This build isn't signed or notarized, so macOS blocks it the first time. Whoever downloads it:
  1. Unzips it and moves Compendium.app to /Applications.
  2. Runs this once in Terminal:
       xattr -dr com.apple.quarantine /Applications/Compendium.app
  3. Opens Compendium as usual. (If macOS offers it, System Settings → Privacy & Security →
     Open Anyway does the same as step 2.)
EOF
