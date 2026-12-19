"""Local Kokoro ONNX narration + faster-whisper timings & medieval-groove music/SFX for Short 006."""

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

OUT_DIR = Path(__file__).resolve().parent.parent / "projects" / "006-dancing-plague-1518" / "assets"
MODEL_DIR = Path(os.path.expanduser("~/.cache/kokoro"))

LINES = [
    ("In July 1518, a woman stepped into a street in Strasbourg and started dancing,", 0.14, 1),
    ("and didn't stop for days.", 0.28, 1),
    ("Within a week, 34 people had joined her.", 0.20, 2),
    ("Within a month, hundreds were dancing uncontrollably—no music, no TikTok, just pure medieval cardio.", 0.28, 2),
    ("People literally danced until their feet bled and they collapsed from exhaustion.", 0.30, 3),
    ("So city officials panicked and came up with a brilliant cure...", 0.26, 4),
    ("more dancing.", 0.28, 4),
    ("They built a wooden stage and hired professional musicians, which immediately backfired.", 0.30, 4),
    ("Today historians blame mass psychogenic illness triggered by extreme famine and stress,", 0.22, 5),
    ("proof that in 1518,", 0.20, 5),
    ("the human brain turned panic into a flash mob.", 0.55, 5),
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
    bpm = 124.0
    beat_sec = 60.0 / bpm

    # Comedy pause right before "more dancing."
    t_pause = next((x["start"] for x in timings if x["word"].lower().startswith("more")), total_dur * 0.55) - 0.35
    t_back = t_pause + 1.05

    # Medieval Dorian lute-harpsichord groove: Dm -> C -> Bb -> A7
    prog = [
        [146.83, 220.00, 293.66, 349.23],
        [130.81, 196.00, 261.63, 329.63],
        [116.54, 174.61, 233.08, 293.66],
        [110.00, 164.81, 220.00, 277.18],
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
            env = np.minimum(1.0, loc / 0.14) * np.minimum(1.0, np.maximum(0.0, (t1 - t[m]) / 0.20))
            pad[m] += sum(0.22 * np.sin(2 * np.pi * f * loc) for f in freqs[:3]) * env

    # Bouncy lute/harpsichord 8th notes
    lute = np.zeros_like(t)
    step = beat_sec / 2
    notes = [587.33, 659.25, 698.46, 587.33, 523.25, 587.33, 440.00, 554.37]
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
        amp = 0.30 if i % 2 == 0 else 0.18
        lute[i0:i1] += amp * np.exp(-loc * 15.0) * (np.sin(2 * np.pi * f * loc) + 0.25 * np.sin(2 * np.pi * 2 * f * loc))

    # Tambourine-style frame drum thump
    kick = np.zeros_like(t)
    for b in range(int(dur / beat_sec)):
        ts = b * beat_sec
        i0 = int(ts * SR)
        ln = int(0.16 * SR)
        i1 = min(len(t), i0 + ln)
        if i1 <= i0:
            continue
        loc = np.arange(i1 - i0) / SR
        ph = 2 * np.pi * np.cumsum(98.0 * np.exp(-loc * 26.0) + 52.0) / SR
        kick[i0:i1] += 0.28 * np.exp(-loc * 18.0) * np.sin(ph)

    mix = 0.40 * pad + 0.42 * lute + 0.36 * kick
    pause_mask = np.ones_like(t)
    m_out = (t >= t_pause - 0.12) & (t < t_pause)
    pause_mask[m_out] = np.linspace(1.0, 0.08, int(np.sum(m_out)))
    m_low = (t >= t_pause) & (t < t_back)
    pause_mask[m_low] = 0.08
    m_in = (t >= t_back) & (t < t_back + 0.35)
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

    # 1. Footstep tap / pop (Scene 1)
    d = 0.28
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    save_sfx("sfx-step.wav", np.exp(-tt * 20) * np.sin(2 * np.pi * np.cumsum(240 + 480 * (tt / d)) / SR))

    # 2. Crowd swell / drum roll (Scene 2)
    d = 0.65
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    save_sfx("sfx-crowd.wav", sum(np.exp(-np.maximum(0, tt - k * 0.12) * 28) * np.sin(2 * np.pi * (180 + k * 45) * np.maximum(0, tt - k * 0.12)) for k in range(5)))

    # 3. Collapse thud (Scene 3)
    d = 0.45
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    save_sfx("sfx-thud.wav", np.exp(-tt * 14) * np.sin(2 * np.pi * np.cumsum(150 - 95 * (tt / d)) / SR))

    # 4. Trumpet / brass fanfare fail (Scene 4)
    d = 0.70
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    save_sfx("sfx-fanfare.wav", np.exp(-tt * 4.5) * (np.sin(2 * np.pi * 440 * tt) + 0.6 * np.sin(2 * np.pi * 554.37 * tt) + 0.3 * np.sin(2 * np.pi * 880 * tt)))

    # 5. Flash mob finale chord (Scene 5)
    d = 0.95
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    save_sfx("sfx-finale.wav", np.exp(-tt * 3.2) * (np.sin(2 * np.pi * 293.66 * tt) + np.sin(2 * np.pi * 440 * tt) + np.sin(2 * np.pi * 587.33 * tt)))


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
        samples, seg_sr = kokoro.create(text, voice=voice, speed=1.16, lang="en-us")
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
