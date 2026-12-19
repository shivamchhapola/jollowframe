"""Local Kokoro ONNX (am_onyx) narration & faster-whisper word-timing generator for HD 189733 b."""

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

OUT_DIR = Path("assets/hd189733b")
MODEL_DIR = Path(os.path.expanduser("~/.cache/kokoro"))

# Natural conversational pacing (speed=1.0, never rushed), ~0.25-0.45s breath pauses between scenes.
# Phonetic hint "H D eighteen nine seven three three B" ensures crisp digit clarity in TTS,
# while canonical display script is preserved for captions and words.json.
LINES = [
    ("There's a planet where it might rain glass.", "There's a planet where it might rain glass.", 0.28),
    ("It's called HD 189733 b, a deep blue gas giant 63 light-years from Earth.", "It's called H D 18 97 33 b, a deep blue gas giant 63 light-years from Earth.", 0.28),
    ("From space it looks calm, yet its atmosphere nears 1,000 degrees Celsius.", "From space it looks calm, yet its atmosphere nears 1,000 degrees Celsius.", 0.28),
    ("Scientists think silicate particles there could condense into tiny glass droplets.", "Scientists think silicate particles there could condense into tiny glass droplets.", 0.28),
    ("Winds near 5,400 miles per hour could blast those droplets sideways.", "Winds near 5,400 miles per hour could blast those droplets sideways.", 0.35),
    ("A beautiful blue planet... with some of the most extreme weather we've ever discovered.", "A beautiful blue planet... with some of the most extreme weather we've ever discovered.", 0.45),
]


def trim_silence(samples: np.ndarray, sr: int, threshold: float = 0.004, pad_ms: int = 25) -> np.ndarray:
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
    script_text: str,
    whisper_words: list[tuple[str, float, float]],
    seg_start: float,
    seg_end: float,
) -> list[dict]:
    raw_tokens = script_text.replace("...", " ").replace("—", " ").split()
    clean_script = [t.strip(".,!?;:\"'()[]{}") for t in raw_tokens if t.strip(".,!?;:\"'()[]{}")]

    if not whisper_words:
        step = (seg_end - seg_start) / max(1, len(clean_script))
        return [
            {"word": w, "start": round(seg_start + i * step, 3), "end": round(seg_start + (i + 0.9) * step, 3)}
            for i, w in enumerate(clean_script)
        ]

    # Map words monotonically; if whisper splits numbers differently (e.g. 189733), distribute cleanly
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
            if ("-" in sw or sw.isdigit()) and best_j + 1 < nw:
                next_norm = normalize_token(whisper_words[best_j + 1][0])
                if next_norm and (next_norm in norm_s or next_norm.isdigit()):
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


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    kokoro = Kokoro(str(MODEL_DIR / "kokoro-v1.0.onnx"), str(MODEL_DIR / "voices-v1.0.bin"))
    sr = 24000
    t_cursor = 0.20
    chunks = [np.zeros(int(t_cursor * sr), dtype=np.float32)]
    placed: list[tuple[float, float, str]] = []

    for display_text, tts_text, pause_after in LINES:
        samples, seg_sr = kokoro.create(tts_text, voice="am_onyx", speed=1.02, lang="en-us")
        assert seg_sr == sr
        samples = trim_silence(samples.astype(np.float32), sr)
        dur = len(samples) / sr
        seg_start = round(t_cursor, 3)
        seg_end = round(t_cursor + dur, 3)
        placed.append((seg_start, seg_end, display_text))
        chunks.append(samples)
        chunks.append(np.zeros(int(pause_after * sr), dtype=np.float32))
        t_cursor += dur + pause_after
        print(f"  [{seg_start:5.2f}s -> {seg_end:5.2f}s] ({dur:4.2f}s) {display_text}")

    total_dur = round(t_cursor, 2)
    print(f"Total natural narration duration: {total_dur:.2f}s")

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
    for seg_start, seg_end, text in placed:
        seg_w = [w for w in w_words if (seg_start - 0.12) <= ((w[1] + w[2]) / 2) <= (seg_end + 0.15)]
        for item in align_segment_words(text, seg_w, seg_start, seg_end):
            tok_base = "@" + normalize_token(item["word"])
            c = counts.get(tok_base, 0) + 1
            counts[tok_base] = c
            item["token"] = tok_base if c == 1 else f"{tok_base}#{c}"
            words_out.append(item)

    (OUT_DIR / "words.json").write_text(json.dumps(words_out, indent=2) + "\n", encoding="utf-8")
    print(f"Saved {final_mp3} and words.json ({len(words_out)} words).")


if __name__ == "__main__":
    main()
