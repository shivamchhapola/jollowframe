# Jollowframe Studio — Architecture Decisions & Research Log

Living document capturing **why** Jollowframe's pipeline, tools, models, and UI work the way they do, plus deferred insights we plan to revisit later.

---

## 1. End-to-End Studio Pipeline (Zero-Chat Dashboard Goal)

| Stage                     | Route                       | Purpose                                                                                             | Key Artifact                                                         |
| ------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| **0. Ideas**              | `/ideas`                    | Throwaway AI brainstorming backlog + optional web fact-grounding                                    | `channels/<ch>/ideas.json`                                           |
| **1. Concept & Facts**    | `/studio/<ch>/<id>` (Tab 1) | Video brief, custom directives, serialized `story.json` continuity receipt, live web verification   | `production.json` (`brief`)                                          |
| **2. Script & Narration** | `/studio/<ch>/<id>` (Tab 2) | Text-first retention script, Hook Lab (3 defaults + append 1), OST, anti-slop lint, loop/A-B ending | `production.json` (`narration`) + synced `video.json`                |
| **3. AV Blueprint**       | `/studio/<ch>/<id>` (Tab 3) | Voice casting, TTS engine/FX, music/ducking/silence-drop, SFX cues, palette, fonts, scene shot list | `production.json` (`avBlueprint`)                                    |
| **4. Audio & Timing**     | `/studio/<ch>/<id>` (Tab 4) | Per-line cached `.wav` takes, `faster-whisper` word alignment, instant timeline assembly, music/SFX | `assets/lines/*.wav`, `timeline.json`, `words.json`, `narration.mp3` |
| **5. Video** _(planned)_  | `/studio/<ch>/<id>` (Tab 5) | GiveMotion HTML/CSS/JS/SVG generation & scene-by-scene preview locked to `timeline.json`            | `src/*.html`, `*.mp4`                                                |
| **6. Publish**            | `/studio/<ch>/<id>` (Tab 6) | YouTube metadata, AI disclosure, thumbnail, schedule/upload                                         | `video.json` (`upload`)                                              |
| **Post-Release Catalog**  | `/videos`, `/channel/<ch>`  | Defaults to `Live & Scheduled` Shorts — stats sync, thumbnails, re-edits, 30-day storage cleanup    | `video.json` (`upload.stats`)                                        |

### Why Separate `Ideas`, `Studio`, and `Videos`?

- **Ideas** = uncommitted brainstorming (discard 80%, promote 20%).
- **Studio** = active work-in-progress only (defaults to `In Production`, hiding `scheduled`/`published`). `New Project` stays in Studio for when you already know the exact video and want to skip brainstorming.
- **Videos / Channels** = shipped library & YouTube analytics (defaults to `Live & Scheduled`, with an `In Studio` tab if you want to jump back into a draft).
- Once a project is scheduled or uploaded in Studio Tab 6, it automatically graduates out of `In Production` into `Videos`.

### Why Separate Step 2 (Script) and Step 3 (AV Blueprint)?

- Rewriting a hook or line in Step 2 never accidentally wipes carefully tuned voice FX, music BPM, SFX cues, or palettes in Step 3.
- Marking Step 2 ready locks the script and advances `video.json` from `concept` → `scripted` before downstream audio/video renders spend time or API quota.
- Step 3 warns softly if Step 2 is unlocked rather than hard-blocking experimentation.

---

## 2. Audio-First vs Video-First vs Scene-by-Scene

### Research Findings (Established Workflows)

- **Explainers / Informatics (Kurzgesagt, Vox):** Audio-first ("scratch track"). Spoken cadence sets every visual reveal and comedic hold. Boards are timed to the audio waveform (animatic) _before_ animating.
- **Animated Mini-Stories (Pixar storyreel, indie 3D/PSX Shorts):** Still dialogue-first — _never_ animate final shots first — **but never one monolithic MP3**. Individual dialogue clips sit on a timeline with deliberate silent visual beats between them (e.g., door opening, eye contact hold, awkward pause before a punchline).
- **Code-to-Video AI Pipelines (Remotion, Manim `manim-voiceover`):** Generate isolated per-line TTS clips → measure exact durations → align words per clip → write one `timeline.json` → compile/render visuals from `timeline.json`.

