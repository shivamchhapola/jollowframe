---
name: narration-av-blueprint
description: >-
  Jollowframe's canonical Stage 2 + Stage 3 skill bridging short-form scriptwriting
  (WATCH, video-hook-writer, youtube-shorts, SCENE, BEATS, comments-decide-horror-comedy)
  to concrete production specs: line-by-line narration with multi-engine TTS voice casting
  (Gemini TTS #1 batched, Qwen3-TTS 1.7B Q5_K #2 local GPU, Kokoro ONNX #3 local CPU, Edge TTS #4 cloud),
  FFmpeg voice FX presets, music/ambience ducking + silence drops, SFX cue sheets, and
  GiveMotion visual direction (subject-matched palette, built-in fonts, per-scene shot list,
  @word caption specs). Enforces strict fact-grounding and anti-slop lint rules.
version: 1.1.0
---

# narration-av-blueprint

Jollowframe's production bridge between a promoted concept (`video.json`) and automated
audio generation (Stage 4: Gemini TTS / Qwen3-TTS GPU / Kokoro ONNX / Edge TTS + FFmpeg + faster-whisper) and video rendering
(Stage 5: GiveMotion HTML/CSS/JS/SVG).

## Stage 2: Script & Narration Craft (Text-First)

### 1. Grounded Truth First (Non-Fiction / Facts Channels)
- **Never fabricate stats, species, towns, dates, researchers, or journal names.**
- Use **only** verifiable claims supplied in the concept or live web research snippets.
- When a source is missing or uncertain, write a cautious note in `factChecks[]` and avoid inventing Latin species names, exact fake percentages, or fake settlements.
- Never echo placeholder labels like `"Peer-reviewed journal"` or `"Museum archive"` as sources.

### 2. Three-Track Hook Architecture (0–3s)
Deliver 3–5 labeled hook variants using distinct formulas from `video-hook-writer`:
- `Curiosity Gap`, `Visual-First`, `Controversy`, `Callout`, `Transformation`, `List Tease`.
- **Hard limits:** Spoken hook **≤ 12 words**. Muted-first on-screen text (OST) **3–7 words** that *complements* (does not verbatim repeat) the spoken line.
- **Frame 0 is already in motion:** Never open on black frames, logos, slow zooms, greetings ("Hey guys"), "Did you know...", or "In this video...".

### 3. Pacing & Retention Math
- **WPM calibration:** Narration at `speed: 1.12–1.18` speaks roughly **160–175 WPM** (~2.7–2.9 words/sec, excluding pauses). At `speed: 1.00`, ~145–155 WPM.
- **Clean spoken text (no SSML or inline stage tags):** Never embed `<break>`, `[sigh]`, `[laugh]`, or `(whispering)` inside `text`. Express performance via `delivery` (`normal|deadpan|excited|whisper|ominous|sarcastic`) and `directionNote` (a short vocal acting cue), and control animation/comedy timing via `leadInSec` (`0` default; `0.3–1.2s` when a visual needs to land before speech) and `pauseAfterSec`.
- **Short-form targets:**
  - Punchy Explainer: 28–45s (~75–120 words, 8–12 lines).
  - Serialized Horror-Comedy Episode: 35–55s (~90–135 words, 9–13 lines).
- **Rhythm:** Alternate medium explanatory lines with punchy 2–5 word beats. Place micro-pivots every ~10–12s ("And that's just phase one...").
- **Open Loop → Payoff → Loop-Back:** Every line earns the next. Cash the hook's exact promise (no bait-and-switch). Close with either a seamless loop-back line flowing into Line 1 OR (for interactive series) two equally disastrous, funny `A` vs `B` choices.

### 4. Multi-Speaker & Delivery Discipline
- For `facts_explainer`: single consistent host voice, crisp pauses (`0.14–0.32s` between connected lines, `0.35–0.55s` before comedic beats or finale).
- For `serialized_interactive`: distinct speakers per character (e.g., `clerk`, `clerk_whisper`, `entity`, `manager`), never making the monster and protagonist share identical cadence. Keep mystery rules intact (e.g., never reveal hidden eyes before viewers vote to look).

### 5. Anti-Slop Ban List (Zero Tolerance)
- **Banned words:** `delve`, `tapestry`, `testament`, `realm`, `embark`, `beacon`, `multifaceted`, `paradigm`, `myriad`, `plethora`, `meticulous`, `intricate`, `interplay`, `seamless`, `effortless`, `cutting-edge`, `revolutionary`, `transformative`, `game-changer`, `game-changing`, `unleash`, `unlock`, `elevate`, `empower`, `harness`, `supercharge`, `leverage`, `robust`, `nested`.
- **Banned phrases:** `"Did you know"`, `"Hey guys"`, `"In this video"`, `"Here's the thing"`, `"Let that sink in"`, `"Meanwhile"`, `"Little did they know"`, `"It's not just X, it's Y"`, `"In today's fast-paced world"`.
- **Banned AI names:** `Priya`, `Marcus`, `Lena`, `Elara`, `Acme`, `Northwind`, `Kestrel`, `Halcyon`, `Fieldnote`.
- Concrete nouns and props always beat adjectives (`"2019 roller-grill hot dog"` beats `"old food"`).

## Stage 3: AV Production Blueprint (Machine-Readable Spec)

### 1. Voice Casting & Audio Engine (Multi-Engine Priority Order)
Use engines in priority order; keep speakers sharing a voice on the **same** `engine` + `voiceId` so `gemini-tts` automatically batches them into **1 API call per video** (preserving free RPD quota). Use `fxPreset` (e.g., `whisper_close_mic`) for a character's whisper variant rather than inventing a second voice unnecessarily.

1. **`gemini-tts` (#1 Cloud Expressive · Default, supports `instructions` + 1-call batching):**
   `google/gemini-3.8-flash-lite-tts` — voices: `Puck`, `Charon`, `Kore`, `Fenrir`, `Aoede`, `Orus`, `Zephyr`, `Leda`, `Algenib`, `Sulafat`.
2. **`qwen3-tts` (#2 Local RTX 3050 GPU · `qwen3-tts-1.7b:q5_k`, supports `instructions`):**
   voices: `ryan`, `aiden`, `dylan`, `eric`, `serena`, `vivian`, `ono_anna`, `sohee`, `uncle_fu`.
3. **`kokoro-onnx` (#3 Fast Local CPU · no emotion instructions):**
   - American male: `am_adam`, `am_echo`, `am_eric`, `am_fenrir`, `am_liam`, `am_michael`, `am_onyx`, `am_puck`
   - British male: `bm_daniel`, `bm_fable`, `bm_george`, `bm_lewis`
   - American female: `af_alloy`, `af_aoede`, `af_bella`, `af_heart`, `af_jessica`, `af_kore`, `af_nicole`, `af_nova`, `af_river`, `af_sarah`, `af_sky`
   - British female: `bf_alice`, `bf_emma`, `bf_isabella`, `bf_lily`
4. **`edge-tts` (#4 Free Cloud Backup):**
   `en-US-AndrewMultilingualNeural`, `en-US-ChristopherNeural`, `en-US-BrianMultilingualNeural`, `en-US-AvaMultilingualNeural`, `en-US-EmmaMultilingualNeural`, `en-GB-RyanNeural`, `en-GB-SoniaNeural`.

Standard FFmpeg voice FX presets:
- `clean_warm`: `loudnorm=I=-16:TP=-1.5:LRA=7` (default explainer host)
- `whisper_close_mic`: `highpass=f=180,acompressor=threshold=-22dB:ratio=3:attack=5:release=60,volume=0.86`
- `entity_deep_reverb`: `apad=pad_dur=0.35,asetrate=24000*0.84,aresample=24000,atempo=1.12,lowpass=f=2600,aecho=0.85:0.75:42|88:0.30|0.18,loudnorm=I=-16:TP=-1.5:LRA=7`
- `radio_static`: `highpass=f=320,lowpass=f=3200,acompressor=threshold=-20dB:ratio=4,volume=0.92`

Target master loudness: `-16 LUFS` (`TP=-1.5`, `LRA=7`), `48kHz` mono WAV + `192k` MP3. Alignment via `faster-whisper` (`base.en`).

### 2. Audio Hierarchy (Music / Ambience + SFX)
Priority order: **Voiceover → Key SFX → Music/Ambience**.
- **Music/Ambience:** Modes: `procedural_groove` (SoundFont `GeneralUser-GS.sf2` groove with Marimba/Pad/Bass/drums + DSP fallback), `soundfont_cinematic` (dark/dramatic Strings + E-Piano), `ambient_bed` (Brownian rain + hum + soft strings), `none`. Always supply `bpm`, `musicalKey`, `chordProgression` (e.g. `Dm -> C -> Bb -> A7`), and `mood`. Duck to `0.18–0.28` under speech (`data-duck`). Include **one intentional silence/drop cue** right before the twist, punchline, or entity line (`0.45–1.05s` drop to `0.08`).
- **SFX:** Keep lean (4–6 intentional cues per Short). Tie every SFX to a `lineIndex` and exact `triggerWord` (`@token` compatible with GiveMotion `data-start="@word"`). Categories: `impact`, `transition`, `foley`, `ui`, `comedic`, `sting`. Prefer concrete nouns that match our local CC0 library (`door`, `creak`, `book`, `page`, `glass`, `metal`, `wood`, `punch`, `footstep`, `cloth`, `bell`, `click`, `switch`, `glitch`, `confirmation`, `scroll`, `whoosh`, `pluck`, `scratch`).

### 3. Visual Direction (GiveMotion Ready)
- **Subject-matched palette:** NEVER reuse a default dark-blue palette across unrelated topics. Match mood to subject (e.g., medieval parchment/crimson for 1518 Strasbourg; volcanic obsidian/amber for physics; fluorescent teal/acid-lime for 3 AM gas station; deep abyssal navy/cyan only for ocean/space).
- **Built-in fonts (no network needed):** `Inter`, `Space Grotesk`, `Bebas Neue`, `Playfair Display`, `JetBrains Mono`, `Nunito`, `Caveat`.
- **Visual change cadence:** A new scene or major visual/camera shift every **2–4 seconds** (typically 5–8 scenes per 35–45s Short).
- **Caption safe zone (9:16 1080×1920):** Bottom offset `380–440px` above platform UI buttons, 3–5 words per line, high contrast, one accented keyword.
- **Per-scene shot brief:** Name the single hero visual/prop, concrete layout action, camera intent (`push`, `pan`, `whip`, `cut`, `hold`), transition (`push-left`, `whip-right`, `iris`, `morph`, `dip`, `fade`, `cut`), motion energy (`calm`, `brisk`, `kinetic`, `deadpan`), and the one emphasized word (`focalWord`).

## Definition of Done
- Grounded script (zero fabricated facts) with 3–5 labeled hook variants, timed line-by-line narration, muted-first OST, retention open loop + payoff/loop/vote ending, passing anti-slop lint.
- Complete `production.json` AV Blueprint ready for future Stage 4 (Audio) & Stage 5 (GiveMotion) execution without manual chat intervention.
