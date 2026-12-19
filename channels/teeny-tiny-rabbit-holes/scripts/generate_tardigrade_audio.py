"""Local Kokoro ONNX (af_heart female) narration + faster-whisper timings & playful SFX/music for Tardigrade Short 003."""

from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf
from faster_whisper import WhisperModel
from kokoro_onnx import Kokoro

OUT_DIR = Path("assets/tardigrade")
MODEL_DIR = Path(os.path.expanduser("~/.cache/kokoro"))

# EXACT user-supplied narration (zero rewrites!), grouped with natural documentary pauses.
# Phonetic hints used only where TTS pronunciation benefits (none needed except crisp pacing pauses).
LINES = [
    ("Meet the tardigrade.", 0.24, 1),
    ("It's a tiny animal that looks like a gummy bear with eight legs.", 0.22, 2),
    ("And somehow, it's one of Earth's toughest survivors.", 0.24, 3),
    ("When things get bad, it has a ridiculous strategy.", 0.18, 4),
    ("It loses almost all its water, curls into a tiny ball, and practically shuts itself down.", 0.24, 4),
    ("Scientists call this state cryptobiosis.", 0.18, 5),
    ("Its metabolism can become so low that it's almost undetectable.", 0.24, 5),
    ("Freezing? It can survive certain freezing conditions.", 0.18, 6),
    ("Extreme dehydration? Also possible.", 0.24, 6),
    ("Scientists have even sent these little guys into space.", 0.26, 7),
    ("But here's the catch.", 0.18, 8),
    ("They're not immortal. Extreme sunlight and radiation can still kill them.", 0.30, 8),
    ("Basically, this animal's survival strategy is to turn itself off...", 0.38, 9),
    ("And wait for the universe to calm down.", 0.55, 9),
]