### Evidence Inside Jollowframe Itself

- `006-dancing-plague-1518` used monolithic `narration.mp3` with tiny `0.14–0.30s` gaps (fine for dense explainers).
- `ep-01` of _Your Fault, Honestly_ (`generate_ep01_lines.py`) **already hit the limit** of monolithic audio and switched to per-line `assets/lines/line-XX.wav` + `manifest.json` so Line 1 could start at `1.55s` after the door glitch, `"Wait..."` could breathe before `"it's Wednesday"`, and the end card could hold until `51.00s`.

### Chosen Architecture: Per-Line Audio-First + Re-Assemblable `timeline.json`

1. Synthesize & cache **one `.wav` per narration line** (`assets/lines/<lineId>.wav`) + local word offsets (`<lineId>.words.json`).
2. Control pacing with **`leadInSec`** (visual beat before the line speaks), **`pauseAfterSec`** (breath/comedy beat after the line), and **`outroHoldSec`** (end-card / A-B vote hold).
3. **Assemble** master tracks (`narration.wav`, `narration.mp3`, `words.json` with `@token` dedup, `music.mp3`/`ambience.mp3`, procedural `sfx-*.wav`, and canonical **`timeline.json`**) in ~1–2 seconds.
4. Changing a pause, scene lead-in, music volume, or silence drop **never re-runs TTS** — it only shifts timestamps in `timeline.json` and re-assembles.
5. Future Stage 5 (GiveMotion) reads `timeline.json` + `words.json`, supporting both explainer `@word` choreography and serialized scene-by-scene approval.

---

## 3. TTS Engine Research & Hardware Reality (Late 2026)

**Workstation Profile:** Windows 11, AMD Ryzen 5 6600H, NVIDIA RTX 3050 Laptop (4096 MiB total / **~3040 MiB free**), Python `torch 2.12.0+cpu` (`cuda: False`), `onnxruntime 1.24.3` (CPU).

| Engine                                                                                                                         | Cost / Limits                                                                                                                               | Expressiveness & Emotion                                                                                                               | Local / Cloud                                                                                            | Role in Jollowframe                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| **`gemini-tts`** (`google/gemini-3.8-flash-lite-tts` / `google/gemini-2.5-flash-preview-tts` via OmniRoute `/v1/audio/speech`) | **Strict free tier: ~3 RPM / 10 RPD!** _(must batch 1 full script = 1 request + auto-slice by Whisper timestamps, NOT 1 request per line!)_ | **Best-in-class** — natural breaths, cadence, accepts natural-language `instructions` (tone/delivery/emotion)                          | Cloud (OmniRoute)                                                                                        | **Hero / Final takes** — 10 RPD covers up to ~10 videos/day when batched per script |
| **`edge-tts`** (Python package installed)                                                                                      | Free (Microsoft Neural cloud wrapper)                                                                                                       | Clean broadcast quality; supports per-line `rate` & `pitch`, no true emotion prompts                                                   | Cloud                                                                                                    | **Unlimited free neural fallback & character voices** (`ep-01`)                     |
| **`kokoro-onnx`** (`~/.cache/kokoro`, installed)                                                                               | Unlimited free                                                                                                                              | Very crisp for 82M params, limited emotion (driven by voice profile + speed + FX)                                                      | Local CPU (~1–2s/line)                                                                                   | **Fast unlimited scratch tracks & reliable offline fallback**                       |
| **Qwen3-TTS 1.7B Q5_K (`speech.cpp v0.20.0` Vulkan — INSTALLED!)**                                                             | Unlimited free (Apache 2.0)                                                                                                                 | **Supports `--instructions`** (emotion/tone/acting!) + natural breaths & pauses (`ryan`, `aiden`, `dylan`, `eric`, `serena`, `vivian`) | **Local RTX 3050 Vulkan** (`1.57 GB` GGUF, loaded in `1.86s`, **`7.04s` audio in `2.68s` / `RTFx 2.6`**) | **#2 Priority** — default unlimited local GPU engine (replaced 0.6B)                |
| **F5-TTS (INT8 ONNX)**                                                                                                         | Unlimited free (check weights license — CC-BY-NC historically)                                                                              | Great natural flow + zero-shot cloning (cloning a great reference voice helps humanize delivery)                                       | Local GPU (~1.2–1.8 GB INT8; FP16 ~2–3 GB risks spilling over 3 GB free!)                                | Viable _only_ quantized + DirectML/CUDA; CPU-only RTF is >1.0–2.0 (slow)            |
| **Pocket-TTS (Kyutai, ~100M)**                                                                                                 | Unlimited free                                                                                                                              | CPU-first (~240 MB) + zero-shot cloning; slightly more flexible than Kokoro for custom voices, less dramatic than Gemini/Qwen3         | Local CPU                                                                                                | Lightweight cloning option                                                          |
| **KittenTTS (15M–80M) / Non-ML generators**                                                                                    | Unlimited free                                                                                                                              | Smaller than Kokoro, **not** more human (rule-based/formant sounds much more robotic)                                                  | Local CPU / Browser                                                                                      | Skip — wrong tradeoff for YouTube Shorts                                            |
| **Chatterbox Turbo (~3B) / Orpheus (~3B)**                                                                                     | Unlimited free                                                                                                                              | Top local emotion tags (`[laughs]`, `[sigh]`)                                                                                          | Needs >4 GB VRAM                                                                                         | Too heavy for 4 GB Laptop GPU without heavy quantization                            |

