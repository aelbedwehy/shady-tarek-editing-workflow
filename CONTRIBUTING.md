# Add a creator or theme

All paths here are relative to the **external** `presets` directory reported by `--paths`.
It defaults to a sibling `creator-editing-presets/`; set `EDITING_PRESETS_HOME` to an absolute
directory to override it. No repository or download is required. Create folders only on save.

Use `modules/<creator-slug>/MODULE.md` for the display name, aliases, default theme, language,
and shared editing or brand rules. Use lowercase, hyphenated slugs. If a creator already has a
module, add or revise the named theme inside it.

## Write a theme

Create `modules/<creator-slug>/themes/<theme-slug>.md`. Include the decisions the user supplied
and link to their references. Omit unspecified fields until the project or creator provides them.

```markdown
# Theme name

- Use cases and reference timestamps
- Palette and contrast
- Typeface, weights, sizes, line spacing and Arabic direction if applicable
- Caption line breaks, emphasis, placement and safe areas
- Layer order from front to back
- Cut rhythm, transitions and motion
- Dialogue, music and sound effects
- Relative links to CSS, fonts, icons, lower thirds and other assets
```

Store reusable assets under the creator's `assets/` folder. Keep fonts and their licenses together.
Use stable relative links. When adapting HyperFrames blocks, record the registry item name and
capture the changes that make it fit the theme. Keep footage, exports and project files in their
local locations.

Update the default theme link in `MODULE.md` when adding the first theme or changing the default
on request. Add new discoverable modules to the external `modules/README.md`. Requests to save
a style update the local module. Publish a module update when the user asks for that action.

## Verify the style

1. Read the creator module and the theme together. Verify the default link and asset paths.
2. Apply the theme to a short editable HyperFrames project. Check captions, font load, layer order,
   contrast and safe areas at the affected timestamps. Keep evidence in the local project.
3. Hand back the theme path and the editable preview when the request includes a video edit.

For reusable color looks see [color review](docs/color.md).

## Build a clean distribution

On the maintainer's Mac run `bash scripts/package.sh` with Node and `zip` available. It builds
`dist/shady-tarek-editing-workflow.zip` from an explicit file list in a fresh staging directory.
Distribute only the resulting archive, never the workspace, its Git history or its sibling library.
