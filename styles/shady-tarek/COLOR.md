# Shady Tarek color: the default grade

This grade is the base for every Shady video. A colorist consult (Astra 6.3) designed it and Abdullah
approved it on 2026-12-13. The six approved before/after renders are in `exports/color-final-2026-12-13/`.
The review kit, with the client reference and the rejected passes, is in `exports/astra-review/`.
The [scene review](../../docs/color.md) still applies: scout every clip, show every scene and stop for explicit approval.

## The look

- **Blacks:** charcoal, not crushed. Black hoodies and shirts keep their fold detail.
- **Skin:** warm and natural, never yellow, orange, pink or gray. Muscles and faces stay readable.
- **Whites and highlights:** walls, lamps and white clothing roll off softly. They stay below clipping and never read as "burnt".
- **Neutrals:** walls, cabinets and equipment stay neutral. They never turn olive or orange.
- **Saturation:** restrained. Strong colors such as the maroon shirt, flags and LEDs stay distinct but not loud.
- **Light per location:** gym footage is low-key. Home and kitchen footage stays brighter and still looks like a home. A night or backlit shot keeps its separation.

## Measured targets

These are luma percentiles of the approved frames (0–1, full range), plus mean saturation. Use them as a guide only. Never use them as a histogram to force onto a clip.

| Setting | p05 | p50 | p95 | Saturation |
| --- | --- | --- | --- | --- |
| Low-key gym (`gym-hood`, `gym-wide`, `gym-close`) | 0.03–0.05 | 0.13–0.17 | 0.38–0.45 | 0.14–0.20 |
| Home and kitchen (`home-kitchen`, `home-kitchen-2`) | 0.02–0.03 | 0.27–0.33 | 0.49–0.53 | 0.12–0.16 |
| Night and backlit (`night-backlit`) | 0.02–0.03 | 0.17–0.20 | 0.46 | 0.12 |

## Rejected directions (never repeat)

- **Yellow (first pass):** the creative LUT, the global saturation boost, the red/yellow skin boost and warm colorbalance compounded. Skin went yellow, walls went olive and the highlights turned harsh. Do not stack warmth or saturation on top of this grade.
- **Neutral (N4):** midtones were compressed too far and the vignette was heavy. Faces and black clothing were buried, and removing the cast also drained the skin. Never darken the face to make the frame feel moody.
- **"Burnt":** whites were too white and contrast was too high. The highlight shoulder in every profile exists to prevent this.
- The `dark` action, with `skin`, `split` and `dark.json`, belongs to the rejected passes. Do not use it for Shady.

## How to grade a new Shady clip

1. **Pick the nearest profile** from [color/](color/) by lighting, not by place name:

   | Profile | Approved on | Use for |
   | --- | --- | --- |
   | `gym-close` | Clip 2, scored 9.1 | Gym close and medium shots, warm skin, colored shirt. **Default gym choice.** |
   | `gym-wide` | Clip 1, scored 9.0 | Gym wide shots, strip lights plus window light |
   | `gym-hood` | Backup 2, scored 8.5 | Low-key gym where a hood or cap shadows the face; adds noise reduction |
   | `home-kitchen` / `home-kitchen-2` | Clips 3 and 4, scored 8.7 and 8.6 | Home with mixed daylight and warm practical lights; chroma denoise and a light vignette |
   | `night-backlit` | raw101, scored 8.9 | Night or backlit subject against a bright wall |

2. **Scout with it.** Set `"shady": "<profile>"` on the source in the recipe, instead of a `lut`, then run `color scout`. The scout frames are already graded. When the clip matches its profile, use the profile as is and set every scene to `keep`.
3. **Tune a copy only if needed.** Copy the JSON into the project, edit it, and point `"shady"` at the file path. Change one thing at a time and scout into a fresh folder each time:
   - **Exposure:** move the `curve` points. Each point is `[input, output]` in 0–255 code values; keep both increasing. Raise the mid points when the face is dark. Pull the top points down when whites feel burnt. Leave the black points (`[0,4]` up to about 10 output) alone, because they make the charcoal.
   - **White balance:** `castU` sets the red–green cast and `castV` the green–blue cast. Both are subtracted in the mids. Raise `castV` when the clip is yellow, and `castU` when it is red. Check that the walls are neutral.
   - **Skin:** `warmGain` sets skin chroma, `base` sets chroma for everything else, and `hueMix` pulls skin toward one golden hue. `light` lifts skin luma in code values. `gate` sets how wide the skin key is.
   - **Flags:**
     - `burgundy` protects maroon and red shirts in the gym.
     - `home` cleans the green–yellow cast from mixed home light.
     - `hood` lifts faces inside dark hoods.
   - **Noise and vignette:** `denoise.chroma` and `denoise.luma` are gaussian sigmas, from 0 to 3. Use them only when shadows are noisy. `vignette` is an angle such as `"PI/7.3"`, or `null`.
4. **Preview, stop, approve, apply** as in [scene review](../../docs/color.md). The approval ID covers the generated LUT. Use `correct` or `custom` on a scene only for a visible local problem, and keep it small.
5. **Check before showing.** Look at frames at 20%, 50% and 80% for the face, the arms, black-clothing folds, the walls, the brightest lamp and any saturated prop. Note any remaining risk, such as noise, glasses reflections or motion blur, instead of hiding it.

Never grade an already graded asset again. A new profile that Abdullah approves goes into `color/` with its source clip and score in `note`. Its sample lines go into `scripts/color/shady.check.mjs`.
