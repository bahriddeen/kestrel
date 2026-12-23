#!/bin/sh
# macOS: double-click this file.
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Install Node.js 22.12 or newer from https://nodejs.org first."; read -r _; exit 1; }
exec node tools/launch.mjs
