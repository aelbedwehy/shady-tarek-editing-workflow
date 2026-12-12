---
name: setup-workflow
description: Set up or update Shady Tarek Editing Workflow on the current Mac or Windows PC. Use for setup, update, حدّث الوركفلو or ابدأ تحميل الموديولز.
---

# Set up Shady Tarek Editing Workflow

Use the current machine's terminal. If tools are running on a different machine from the one
that will run HyperFrames, report that scope before installing.

1. Reuse the open workspace containing `START.md` and the setup scripts, even when renamed.
   Never replace a supplied ZIP installation. Only for an upstream setup link or plugin with
   no local workspace, clone `https://github.com/aelbedwehy/shady-tarek-editing-workflow.git`
   into the current workspace. If Git is unavailable, download and extract
   `https://github.com/aelbedwehy/shady-tarek-editing-workflow/archive/refs/heads/main.zip`.
   Use the extracted folder as the workspace. Keep user additions outside it; the Shady style ships inside.
   For an update of an existing installation, follow `docs/update.md` instead and stop.
2. Read `START.md` and `AGENTS.md` from the workspace. Run its platform installer and wait for
   completion, relaying live status and remaining steps as specified in `START.md`.
   The plugin installation alone does not install HyperFrames or its dependencies.
3. Report the workspace path and confirm setup after successful exit and the final `READY`
   line. If the installer is incomplete, report the failed step. Tool permissions come from
   the current Claude Code session.
