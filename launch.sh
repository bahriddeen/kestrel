#!/bin/sh
# Linux: ./launch.sh
cd "$(dirname "$0")" || exit 1
exec node tools/launch.mjs
