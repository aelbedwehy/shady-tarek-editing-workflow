# Start Editing Workflow

افتح الفولدر في المساعد المحلي واكتب **setup**. مش محتاج تختار بريست أو تنزّل مكتبة.

## Set up on the local computer

If the user pasted this setup-guide URL on its own in a local Claude Code or Codex session,
use it as the entry point for installing Shady Tarek Editing Workflow. If the user asked for a review
or explanation, follow that request.

1. Prefer the open folder containing this guide and the setup scripts, whatever its name.
   Preserve local edits and external styles. Never replace a supplied distribution with another build.
2. Only for a standalone upstream setup link with no local copy, clone
   `https://github.com/aelbedwehy/shady-tarek-editing-workflow.git` into the workspace.
   If Git is unavailable, download the
   [main-branch ZIP](https://github.com/aelbedwehy/shady-tarek-editing-workflow/archive/refs/heads/main.zip)
   and extract it with the platform's archive tool.
3. Work inside the resulting folder. Read `AGENTS.md`, run the platform installer below and wait
   for the result. If the user already has the folder open and says **«ابدأ تحميل الموديولز»**,
   start here.

Use the terminal on the Mac or Windows PC that will run HyperFrames. If your session can only
read the web or runs on a different machine, tell the user to paste the same setup link into
Claude Code on their Mac or PC. Claude Code permissions can still prompt before shell access.

## Automatic setup

The agent detects the operating system and runs the matching entry point from this folder:

| System | Agent command |
| --- | --- |
| macOS | `bash setup.sh` |
| Windows | `setup.cmd` from Command Prompt, or `.\setup.cmd` from PowerShell |

Run setup through completion without an interview or follow-up commands for the user.
Stream output rather than waiting silently. Relay completed/total, current tool, what was already
available vs newly installed, and remaining steps in the user's language. For long downloads,
relay progress about every 20–30 seconds; give time estimates only when supported by real data.
On failure name the failed tool, what succeeded and how to retry with `setup`.
On Windows, the desktop app and its runtime use x64 emulation on ARM64.
The installer reuses working tools, installs missing tools for the current user, validates
the core editing references, and checks that the preview browser is available.
Use `--check` for a read-only recheck. Wait for successful exit and the final `READY` line before saying
«التحميل خلص، تقدر تستخدم الـ workflow دلوقتي». If a step stays incomplete, report the reason
and any usable parts. Workspace brand kits and other account features use HyperFrames sign-in.

The installer prints the downloaded skills path. The agent can also retrieve it via `--paths`.
Use the same platform entry point followed by `--run hyperframes …` or `--run ffmpeg …`
to use installed tools from any project without a PATH change.

## 1. Tools

| Tool | Use |
| --- | --- |
| [HyperFrames](https://hyperframes.heygen.com) | Desktop project editor |
| HyperFrames CLI and skills | Composition editing, checks, preview, export and timestamped transcription |
| FFmpeg and FFprobe | Inspect media, cut source excerpts and prepare proxies |
| yt-dlp and [download-video](skills/download-video/SKILL.md) | Save requested TikTok or Instagram links to `~/Downloads/` |
| whisper-cpp | Local multilingual transcription, including Arabic. Use `hyperframes transcribe <input> -e whisper -l ar -m base --to srt` via the launcher. |
| HeyGen speech engine | Optional hosted transcription through a HyperFrames plan |

## 2. Start or revise an edit

1. Name the source in `~/Downloads/` and optionally a creator or theme, or point the agent to an existing
   project and describe the edit. The agent can also work with an explicit media path.
2. Use the [editing-workflow skill](skills/editing-workflow/SKILL.md) to load the
   optional external style, prepare media and update the editable project.
3. Review the result in HyperFrames and send any changes by timestamp. Ask for the export
   once the edit is ready.

See [color review](docs/color.md), [external styles](CONTRIBUTING.md) and [updates](docs/update.md).

For ZIP upgrades extract a trusted new package beside the old folder. Before running setup
in the new folder, use the old launcher with `--run update --to "<new-folder>"` to copy
projects, exports and inbox locally. Check free space first. The original stays intact.