> **Important Gemini TTS Quota Note:** Sending **1 request per narration line** burns ~8–12 RPD and exhausts the free tier on **one video**. Upgrading `audio.ts` to **1 batched request per video + automatic `faster-whisper` line slicing** turns 10 RPD into **up to 10 expressive videos/day** (with `kokoro-onnx` / `edge-tts` for per-line retakes & scratch runs).

### Why Earlier Videos (001–006) Felt Slightly "AI"

- Single monolithic `kokoro-onnx` take with flat speed and no natural-language emotion prompting.
- Fixed short pauses (`0.14–0.30s`) with no dramatic breaths (`leadInSec` / longer pre-twist beats).
- Switching hero takes to **`gemini-tts` with `delivery` + `directionNote` passed as `instructions`**, paired with intentional pauses and music silence drops, addresses the biggest gap without adding fragile SSML tags inside caption text.
- **Keep spoken text clean (no SSML inside script text)** so burned-in captions and `words.json` stay spotless; rely on per-line `delivery`, `directionNote`, `leadInSec`, `pauseAfterSec`, and punctuation (`...`, `—`).

---

## 4. OmniRoute Combos & Fact-Grounding

- **`narration-free`** (verified 8-model priority fallback across 6 providers):
  `groq/qwen/qwen3.8-27b` → `cohere/command-a-03-2025` → `gemini/gemini-3.1-flash-lite` → `cloudflare-ai/@cf/meta/llama-3.3-70b-instruct-fp8-fast` → `cloudflare-ai/@cf/mistralai/mistral-small-3.1-24b-instruct` → `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free` → `nvidia/nvidia/nemotron-3-ultra-550b-a55b` → `gemini/gemini-3-flash-preview`.
- **Dead entries noticed in older `ideas-free` (to clean up later):** `gemini/gemini-2.5-flash` (404), `groq/qwen/qwen3.6-27b` (404), `sambanova/Meta-Llama-3.3-70B-Instruct` (410), `nvidia/google/gemma-4-31b-it` (410 EOL), `kg/*` (401 expired).
- **Fact-Grounding:** Early `gpt-oss-120b` ideas hallucinated fake science and echoed placeholder source names (`NOAA`, `Peer-reviewed journal`, `Museum archive`). OmniRoute `/v1/search` (`tavily-search`, `parallel-search`, `keenable-search`) is now wired into Ideas (optional toggle) and Studio Concept **Verify** (auto-strips placeholder labels when real URLs return).

---

## 5. Deferred Backlog: The 3,000+ Shorts / 77% Format & First-Frame Finding

User note from an analysis of 3,000+ Shorts comparing 1M+ hits vs 1k-view videos:

