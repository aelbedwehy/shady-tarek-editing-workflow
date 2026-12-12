# Updating Shady Tarek Editing Workflow

Keep the workflow scripts, skills, and bundled references up to date without putting your local
projects, exports, custom creator modules, or presets at risk.

## Commands

Run the updater through the platform launcher from this workflow folder:

| System | Check only (no file changes) | Apply update |
| --- | --- | --- |
| macOS | `bash setup.sh --run update --check` | `bash setup.sh --run update` |
| Windows (Command Prompt) | `setup.cmd --run update --check` | `setup.cmd --run update` |
| Windows (PowerShell) | `.\setup.cmd --run update --check` | `.\setup.cmd --run update` |

After a successful update, run the setup check to confirm local tools still match the workflow:

- macOS: `bash setup.sh --check` (or `bash setup.sh` if a tool needs to be installed or updated)
- Windows: `setup.cmd --check` (or `setup.cmd` if a tool needs to be installed or updated)

## How Git updates work

When this folder is a standalone Git checkout, the updater:

1. Verifies the folder is its own Git worktree root (not nested inside another Git repository or submodule).
2. Verifies `HEAD` is on a local branch with a configured upstream tracking branch (`@{u}`), with no
   merge, rebase, cherry-pick, revert, or bisect in progress.
3. Verifies the working tree and index are clean (no modified tracked files, staged changes,
   untracked files, or `skip-worktree` / `assume-unchanged` flags).
4. Fetches the configured remote for the current branch.
5. Audits every incoming path in `HEAD..@{u}` against the local disk to ensure no existing local or
   ignored files, directories, or symlinks (such as material in `projects/`, `exports/`, `modules/`,
   or `presets/`) would be overwritten or collided with.
6. In `--check` mode, stops after reporting the incoming commits. Otherwise, applies a strict
   fast-forward merge (`git merge --ff-only`).

The updater **never** runs `git reset`, `git stash`, `git rebase`, `git clean`, or `git push`.

### Local branch ahead of upstream

If your branch already contains the latest upstream commit and has unpublished local commits
(`ahead > 0, behind = 0`), the updater reports that the branch is up to date with upstream, leaves
your local commits untouched, and does not push them.

## Safety blocks and how to resolve them

| Block reason | Why the updater stops | Safe next step |
| --- | --- | --- |
| **Nested checkout** | The workflow folder lives inside a parent Git repository or is a submodule. | Move or clone the workflow into its own standalone folder outside the parent repository. |
| **Dirty working tree** | Modified tracked files, staged changes, or untracked files (such as a new local creator module) exist. | Commit, back up, or move those changes before retrying. |
| **Detached HEAD or missing upstream** | `HEAD` is not on a branch, or the current branch has no upstream tracking branch configured. | Switch to your branch and set its upstream (for example `git branch --set-upstream-to=<remote>/<branch>`). |
| **Git operation in progress** | A merge, rebase, cherry-pick, revert, or bisect is unfinished. | Complete or abort that Git operation manually before retrying. |
| **Diverged branches** | Local branch has commits not on upstream and upstream has commits not on your branch (or histories are unrelated). | Inspect with `git log --oneline --left-right --graph HEAD...@{u}` and reconcile manually. |
| **Local or ignored file collision** | An incoming upstream path collides with an existing local or ignored file, directory, or symlink (including inside `projects/`, `exports/`, `modules/`, or `presets/`). | Back up, rename, or move the conflicting local path listed in the error output, then retry. |

## Upgrading a ZIP (non-Git) installation

If this folder was extracted from a ZIP archive (no `.git` metadata), automatic in-place updates are
not available. Do **not** extract a new ZIP on top of your existing folder — extracting in place can
overwrite custom creator modules, themes, or local settings and leave stale files behind.

Use a **side-by-side upgrade** instead:

1. **Obtain the latest ZIP archive** from the same trusted source or maintainer where you originally
   got the workflow.
2. **Extract into a new sibling folder** next to your current workflow folder (for example,
   `shady-tarek-editing-workflow-new`). Leave your existing folder untouched as a backup until you finish
   verifying the new one.
3. **Copy your work before setup**. Confirm free space and the trusted destination first. From
   the old folder run `bash setup.sh --run update --to "../shady-tarek-editing-workflow-new"`
   (Windows: `setup.cmd --run update --to "..\shady-tarek-editing-workflow-new"`).
   - This copies `projects/`, `exports/` and `inbox/`. Existing destinations and symlinks stop
     migration. On failure keep the original and retry with a fresh extraction.
   - The external `presets` directory stays in place. Move any legacy in-tree styles to that
     library separately after checking for conflicts.
   - Any other personal files or local customizations (merge rather than overwriting updated
     workflow docs)
   - Original footage in `~/Downloads/` and installed HyperFrames tools live outside the workflow
     folder and do not need to be copied.
4. **Verify the new folder** by opening a terminal inside it and running:
   - macOS: `bash setup.sh --check` (or `bash setup.sh` if a tool update is needed)
   - Windows: `setup.cmd --check` (or `.\setup.cmd --check` in PowerShell)
5. **Switch over once verified**: After confirming your projects, exports, and custom creator modules
   work in the new folder, archive or remove the old folder and rename the new folder if desired.

If you have Git access to your workflow repository, cloning it into a standalone folder lets you use
`bash setup.sh --run update` (macOS) or `setup.cmd --run update` (Windows) for future fast-forward
updates.

## Exit codes

- `0`: Already up to date, local branch is ahead with 0 behind, update is available and safe (`--check`), or fast-forward update succeeded.
- `1`: Update blocked by a safety check, Git/fetch/merge error, or manual side-by-side ZIP upgrade required.
- `2`: Invalid CLI arguments.
