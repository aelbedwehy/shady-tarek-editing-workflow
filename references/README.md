# Editing references

This list is the starter catalog for the Editing Workflow. The agent can search the official
HyperFrames registry and add an editable block or component to the active project.

| Library | Good for | License / handling |
| --- | --- | --- |
| [HyperFrames registry](https://hyperframes.heygen.com/catalog) | Transitions, lower thirds, captions, camera moves, charts, maps and 3D blocks | Official editable source. Follow the repository license and the HyperFrames skill. |
| [Lucide](https://lucide.dev/) | Clean SVG utility, navigation and UI icons | ISC. Feather-derived icons retain the MIT notice. |
| [Mixkit](https://mixkit.co/) | Music, sound effects and stock footage references | Use only items whose displayed license permits the intended delivery. |

## Starter search list

Use `npx hyperframes catalog --query "<effect in English>" --json`, then install the selected result
with `npx hyperframes add <name> --json`. The initial shortlist is in `manifest.json`.

- Social motion: `cinematic-zoom`, `beat-freeze-cut`, `camcorder-hud`, `camera-shake`
- Editorial overlays: `lt-clean-bar`, `caption-editorial-emphasis`, `grain-overlay`
- Explanatory visuals: `before-after-wipe`, `canopy-part-title`

The agent checks the active creator module before applying a reference. A library item supplies a
starting point, while the creator's theme controls its palette, typography, captions and pacing.

## Local icons

| Use | SVG |
| --- | --- |
| Time and exercise | [Timer](icons/timer.svg), [Dumbbell](icons/dumbbell.svg), [Utensils](icons/utensils.svg) |
| Progress and emphasis | [Target](icons/target.svg), [Chart](icons/chart-no-axes-column-increasing.svg), [Zap](icons/zap.svg) |
| Actions and comparisons | [Check](icons/circle-check.svg), [Cross](icons/circle-x.svg), [Arrow](icons/arrow-right.svg) |
| Audio | [Headphones](icons/headphones.svg) |

The SVGs are from Lucide 1.88.0 and ship with the [license](icons/LICENSE).
Copy the selected SVGs and the license into the project's assets. For inline SVG, preserve the
viewBox and use the creator theme's stroke color.

## Style references

- [Art of the Title](https://www.artofthetitle.com/) for title sequences, typography and pacing.
- [Motionographer](https://motionographer.com/) for motion direction, transitions and animation breakdowns.

Use these style references to discuss and recreate general techniques. Use the HyperFrames
registry for editable source and check the applicable license before copying media into a project.
