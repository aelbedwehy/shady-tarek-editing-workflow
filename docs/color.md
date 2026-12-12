# Selective color review

## Reference matching loop

For a supplied gym still, aim for low-key charcoal shadows, warm but believable skin, restrained
warm practicals and separated black clothing. Treat the still as a relationship target, not as a
LUT or a command to copy its histogram. Check the beginning, middle and end of each lighting setup;
iterate with fresh review folders and small changes to contrast, white balance and saturation.
Protect eyes, under-cap detail and dark fabric, and reject any pass that turns neutral walls or
equipment orange. Record the final pass and obtain explicit approval before applying or exporting.

Gym and fitness footage: a low-key match must not leave skin gray or desaturated. Keep skin and
muscle tones visibly warm and saturated (boost reds/yellows more than global saturation, add mild
local contrast) while walls, black clothing and LEDs stay controlled. Check arms and faces
specifically before approval.

The operator is the visual judge. Work from the workflow root with `bash setup.sh` on macOS or
`setup.cmd` on Windows. Use unique local project subdirectories. Never overwrite an original.

## 1. Scout first

Ask for a direction only if the brief is unclear. The supplied Dark reference is available but is
not a blanket instruction to darken. Inspect color space first. For unknown Log/HDR stop and confirm
the correct technical transform; this pipeline targets SDR. A source `lut` is **only** a confirmed
input conversion for the entire source, not a creative LUT. Split sources with mixed encodings first.
`keep` preserves the technical conversion if specified, otherwise it adds no color treatment.

```json
{"sources":[{"input":"/absolute/path/to/selected-excerpt.mp4"}]}
```

Run `bash setup.sh --run color scout recipe.json projects/my-edit/scout-01`. Open `plan.json` and
actually inspect its early, middle and late frames alongside the time-aligned transcript. Multiple
sources are independent. Compare cuts against motion, flashes, fades, rapid edits and changing light.
If needed, supply `cuts` as internal seconds on the source (no endpoints, `[]` for one shot) and
scout again. Never classify only from average brightness, a place name, a filename or spoken words.

## 2. Make a decision for each shot

Read the eyes, skin, textured dark clothing, background, neutrals, practical lights and dominant cast.
Compare similar angles before and after the shot. Use dialogue for story context, not exposure.
Choose a representative anchor per lighting setup. Match the subject across angles, not the average
brightness of a wide shot and a close-up. If uncertain, inspect more frames and ask rather than guess.

In each `decisions` entry retain the generated times and add an `action`, a short `reason` tied to
visible evidence, and for changes a `strength` greater than 0 and at most 1. Strength scales the
calculated correction toward identity. It is not a fixed location preset.

| Action | Use when |
| --- | --- |
| `keep` | The existing image works, including an already-graded gym shot. No automatic correction. |
| `correct` | Fix a visible mismatch without inheriting the Dark look. Check for unwanted changes. |
| `dark` | A low-key image benefits from the supplied reference. Check subject detail before accepting. |
| `custom` | Use a different user look, preset or reference, or explicit local adjustments. |

**Shady Tarek Dark**: warm practical lights and natural warm skin against deep, slightly cool
charcoal shadows. Separate black shirts from the background. Keep overhead light strips distinct,
without flattening the blacks, turning walls orange or losing eyes under a cap. The [measured still](../styles/shady-tarek/dark.json)
is a statistical guide, not a camera LUT or exact match. Don't force its histogram onto every frame.

Examples from the reference vlog, not rules: daylight through car windows can make the cabin look
underexposed while the face is fine. An intentionally dim room is different from a skin exposure
problem. Mixed indoor light can justify a small correction. Under gym strip lights, bright walls
and changing camera angles can shift the meter even when skin is consistent. During exercise check
the subject through the full movement. Do not pump exposure as arms cross the lights.
When a sequence moves to a bright dining area after the gym, reassess from scratch. Preserve the
change in ambience and believable food colors rather than carrying a gym correction across the cut.

An optional decision `look` can adjust `brightness`, `warmth`, `tint` (−0.2…0.2), `contrast` and
`saturation` (0.5…1.5). For `custom`, a top-level `reference` image/video with optional `referenceTime`
in seconds, external `preset` slug or `look` supplies the direction. Translate prose into settings
yourself. Use `bash setup.sh --run color save recipe.json <slug>` only on request to save a custom
direction externally. Do not save scene corrections or media. Paths resolve from the working directory.

## 3. Preview, stop, then apply

Run `bash setup.sh --run color preview projects/my-edit/scout-01/plan.json projects/my-edit/review-01`.
Inspect all PNGs. Show every comparison inline with source, scene, time range and reason in the user's
language. Left original, right proposal. Identify unchanged scenes. Batch without skipping. **Stop for
explicit approval of this version.** A generated ID is not consent. If anything changes, preview into
a new directory and ask again. Never apply partial approval to the whole set.

Only after approval: `bash setup.sh --run color apply projects/my-edit/review-01 --approved <review-id>`.
An all-keep source without a transform uses its original; mixed sources are re-encoded once with
creative filters enabled only for selected intervals. Check transitions and audio sync; record the
review ID and source mapping. Never grade the derived asset twice. This is not permission to export.
