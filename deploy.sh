#!/bin/bash
set -e

# Build the frontend and publish only the bundle into dragonpilot.
# The Python backend lives in dragonpilot and is never written from here.
DRAGONPILOT_DIR="${DRAGONPILOT:-$HOME/dragonpilot}"
DASHY_DIR="$DRAGONPILOT_DIR/dragonpilot/dashy"
DEST="$DASHY_DIR/web/dist"

if [ ! -d "$DASHY_DIR" ]; then
  echo "error: $DASHY_DIR does not exist - DRAGONPILOT points at the wrong checkout" >&2
  exit 1
fi

bun run build
rm -rf "$DEST"
mkdir -p "$DEST"
cp -r dist/. "$DEST/"

BRANCH="$(git -C "$DRAGONPILOT_DIR" rev-parse --abbrev-ref HEAD 2>/dev/null || echo "unknown (not a git tree)")"
echo "deployed $(du -sh dist | cut -f1) to $DEST"
echo "destination checkout is on branch: $BRANCH"
