"""Local Kokoro ONNX narration + faster-whisper timings & Arctic/comedy SFX/music for Short 004 (Greenland Shark)."""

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

OUT_DIR = Path(__file__).resolve().parent.parent / "projects" / "004-greenland-shark" / "assets"
MODEL_DIR = Path(os.path.expanduser("~/.cache/kokoro"))

# (text, pause_after_sec, scene_id)
LINES = [
    ("There is a shark swimming in the Arctic right now", 0.14, 1),
    ("that was probably born before the United States existed.", 0.28, 1),
    ("Meet the Greenland shark.", 0.20, 2),
    ("It lives in near-freezing water and moves so slowly it looks like it forgot why it swam into the room.", 0.28, 2),
    ("It grows less than a centimeter a year,", 0.16, 3),
    ("and doesn't even hit adulthood until around age 150.", 0.22, 3),
    ("Imagine still living with your parents in your 140s.", 0.30, 3),
    ("To figure out how old they are, scientists radiocarbon-dated proteins locked inside their eyeballs,", 0.18, 4),
    ("using trace radiation from 1950s nuclear tests.", 0.28, 4),
    ("The result? Lifespans of 250 to over 400 years,", 0.16, 5),
    ("making them the longest-lived vertebrates on Earth.", 0.28, 5),
    ("And the weirdest part?", 0.18, 6),
    ("Most of them are nearly blind from a parasite that literally latches onto their eyes.", 0.28, 6),
    ("Yet they still hunt seals and squid in pitch darkness.", 0.32, 7),
    ("No rush, no vision,", 0.22, 7),
    ("just 400 years of vibes.", 0.55, 7),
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


def align_segment_words(
    script_text: str, whisper_words: list[tuple[str, float, float]], seg_start: float, seg_end: float
) -> list[dict]:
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


def make_music_and_sfx(total_dur: float, timings: list[dict]) -> None:
    SR = 48000
    dur = total_dur + 1.5
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    bpm = 112.0
    beat_sec = 60.0 / bpm

    # Comedy beat-drop before "No rush, no vision, just 400 years of vibes."
    t_pause = next((x["start"] for x in timings if x["word"].lower().startswith("vibes")), total_dur - 2.0) - 1.3
    t_drop_back = t_pause + 1.15

    # Deep Arctic minor/curious groove: Dm9 -> Bbmaj7 -> Gm7 -> A7sus4
    prog = [
        [146.83, 220.00, 261.63, 329.63],
        [116.54, 174.61, 220.00, 293.66],
        [98.00, 196.00, 233.08, 293.66],
        [110.00, 164.81, 220.00, 293.66],
    ]
    bar_sec = beat_sec * 4
    pad = np.zeros_like(t)
    for rep in range(7):
        for idx, freqs in enumerate(prog):
            t0 = (rep * 4 + idx) * bar_sec
            t1 = t0 + bar_sec
            if t0 >= dur:
                continue
            m = (t >= t0) & (t < t1)
            loc = t[m] - t0
            env = np.minimum(1.0, loc / 0.22) * np.minimum(1.0, np.maximum(0.0, (t1 - t[m]) / 0.25))
            sig = sum(0.22 * np.sin(2 * np.pi * f * loc) for f in freqs[:3])
            pad[m] += sig * env

    # Plucky underwater marimba/kalimba 8th-note motif
    plucks = np.zeros_like(t)
    step = beat_sec / 2
    notes = [587.33, 659.25, 698.46, 587.33, 523.25, 587.33, 440.00, 523.25]
    for i in range(int(dur / step)):
        ts = i * step
        bar_i = int(ts / bar_sec) % 4
        i0 = int(ts * SR)
        ln = int(0.18 * SR)
        i1 = min(len(t), i0 + ln)
        if i1 <= i0:
            continue
        loc = np.arange(i1 - i0) / SR
        f = notes[(i + bar_i) % len(notes)]
        amp = 0.30 if i % 2 == 0 else 0.16
        plucks[i0:i1] += amp * np.exp(-loc * 14.0) * (np.sin(2 * np.pi * f * loc) + 0.15 * np.sin(4 * np.pi * f * loc))

    # Soft deep kick
    kick = np.zeros_like(t)
    for b in range(int(dur / beat_sec)):
        ts = b * beat_sec
        i0 = int(ts * SR)
        ln = int(0.18 * SR)
        i1 = min(len(t), i0 + ln)
        if i1 <= i0:
            continue
        loc = np.arange(i1 - i0) / SR
        ph = 2 * np.pi * np.cumsum(82.0 * np.exp(-loc * 24.0) + 42.0) / SR
        kick[i0:i1] += 0.25 * np.exp(-loc * 16.0) * np.sin(ph)

    mix = 0.44 * pad + 0.36 * plucks + 0.35 * kick
    pause_mask = np.ones_like(t)
    m_out = (t >= t_pause - 0.15) & (t < t_pause)
    pause_mask[m_out] = np.linspace(1.0, 0.08, int(np.sum(m_out)))
    m_low = (t >= t_pause) & (t < t_drop_back)
    pause_mask[m_low] = 0.08
    m_in = (t >= t_drop_back) & (t < t_drop_back + 0.45)
    pause_mask[m_in] = np.linspace(0.08, 1.0, int(np.sum(m_in)))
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

    rng = np.random.default_rng(42)

    # 1. Deep bubble pop (Scene 1)
    d = 0.35
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    save_sfx("sfx-bubble.wav", np.exp(-tt * 15) * np.sin(2 * np.pi * np.cumsum(180 + 520 * (tt / d)) / SR))

    # 2. Timeline rewind whoosh-tick (Scene 1 -> 2)
    d = 0.55
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    ticks = sum(np.exp(-np.maximum(0, tt - k * 0.08) * 55) * np.sin(2 * np.pi * (900 - k * 80) * np.maximum(0, tt - k * 0.08)) for k in range(6))
    save_sfx("sfx-clock.wav", ticks)

    # 3. Geiger / radiocarbon clicks (Scene 4)
    d = 0.85
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    geiger = np.zeros_like(tt)
    for click_t in [0.05, 0.14, 0.19, 0.31, 0.42, 0.47, 0.61, 0.74]:
        m = tt >= click_t
        geiger[m] += np.exp(-(tt[m] - click_t) * 140) * rng.normal(0, 1, int(np.sum(m)))
    save_sfx("sfx-geiger.wav", geiger)

    # 4. Squishy parasite latch (Scene 6)
    d = 0.32
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    save_sfx("sfx-splat.wav", np.exp(-tt * 18) * np.sin(2 * np.pi * np.cumsum(440 - 260 * (tt / d)) / SR))

    # 5. Deep sonar ping + warm chord (Scene 7)
    d = 1.1
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    ping = np.exp(-tt * 4.5) * np.sin(2 * np.pi * 1046.5 * tt) + 0.35 * np.exp(-np.maximum(0, tt - 0.12) * 3.0) * (
        np.sin(2 * np.pi * 293.66 * tt) + np.sin(2 * np.pi * 440.0 * tt) + np.sin(2 * np.pi * 587.33 * tt)
    )
    save_sfx("sfx-sonar.wav", ping)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    kokoro = Kokoro(str(MODEL_DIR / "kokoro-v1.0.onnx"), str(MODEL_DIR / "voices-v1.0.bin"))
    voices = set(kokoro.get_voices())
    voice = "am_michael" if "am_michael" in voices else "am_adam"
    sr = 24000
    t_cursor = 0.18
    chunks = [np.zeros(int(t_cursor * sr), dtype=np.float32)]
    placed: list[tuple[float, float, str, int]] = []
    scene_starts: dict[int, float] = {}

    for text, pause_after, scene_id in LINES:
        samples, seg_sr = kokoro.create(text, voice=voice, speed=1.14, lang="en-us")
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
    print(f"Voice: {voice} | Scene cuts: {scene_starts} | Total duration: {total_dur:.2f}s")

    raw_wav = OUT_DIR / "narration_raw.wav"
    final_wav = OUT_DIR / "narration.wav"
    final_mp3 = OUT_DIR / "narration.mp3"
    sf.write(raw_wav, np.concatenate(chunks), sr)

    subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(raw_wav),
            "-af", "loudnorm=I=-16:TP=-1.5:LRA=7", "-ar", "48000", "-ac", "1", str(final_wav),
        ],
        check=True,
    )
    subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(final_wav),
            "-c:a", "libmp3lame", "-b:a", "192k", str(final_mp3),
        ],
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
    make_music_and_sfx(total_dur, words_out)
    print(f"Saved {final_mp3}, words.json ({len(words_out)} words), music.mp3, and 5 SFX wavs.")


if __name__ == "__main__":
    main()
