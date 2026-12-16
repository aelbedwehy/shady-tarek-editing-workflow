# Style: Shady Tarek

One person talking to camera, cut into short-form clips, in the **Shady_Tarek** way: a script that
sounds like a friend telling you the truth, quiet editing, and a few **simple, motivated motion
graphics** that show the idea instead of decorating it. Two moods share the same grammar:

| Mood | When the talk is | Feels like | References |
| --- | --- | --- | --- |
| **hush** | reflective, life advice, feelings, "don't judge", priorities | night, low light, calligraphic phrase captions, light dots, slow | DgYZgg8Idor (gym is for everyone), DgTTjycI3n5 (make time for people) |
| **coach** | teaching: exercises, sets, mistakes, a number | gym daylight, bold 1–3 word captions, English terms, lists, a red number, warm flash | Der9u3aosLn (3 forearm exercises), DeNPk53omHK (lack of progression) |

Read this whole file before editing. Tokens: [`frame.md`](frame.md). Caption CSS: [`shady-tarek.css`](shady-tarek.css).
Motion presets: [`presets/`](presets/). Historical frame names are provenance, not required assets.
These are examples from prior reels, not quotas. [Director guidance](../../docs/director.md) takes precedence.

---

## 1. How to decide (a toolkit, not a template)

Use the writing logic (§2), captions (§3) and look direction (§6) as reference points, not obligations.
Pick **from the footage and the words**, segment by segment. Never add a preset
because a reference had it; every preset needs its trigger (§4).

1. **Facts first.** Output canvas (request / platform; "reel", "short" → 1080×1920, otherwise the source
   aspect), who speaks per segment, source resolution (enlargement ≤ 1.5× or tell the user).
2. **Mood per idea.** Read the transcript and delivery. A reflective beat may suit hush; a demonstration
   may suit coach. Choose a coherent treatment per excerpt and explain why.
3. **Layout.** Keep faces, gestures and whoever is speaking visible. Preserve a two-shot when it
   explains the interaction. B-roll only when the speech names something you can show (an exercise,
   an object) and the footage exists.
4. **Presets.** Consider §4 at meaningful beats. Use nothing if the shot already communicates the point.
5. **Plan before building**: summarize mood, layout, the clip(s) picked from the long video with
   start/end, and every preset with its trigger word and time. Then build.

### 1.1 Cutting short clips from a long video

- A clip is one idea with a **turn**: a common belief → the truth, a problem → the fix, a list → the rule.
- Length follows the idea (references 35–53 s). Start on the strongest honest sentence; cut fillers,
  false starts, repeated sentences; keep breaths that carry emotion in hush.
- End on a line that closes the idea (a reframe, a rule, a warning). If the speaker repeats the closing
  line, keep the repeat: the references end on it.

---

## 2. The writing (what these videos say and how)

Measured from the transcripts; use it to **pick and order** the speaker's own sentences, never to put
new words in their mouth.

| Part | hush | coach |
| --- | --- | --- |
| Hook (first 3 s) | a **negation of a common belief**: «الجيم مش معمول عشان كل الناس تخش تطلع فورما»، «مش معنى إن عندك أولويات…» | **personal proof** «أنا واحد آخر فترة قدرت أطوّر…» or a **blunt diagnosis** «غالبًا أي حد بيزهق من الجيم هو عنده lack of progression» |
| Body | **parallel examples** that repeat one opener: «في ناس… في ناس… في ناس…», each a different life | **numbered promise** «انت مش محتاج أكتر من 3 تمارين» → item 1, 2, 3 with the English term → how often / how many |
| Turn | «فـ…» + empathy: «انت ماتعرفش عنها حاجة» | the rule: «مرتين في الأسبوع، كل تمرين 2–3 مجموعات» |
| Ending | a short reframe that lands on one word: «الجيم مكان بيحتوينا»، «خصص وقت… هتشكرني» | a warning with a number: «ودي الغلطة اللي 99% من الناس بيقعوا فيها», or the thesis repeated |
| Voice | Egyptian, warm, "you" + "we", no shouting | Egyptian, confident, gym English terms kept in English |

---

## 3. Captions

| | hush | coach |
| --- | --- | --- |
| Class | `.t2-cap--hush` | `.t2-cap--coach` |
| Face | Aref Ruqaa Bold (the reference face) | AP Arabic (Simplified Arabic Bold design) + faux bold; English words in `<span class="t2-en">` (Impact-style italic) |
| Words per caption | a phrase, 3–6 words, one line | 1–3 words |
| Timing | on with the first word, replaced on the next phrase, off in pauses ≥ 0.4 s; hard switches | on each word group, hard switches |
| Place | low: ink bottom ≈ 91 % of H on landscape; on 9:16 set `--t2-cap-bottom` so it sits under the chin and ≥ 672 px from the bottom | chest height, `--t2-cap-top` ≈ 64–68 % of H; never over the face |
| Colour | white only | white; **one** word may be red (`.t2-red`) on the punchline, max one per 10 s |
| During a graphic | stays (the reference keeps the phrase under the dots/stack) | stays under terms/labels/PIP; hidden while bullets or a stat fill the same zone |

Font files: Aref Ruqaa, Anton and Tinos travel with the style. Use a licensed local Simplified Arabic Bold
as `assets/fonts/ap-arabic-bold.ttf` if provided; otherwise use the bundled Aref fallback and disclose it. Never write a
system font name in a composition (HyperFrames swaps it and the Arabic breaks).

---

## 4. Motion presets (each with its trigger)

