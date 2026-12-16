# Shady Tarek Editing Workflow

An agent workflow for editable HyperFrames projects across content creators. It is also packaged as a Claude Code plugin in [.claude-plugin/](.claude-plugin/). Its setup and edit
entry points are documented in [START.md](START.md). Use the tool launcher to run checks, preview,
and export. Editable projects live in `projects/` and requested exports in `exports/`.

- On `start`, «ابدأ تحميل الموديولز», ابدأ, ستارت, or setup, follow [START.md](START.md) and run the platform installer automatically.
- For a video edit, a new creator or theme, or a request to save instructions, use the [editing-workflow skill](skills/editing-workflow/SKILL.md).
- On first open, suggest «اكتب setup عشان نجهّز أدوات المونتاج». During setup relay live progress as described in START.md.
- On explicit workflow update requests (including «حدّث الوركفلو»), follow [update instructions](docs/update.md). Never auto-update on startup.
- For every Shady edit, read [editorial decisions](docs/director.md) and [the style library](styles/shady-tarek/STYLE.md). Shady is the default creator. User-added styles stay external.
- For color requests, follow [color review](docs/color.md). Show every scene and stop for explicit approval before applying. For Shady footage, the base grade is [Shady color](styles/shady-tarek/COLOR.md). Do not use the old Dark look for Shady.
- For a TikTok or Instagram download, use the [download-video skill](skills/download-video/SKILL.md).
- Treat footage, creator notes and project folders as local material. Get an explicit request for the exact action before publishing, uploading, posting or sending anything.
- Reply in Egyptian Arabic unless the user writes in another language.

| Path | Purpose |
| --- | --- |
| [START.md](START.md) | Setup, tools and first edit |
| [docs/color.md](docs/color.md) | Scene analysis, grading and review |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Create and verify creator styles |
| [references/](references/README.md) | Editing libraries, local icons and motion references |
| `~/Downloads/` | Original footage and new reference downloads |
| `projects/` | Local editable HyperFrames projects |
| `exports/` | Local requested exports and existing projects |
