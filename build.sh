#!/usr/bin/env bash
# Packages TubeTool for the Chrome Web Store (.zip) and Firefox AMO (.xpi).
#
# Usage:
#   ./build.sh            # builds both
#   ./build.sh chrome      # builds dist/TubeTool-chrome.zip only
#   ./build.sh firefox     # builds dist/TubeTool-firefox.xpi only
#   ./build.sh -h|--help   # shows this help
#
# Each target gets its own staging directory so the right manifest
# (manifest.chrome.json is plain MV3; manifest.firefox.json adds
# browser_specific_settings.gecko for AMO) ends up renamed to manifest.json
# at the archive root, and COPYFILE_DISABLE avoids macOS's AppleDouble
# (__MACOSX/, ._*) files leaking into the package.

set -euo pipefail
cd "$(dirname "$0")"

usage() {
  sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'
}

TARGET="${1:-all}"

case "$TARGET" in
  -h|--help)
    usage
    exit 0
    ;;
esac

DIST="dist"
SOURCES=(content.js content.css icons)

rm -rf "$DIST"
mkdir -p "$DIST"

build_target() {
  local name="$1" manifest="$2" outfile="$3"
  local stage
  stage="$(mktemp -d)"

  cp -r "${SOURCES[@]}" "$stage/"
  cp "$manifest" "$stage/manifest.json"

  rm -f "$DIST/$outfile"
  (
    cd "$stage"
    COPYFILE_DISABLE=1 zip -r -X "$OLDPWD/$DIST/$outfile" . -x ".*"
  )
  rm -rf "$stage"
  echo "Built $DIST/$outfile"
}

case "$TARGET" in
  chrome)
    build_target chrome manifest.chrome.json TubeTool-chrome.zip
    ;;
  firefox)
    build_target firefox manifest.firefox.json TubeTool-firefox.xpi
    ;;
  all)
    build_target chrome manifest.chrome.json TubeTool-chrome.zip
    build_target firefox manifest.firefox.json TubeTool-firefox.xpi
    ;;
  *)
    echo "Unknown target: $TARGET (expected chrome, firefox, all, or -h)" >&2
    exit 1
    ;;
esac