- **Posting time, duration, hashtags, and even animation polish mattered far less than two things (present in ~77% of 1M+ hits):**
  1. **Recognizable, repeatable Channel Format** (consistent premise structure / visual signature viewers recognize instantly).
  2. **The First Frame / First 1–3 Seconds** (hook clarity + instant visual contrast/motion).
- **Honest status right now:**
  - _Using:_ 0–3s three-track Hook Lab (spoken ≤12 words + muted-first OST + moving Frame 0), anti-slop lint, and `comments-decide-horror-comedy` rules.
  - _Not using yet:_ A **locked per-channel Signature Format & Frame-0 Template** in `channel.json` (plus trend-aware topic research fed into `/ideas`). For example, `teeny-tiny-rabbit-holes` currently varies format & visual language widely per video — which is great visually, _but_ makes the first frame less recognizable as a returning series.
- **Planned revisit (after Audio & Video tabs are solid):**
  1. Add a `signatureFormat` & `frameZeroTemplate` block per channel in `channel.json` and feed it into Idea Generation + Hook Lab + Stage 5 GiveMotion.
  2. Add trend-signal research via OmniRoute `/v1/search` into `/ideas` (e.g., querying breakout topics/angles in the channel's niche rather than blank-slate brainstorming).
  3. Add a post-publish feedback loop pulling real YouTube stats (`views`, `likes`, `comments` — already synced!) back into Idea Generation so winning formats/angles compound automatically.

---

## 7. Non-Speech Audio Upgrade (SoundFont + CC0 SFX + DSP)

- **SoundFont2 (`GeneralUser-GS.sf2` v2.0.3, 30.8 MB)** saved in `global/assets/audio/soundfonts/` (license permits unrestricted private/commercial music creation). Rendered in-process via `tinysoundfont 0.3.7` at 48 kHz stereo — zero external binaries, zero VRAM, automatic mood-based GM instrument selection (`Marimba`, `Tine Electric Piano`, `Music Box`, `Slow Strings`, `Warm Pad`, `Finger Bass`, `Standard 1` drums), real chord progression parsing, and Schroeder stereo reverb.
- **CC0 SFX pack (89 curated files, 1.57 MB)** from Kenney.nl (`Interface`, `Impact`, `RPG`, `Digital Audio`, all CC0 1.0 Universal) in `global/assets/audio/sfx/{impact,transition,foley,ui,comedic,sting}/` with `LICENSE-CC0.txt` + `manifest.json`. `studio_audio.py` scores cue `prompt` + `fileName` keywords (e.g. `door`, `book`, `glass`, `bell`, `click`, `whoosh`) and normalizes hits to 48 kHz mono WAV.
- **Upgraded NumPy/SciPy DSP fallback:** FFT pink noise (1/f), high-passed Brownian noise (1/f²), Butterworth bandpass/lowpass filters, Karplus-Strong plucked strings, and stereo Schroeder reverb.
- **Backward compatibility:** Existing `procedural_groove` projects automatically render through `GeneralUser-GS.sf2` (falling back to Karplus-Strong DSP if missing). Added `soundfont_cinematic` mode for dark/epic scoring.

## 8. AI Prompt Payload Budget (Measured 2026-12-19)

All stages stay comfortably well within free-tier LLM context limits (`skills.ts` enforces hard char caps per skill, `research.ts` caps at 6 snippets × 420 chars, `ideas.ts` caps avoid-list at 60 titles):

- **Ideas:** ~2.4–4.2k chars of skills (+ up to 1.6k channel skill) + ≤ 2.5k research + ≤ 1.8k titles/story → **~1.5–2.3k input tokens** (well under limits).
- **Narration:** ~4.5–4.9k chars of skills (+ up to 1.8k channel skill) + ≤ 2.5k research + brief/rules → **~2.0–2.8k input tokens** (well under limits).
- **AV Blueprint:** ~3.6k chars of skills (+ up to 1.8k channel skill) + ~1.5k timed script + ~2.0k JSON schema → **~2.1–2.7k input tokens** (well under limits).
- **Gemini TTS (batched):** ~100–160 spoken words + short acting instruction → **~200–300 input tokens**, **1 API call per video** when speakers share model + voice.

- **`video-free`** rebuilt as a Gemini-first large-context priority fallback: `gemini/gemini-3-flash-preview` → `openrouter/google/gemini-3-flash-preview` → `openrouter/google/gemini-3.1-flash-lite` → `openrouter/qwen/qwen3.8-27b` → `openrouter/openai/gpt-oss-120b` → `openrouter/deepseek/deepseek-v3.2`. Removed LM Arena (403/reCAPTCHA), Nara (404 model ID), Cloudflare 6K prompt limit, and Groq on this chain due 7K/8K TPM limits; Gemini/Qwen/OpenRouter members are the reliable 100K+ context fallbacks.
- **Video composition:** prompt includes full AV Blueprint, timeline, scene spans, SFX, givemotion skill, and optional repair HTML. Gemini has enough context and output budget for the composition/repair flow; keep output compact (450–800 lines). Continuation and repair calls remain available if a model truncates.

---

## Routing policy

Keep dedicated stage combos for routine requests. For Ideas, Narration, AV Blueprint, Publish, and Thumbnail, use `ideas-free`, `narration-free`, `av-blueprint-free`, `publish-free`, and `thumb-free` respectively. Direct high-capacity models are reserved for manual testing or only the `video-free` combo. This avoids unnecessary quota usage and provider switching without reducing quality for small JSON/script prompts.

- **Task-specific routine combos (audited against the live OmniRoute catalog):**
  - `ideas-free`: `groq/qwen/qwen3.8-27b` → `gemini/gemini-3.1-flash-lite` → `groq/openai/gpt-oss-120b` → `gemini/gemini-3-flash-preview` → `cfp/meta-llama/llama-3.3-70b-instruct-fp8-fast`. Fast topic/angle exploration with low token cost.
  - `narration-free`: `groq/qwen/qwen3.8-27b` → `groq/openai/gpt-oss-120b` → `gemini/gemini-3.1-flash-lite` → `gemini/gemini-3-flash-preview` → `openrouter/google/gemini-3.1-flash-lite`. Balanced for clean timed short-script JSON and natural narration.
  - `av-blueprint-free`: `groq/openai/gpt-oss-120b` → `groq/qwen/qwen3.8-27b` → `gemini/gemini-3.1-flash-lite` → `gemini/gemini-3-flash-preview` → `openrouter/deepseek/deepseek-v3.2`. High-importance structured JSON stage: valid scenes/specs first, style second.
  - `publish-free`: `groq/qwen/qwen3.8-27b` → `gemini/gemini-3.1-flash-lite` → `groq/openai/gpt-oss-20b` → `cfp/openai/gpt-oss-20b` → `cloudflare-ai/@cf/mistralai/mistral-small-3.1-24b-instruct`. Tiny title/description/tag JSON.
  - `thumb-free`: `groq/qwen/qwen3.8-27b` → `gemini/gemini-3.1-flash-lite` → `groq/openai/gpt-oss-20b` → `cfp/zai-org/glm-4.7-flash` → `cloudflare-ai/@cf/mistralai/mistral-small-3.1-24b-instruct`. Tiny 2–4 word concept JSON.
  - `video-free`: large-context HTML composition chain; see the 131K routing entry below.
  - `coding-mega`: `openrouter/qwen/qwen3-coder` → `openrouter/mistralai/codestral-2508` → `groq/openai/gpt-oss-120b` → `openrouter/deepseek/deepseek-v3.2` → `openrouter/minimax/minimax-m3` → `mmcode/MiniMax-M3.1-Flash`. Added to OpenCode as default `omniroute/coding-mega`.
- **Importance order:** Video composition is the highest-risk generation stage, AV Blueprint is second, Narration and Ideas are moderate, while Publish and Thumbnail are low-risk/tiny-output and should remain on fast/free combos. Tone/style matters most for narration; validity/consistency matters most for AV/Video.
- **Built-in `auto/best-free` fix:** no longer used as a routine studio route. It remains available as a manual OmniRoute alias, but dedicated stage combos own provider fallback to prevent slow broad routing and dead-provider probing.
- **Fact-Grounding:** Keep OmniRoute `/v1/search` for Ideas and Studio Concept; web verification does not require a highest-tier text model.
