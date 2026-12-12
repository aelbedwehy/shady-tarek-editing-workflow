#!/usr/bin/env bash
# Add a Shady Tarek preset to a HyperFrames project.
# Usage: bash styles/shady-tarek/presets/add.sh <preset> <project-dir> <id> <start> <duration> [z-index]
# Copies presets/<preset>.html → <project>/compositions/<id>.html with every __ID__ set to <id> and the
# canvas size read from the project's index.html, then prints the host line to paste into index.html.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
p="${1:?preset}"; dir="${2:?project}"; id="${3:?id}"; start="${4:?start}"; dur="${5:?duration}"; z="${6:-5}"
src="$here/$p.html"; [ -f "$src" ] || { echo "✗ no preset $p (have: $(ls "$here"/*.html | xargs -n1 basename | sed 's/.html//' | tr '\n' ' '))"; exit 1; }
[[ "$id" =~ ^[a-z][a-z0-9-]*$ ]] || { echo "✗ id must be lowercase letters, digits, dashes"; exit 1; }
w=$(grep -o 'data-width="[0-9]*"' "$dir/index.html" | head -1 | grep -o '[0-9]*'); h=$(grep -o 'data-height="[0-9]*"' "$dir/index.html" | head -1 | grep -o '[0-9]*')
mkdir -p "$dir/compositions"; [ -e "$dir/compositions/$id.html" ] && { echo "✗ compositions/$id.html exists"; exit 1; }
sed -e "s/__ID__/$id/g" -e "s/__W__/$w/g" -e "s/__H__/$h/g" "$src" > "$dir/compositions/$id.html"
echo "✓ compositions/$id.html ($p, ${w}x${h})"
echo "  host: <div id=\"$id\" data-composition-id=\"$id\" data-composition-src=\"compositions/$id.html\" class=\"clip\" data-start=\"$start\" data-duration=\"$dur\" data-track-index=\"5\" data-track-kind=\"graphics\" data-width=\"$w\" data-height=\"$h\" style=\"z-index:$z\"></div>"