Add one from the workspace with `bash styles/shady-tarek/presets/add.sh <preset> <project> <id> <start> <duration> [z-index]`.
It writes `compositions/<id>.html` and prints the host
line for `index.html`. Then edit the texts and the times marked `edit` in that file. All sizes are in
`cqh`/`cqw`, so the same preset works on 9:16, 4:3 and 16:9.

### hush

| Preset | Trigger (use only when) | What it does | Reference |
| --- | --- | --- | --- |
| `hush-dim` | the talk turns inward (the mind, a feeling, "ينسى كل اللي في دماغه") or a list of abstract things starts | hard cut to ~35 % brightness for the whole moment; z-index under the others | `hush-dim-constellation.jpg` |
| `hush-constellation` | the words are about the mind, thoughts, escape | 22 white dots twinkle in around the head, one bright centre dot, slow orbit | `hush-dim-constellation.jpg` |
| `hush-stack` | the speaker lists 2–3 nouns (things people chase) | each word appears top-centre when said, then the stack ghosts to 25 % | `hush-word-stack.jpg`, `hush-stack-strip.jpg` |
| `hush-ring` | the one-line advice the clip exists for | 7 dots appear hollow around the phrase, then fill one by one, then fade | `hush-dot-ring.jpg`, `hush-ring-strip.jpg` |
| `hush-frame` | the closing reframe (last 3–4 s) | thin white frame grows out from the speaker; the closing word sits on its top edge | `hush-frame-outline.jpg`, `hush-frame-strip.jpg` |

### coach

| Preset | Trigger | What it does | Reference |
| --- | --- | --- | --- |
| `coach-term` | an exercise / technical term is said in English | big Impact italic white term with glow pops on the chest | `coach-term-pip.jpg` |
| `coach-label` | a muscle or body part is named | small italic tag with a leader line to the part | `coach-term-small.jpg` |
| `coach-pip` | an exercise is named and a demo clip exists | small rounded video card pops over the chest | `coach-term-pip.jpg`, `coach-flash-label-pip-strip.jpg` |
| `coach-bullets` | the recap / the rules (how often, sets, priority) | up to 3 lines build up with yellow squares | `coach-bullets.jpg` |
| `coach-stat` | a number that lands the point (99%, 3, 2×) | big red serif number above the caption | `coach-stat.jpg` |
| `coach-typeon` | the English diagnosis phrase of the hook | yellow Impact phrase types itself top-left | `coach-typeon-flash-strip.jpg` |
| `coach-flash` | a cut to b-roll / a new section / right after the type-on | warm orange flash, 0.4 s | `coach-flash-label-pip-strip.jpg` |

B-roll (coach): full-frame cut to the exercise for 1.5–4 s while it is described, caption continues.

Motion grammar for both: things arrive fast (0.12–0.3 s, `power2.out` / a small `back.out`), stay still,
and leave by cut or a short fade. No bouncing loops, no shaking, no zoom pulses, no whooshes.

---

## 5. Transitions

Hard cuts everywhere. Two exceptions with triggers: the hush dim is a hard cut **into** a darker image
(not a fade); the coach warm flash at a b-roll cut or a section change.

---

## 6. Look

Shady's default grade is [COLOR.md](COLOR.md): pick the nearest profile, scout, tune, preview and get approval.
Follow [scene review](../../docs/color.md). Mood and grading are independent. Never stack a second
grade on approved assets. The old look numbers in frame.md are observations, not exposure targets.

## 7. Sound

hush: a soft piano / plucked-guitar bed under the whole clip, audible in pauses, fade out with the last
line. coach: no music or a very low bed; the voice carries it. No sound effects except a soft tick on
`coach-typeon` if the user wants one. Final mix −14 LUFS, true peak ≤ −1 dBTP. Never rip music from the
references.

---

## 8. Prompt for the HyperFrames agent

```text
Edit this video in the "Shady Tarek" style. Read STYLE.md and frame.md first, completely.
Do §1 first: facts, mood (hush or coach) with the reason, layout, the clip(s) to cut with start/end, and
every preset with its trigger word and time. Tell me the plan, then build.
Captions only with assets/shady-tarek.css (§3). Motion only with the presets in presets/ (§4), each only with
its trigger, added with presets/add.sh. Hard cuts, selective color review per §6, sound per §7.
Nothing STYLE.md does not list. When done run the QA checklist (§9), report PASS/FAIL with evidence, fix, repeat.
```

## 9. QA checklist

- [ ] Plan written (§1 step 5) and followed; mood and every preset have a stated trigger.
- [ ] Clip: one idea with a turn, starts on a hook sentence, ends on a closing line.
- [ ] `hyperframes check`: 0 errors.
- [ ] Captions match the transcript word for word; mood's word count; hard switches; nothing over a face (`hyperframes snapshot`).
- [ ] Fonts only Aref Ruqaa / AP Arabic / T2 Impact / T2 Serif from assets/fonts.
- [ ] Each graphic adds information; no two presets fight for the same zone at the same time.
- [ ] Colours exact (frame.md); one red word max per 10 s.
- [ ] Look and loudness checked (`measure look`, `audio --only loudness`).

## 10. Measured vs guessed

Measured: canvases, cut times, the dim level (35 %), colours, caption faces (Aref Ruqaa pixel-matched;
AP Arabic = the Simplified Arabic Bold design), English = Impact look, look numbers, loudness, the
writing structure (from transcripts + burned-in captions).
Guessed: preset easing and exact durations (read from 2–4 fps strips), constellation dot layout
(random, seeded), music genre (audio classifier tags).