def trim_silence(samples: np.ndarray, sr: int, threshold: float = 0.004, pad_ms: int = 24) -> np.ndarray:
    mask = np.abs(samples) > threshold
    if not np.any(mask):
        return samples
    pad = int(sr * pad_ms / 1000)
    i0 = max(0, int(np.argmax(mask)) - pad)
    i1 = min(len(samples), len(samples) - int(np.argmax(mask[::-1])) + pad)
    out = samples[i0:i1].copy()
    fade = min(int(sr * 0.015), len(out) // 4)
    if fade > 0:
        out[:fade] *= np.linspace(0.0, 1.0, fade, dtype=out.dtype)
        out[-fade:] *= np.linspace(1.0, 0.0, fade, dtype=out.dtype)
    return out


def normalize_token(w: str) -> str:
    return re.sub(r"[^a-z0-9]", "", w.lower())


def align_segment_words(script_text: str, whisper_words: list[tuple[str, float, float]], seg_start: float, seg_end: float) -> list[dict]:
    raw_tokens = script_text.replace("...", " ").replace("—", " ").split()
    clean_script = [t.strip(".,!?;:\"'()[]{}") for t in raw_tokens if t.strip(".,!?;:\"'()[]{}")]
    if not whisper_words:
        step = (seg_end - seg_start) / max(1, len(clean_script))
        return [
            {"word": w, "start": round(seg_start + i * step, 3), "end": round(seg_start + (i + 0.9) * step, 3)}
            for i, w in enumerate(clean_script)
        ]

    aligned = []
    wi = 0
    nw = len(whisper_words)
    for idx, sw in enumerate(clean_script):
        norm_s = normalize_token(sw)
        if wi < nw:
            best_j = wi
            for j in range(wi, min(nw, wi + 3)):
                nw_tok = normalize_token(whisper_words[j][0])
                if nw_tok == norm_s or (norm_s and nw_tok and (norm_s.startswith(nw_tok) or nw_tok.startswith(norm_s))):
                    best_j = j
                    break
            st = max(seg_start, whisper_words[best_j][1])
            en = min(seg_end, max(st + 0.06, whisper_words[best_j][2]))
            if ("-" in sw) and best_j + 1 < nw:
                next_norm = normalize_token(whisper_words[best_j + 1][0])
                if next_norm and next_norm in norm_s:
                    en = min(seg_end, max(en, whisper_words[best_j + 1][2]))
                    best_j += 1
            wi = best_j + 1
        else:
            prev_end = aligned[-1]["end"] if aligned else seg_start
            rem = max(1, len(clean_script) - idx)
            slot = max(0.08, (seg_end - prev_end) / rem)
            st = prev_end
            en = min(seg_end, st + slot * 0.9)
        aligned.append({"word": sw, "start": round(st, 3), "end": round(en, 3)})

    for i in range(len(aligned)):
        if i > 0 and aligned[i]["start"] < aligned[i - 1]["end"]:
            aligned[i]["start"] = aligned[i - 1]["end"]
        if aligned[i]["end"] <= aligned[i]["start"]:
            aligned[i]["end"] = round(aligned[i]["start"] + 0.06, 3)
    return aligned


def make_music_and_sfx(total_dur: float, scene_starts: dict[int, float], timings: list[dict]) -> None:
    SR = 48000
    dur = total_dur + 1.5
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    bpm = 118.0
    beat_sec = 60.0 / bpm

    # Playful, curious documentary marimba/plucked kalimba-style groove + warm bass pad
    # Drop out briefly around the "Basically... turn itself off..." pause before finale punchline!
    t_off_pause = next((x["start"] for x in timings if x["word"].lower().startswith("wait")), total_dur - 3.0) - 0.55
    t_revive = next((x["end"] for x in timings if x["word"].lower().startswith("wait")), total_dur - 2.0)

    # Harmonic progression: Cmaj7 -> Am7 -> Fmaj7 -> G6
    prog = [
        [130.81, 261.63, 329.63, 392.00, 493.88],
        [110.00, 220.00, 261.63, 329.63, 392.00],
        [87.31, 174.61, 261.63, 329.63, 440.00],
        [98.00, 196.00, 293.66, 329.63, 440.00],
    ]
    bar_sec = beat_sec * 4
    pad = np.zeros_like(t)
    for rep in range(5):
        for idx, freqs in enumerate(prog):
            t0 = (rep * 4 + idx) * bar_sec
            t1 = t0 + bar_sec
            if t0 >= dur:
                continue
            m = (t >= t0) & (t < t1)
            loc = t[m] - t0
            env = np.minimum(1.0, loc / 0.18) * np.minimum(1.0, np.maximum(0.0, (t1 - t[m]) / 0.25))
            sig = np.zeros_like(loc)
            for f in freqs[:3]:
                sig += 0.24 * np.sin(2 * np.pi * f * loc)
            pad[m] += sig * env

    # Playful marimba pizzicato melody on 8th notes
    marimba = np.zeros_like(t)
    step = beat_sec / 2
    notes = [523.25, 659.25, 783.99, 659.25, 587.33, 659.25, 523.25, 440.00]
    for i in range(int(dur / step)):
        ts = i * step
        bar_i = int(ts / bar_sec) % 4
        i0 = int(ts * SR)
        ln = int(0.16 * SR)
        i1 = min(len(t), i0 + ln)
        if i1 <= i0:
            continue
        loc = np.arange(i1 - i0) / SR
        f = notes[(i + bar_i) % len(notes)]
        amp = 0.34 if i % 2 == 0 else 0.18
        marimba[i0:i1] += amp * np.exp(-loc * 16.0) * (np.sin(2 * np.pi * f * loc) + 0.18 * np.sin(4 * np.pi * f * loc))

    # Crisp soft beat thump + brush shaker
    kick = np.zeros_like(t)
    for b in range(int(dur / beat_sec)):
        ts = b * beat_sec
        i0 = int(ts * SR)
        ln = int(0.18 * SR)
        i1 = min(len(t), i0 + ln)
        if i1 <= i0:
            continue
        loc = np.arange(i1 - i0) / SR
        ph = 2 * np.pi * np.cumsum(90.0 * np.exp(-loc * 26.0) + 46.0) / SR
        kick[i0:i1] += 0.28 * np.exp(-loc * 18.0) * np.sin(ph)

    mix = 0.45 * pad + 0.38 * marimba + 0.38 * kick
    # Dramatic comedy beat-drop pause right before the final joke ("...and wait for the universe to calm down")
    pause_mask = np.ones_like(t)
    fade_out_m = (t >= t_off_pause - 0.15) & (t < t_off_pause)
    pause_mask[fade_out_m] = np.linspace(1.0, 0.08, int(np.sum(fade_out_m)))
    silent_m = (t >= t_off_pause) & (t < t_revive + 0.25)
    pause_mask[silent_m] = 0.08
    fade_in_m = (t >= t_revive + 0.25) & (t < t_revive + 0.65)
    pause_mask[fade_in_m] = np.linspace(0.08, 1.0, int(np.sum(fade_in_m)))
    mix *= pause_mask

    wav_m = OUT_DIR / "music.wav"
    mp3_m = OUT_DIR / "music.mp3"
    sf.write(wav_m, (mix / max(1e-6, np.max(np.abs(mix))) * 0.78).astype(np.float32), SR)
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(wav_m), "-c:a", "libmp3lame", "-b:a", "192k", str(mp3_m)],
        check=True,
    )
    wav_m.unlink(missing_ok=True)

    def save_sfx(name: str, data: np.ndarray) -> None:
        pk = np.max(np.abs(data))
        if pk > 0:
            data = data / pk * 0.80
        sf.write(OUT_DIR / name, data.astype(np.float32), SR)

    rng = np.random.default_rng(7)
    # 1. Plop / bubble pop (Scene 1 tardigrade appears)
    d = 0.28
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    save_sfx("sfx-pop.wav", np.exp(-tt * 18) * np.sin(2 * np.pi * np.cumsum(260 + 650 * (tt / d)) / SR))

    # 2. Switch click-clunk (Scene 4 OFF switch)
    d = 0.22
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    click = np.exp(-tt * 65) * np.sin(2 * np.pi * 1400 * tt) + 0.6 * np.exp(-np.maximum(0, tt - 0.04) * 55) * np.sin(2 * np.pi * 420 * tt)
    save_sfx("sfx-switch.wav", click)

    # 3. Crystalline ice freeze crackle (Scene 6 freezing)
    d = 0.75
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    ice = sum(np.exp(-np.maximum(0, tt - k * 0.05) * 9.0) * np.sin(2 * np.pi * f * np.maximum(0, tt - k * 0.05)) for k, f in enumerate([2200, 2960, 3520, 4400]))
    save_sfx("sfx-ice.wav", ice)

    # 4. Space shimmer whoosh (Scene 7 transition)
    d = 0.85
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    env = np.sin(np.pi * tt / d)
    space = env * (0.4 * np.sin(2 * np.pi * (320 + 280 * tt / d) * tt) + 0.3 * np.sin(2 * np.pi * 880 * tt)) + 0.25 * np.convolve(rng.normal(0, 1, len(tt)), np.ones(36) / 36, mode="same") * env
    save_sfx("sfx-space.wav", space)

    # 5. Water drop plink + happy chord (Scene 9 revival!)
    d = 1.0
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    drop = np.exp(-tt * 14) * np.sin(2 * np.pi * np.cumsum(480 + 950 * (tt ** 0.7)) / SR)
    revive = drop + 0.45 * np.exp(-np.maximum(0, tt - 0.14) * 3.5) * (np.sin(2 * np.pi * 523.25 * tt) + np.sin(2 * np.pi * 659.25 * tt) + np.sin(2 * np.pi * 783.99 * tt))
    save_sfx("sfx-revive.wav", revive)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    kokoro = Kokoro(str(MODEL_DIR / "kokoro-v1.0.onnx"), str(MODEL_DIR / "voices-v1.0.bin"))
    sr = 24000
    t_cursor = 0.18
    chunks = [np.zeros(int(t_cursor * sr), dtype=np.float32)]
    placed: list[tuple[float, float, str, int]] = []
    scene_starts: dict[int, float] = {}

    for text, pause_after, scene_id in LINES:
        # Warm natural female narrator (af_heart) at natural, lively documentary pacing 1.18x
        samples, seg_sr = kokoro.create(text, voice="af_heart", speed=1.18, lang="en-us")
        assert seg_sr == sr
        samples = trim_silence(samples.astype(np.float32), sr)
        dur = len(samples) / sr
        seg_start = round(t_cursor, 3)
        seg_end = round(t_cursor + dur, 3)
        if scene_id not in scene_starts:
            scene_starts[scene_id] = max(0.0, round(seg_start - 0.14, 3))
        placed.append((seg_start, seg_end, text, scene_id))
        chunks.append(samples)
        chunks.append(np.zeros(int(pause_after * sr), dtype=np.float32))
        t_cursor += dur + pause_after
        print(f"  S{scene_id} [{seg_start:5.2f}s -> {seg_end:5.2f}s] ({dur:4.2f}s) {text}")

    scene_starts[1] = 0.0
    total_dur = round(t_cursor + 0.5, 2)
    print(f"Scene cuts: {scene_starts} | Total video duration target: {total_dur:.2f}s")

    raw_wav = OUT_DIR / "narration_raw.wav"
    final_wav = OUT_DIR / "narration.wav"
    final_mp3 = OUT_DIR / "narration.mp3"
    sf.write(raw_wav, np.concatenate(chunks), sr)

    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(raw_wav),
         "-af", "loudnorm=I=-16:TP=-1.5:LRA=7", "-ar", "48000", "-ac", "1", str(final_wav)],
        check=True,
    )
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(final_wav),
         "-c:a", "libmp3lame", "-b:a", "192k", str(final_mp3)],
        check=True,
    )
    raw_wav.unlink(missing_ok=True)

    whisper = WhisperModel("base.en", device="cpu", compute_type="int8")
    segs, _ = whisper.transcribe(str(final_wav), language="en", word_timestamps=True)
    w_words = [(w.word.strip(), float(w.start), float(w.end)) for s in segs if s.words for w in s.words]

    words_out: list[dict] = []
    counts: dict[str, int] = {}
    for seg_start, seg_end, text, _ in placed:
        seg_w = [w for w in w_words if (seg_start - 0.12) <= ((w[1] + w[2]) / 2) <= (seg_end + 0.15)]
        for item in align_segment_words(text, seg_w, seg_start, seg_end):
            tok_base = "@" + normalize_token(item["word"])
            c = counts.get(tok_base, 0) + 1
            counts[tok_base] = c
            item["token"] = tok_base if c == 1 else f"{tok_base}#{c}"
            words_out.append(item)

    (OUT_DIR / "words.json").write_text(json.dumps(words_out, indent=2) + "\n", encoding="utf-8")
    make_music_and_sfx(total_dur, scene_starts, words_out)
    print(f"Saved {final_mp3}, words.json ({len(words_out)} words), music.mp3, and 5 SFX wavs.")


if __name__ == "__main__":
    main()
