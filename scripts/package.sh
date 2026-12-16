#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p dist
stage=$(mktemp -d "${TMPDIR:-/tmp}/editing-release.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
dest="$stage/shady-tarek-editing-workflow"
files=(
  AGENTS.md CLAUDE.md README.md START.md CONTRIBUTING.md LICENSE .gitignore
  setup.sh setup.cmd setup.ps1 scripts/{setup,progress,update,upgrade-folder}.mjs
  scripts/color/{cli,media,look,scenes,shady}.mjs docs/{color,update}.md
  docs/director.md styles/shady-tarek/{STYLE.md,COLOR.md,frame.md,dark.json,shady-tarek.css}
  styles/shady-tarek/color/{gym-close,gym-wide,gym-hood,home-kitchen,home-kitchen-2,night-backlit}.json
  styles/shady-tarek/fonts/{Anton-Regular.ttf,ArefRuqaa-Bold.ttf,Tinos-Bold.ttf,OFL-anton.txt,OFL-arefruqaa.txt,LICENSE-tinos.txt}
  styles/shady-tarek/presets/{add.sh,coach-{bullets,flash,label,pip,stat,term,typeon}.html,hush-{constellation,dim,frame,ring,stack}.html}
  .claude-plugin/{README.md,plugin.json,marketplace.json}
  references/{README.md,manifest.json,icons/LICENSE}
  skills/{editing-workflow,setup-workflow,download-video}/SKILL.md
  skills/editing-workflow/references/preview-and-media.md
  skills/download-video/{download.mjs,download.sh}
)
for icon in $(node -p 'require("./references/manifest.json").icons.files.join(" ")'); do
  [[ "$icon" =~ ^[a-z0-9-]+$ ]] || exit 1
  files+=("references/icons/$icon.svg")
done
for file in "${files[@]}"; do
  [[ -f "$file" && ! -L "$file" ]] || { echo "Missing or unsafe: $file" >&2; exit 1; }
  mkdir -p "$dest/$(dirname "$file")"
  cp "$file" "$dest/$file"
done
for client in .agents .claude; do
  for skill in editing-workflow setup-workflow download-video; do
    mkdir -p "$dest/$client/skills/$skill"
    sed 's#](../../#](../../../#g' "$dest/skills/$skill/SKILL.md" > "$dest/$client/skills/$skill/SKILL.md"
  done
  cp -R "$dest/skills/editing-workflow/references" "$dest/$client/skills/editing-workflow/"
done
(cd "$stage" && zip -q -r release.zip shady-tarek-editing-workflow)
mv "$stage/release.zip" dist/shady-tarek-editing-workflow.zip
echo 'dist/shady-tarek-editing-workflow.zip'
