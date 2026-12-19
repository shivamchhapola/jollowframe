"""Local narration & word-timing generator for Givemotion using Kokoro ONNX + faster-whisper.

Completely local (no cloud APIs). Synthesizes each narration line with Kokoro TTS,
fits lines cleanly to the video's scene windows, normalizes loudness with FFmpeg,
and extracts word-level timestamps into assets/words.json.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import urllib.request
from pathlib import Path

import numpy as np
import soundfile as sf
from faster_whisper import WhisperModel
from kokoro_onnx import Kokoro

MODEL_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx"
VOICES_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin"

# 8-part script paired with the scene start/end windows (seconds) of index.html
SEGMENTS = [
    (0.10, 1.88, "There are actual lakes at the bottom of the ocean."),
    (1.98, 3.06, "They're called brine pools."),
    (3.22, 6.22, "They're so incredibly salty that their water is denser than the seawater around them."),
    (6.44, 12.00, "Instead of mixing with the ocean, this super-salty water sinks into depressions on the seafloor, forming what looks like an actual lake."),
    (12.18, 13.54, "But here's where things get strange."),
    (13.72, 16.32, "For many sea creatures, entering one of these pools can be deadly."),
    (16.52, 19.72, "Yet around their edges, entire communities of unusual organisms thrive."),
    (19.92, 24.35, "Imagine swimming thousands of metres underwater... and suddenly finding a lake at the bottom of the ocean."),
]


def ensure_models(model_dir: Path) -> tuple[Path, Path]:
    model_dir.mkdir(parents=True, exist_ok=True)
    model_path = model_dir / "kokoro-v1.0.onnx"
    voices_path = model_dir / "voices-v1.0.bin"
    if not model_path.exists():
        print(f"Downloading {MODEL_URL}...")
        urllib.request.urlretrieve(MODEL_URL, model_path)
    if not voices_path.exists():
        print(f"Downloading {VOICES_URL}...")
        urllib.request.urlretrieve(VOICES_URL, voices_path)
    return model_path, voices_path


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


def synth_to_fit(kokoro: Kokoro, text: str, voice: str, max_dur: float, base_speed: float) -> tuple[np.ndarray, int]:
    speed = base_speed
    best_samples = None
    best_sr = 24000
    for _ in range(6):
        samples, sr = kokoro.create(text, voice=voice, speed=speed, lang="en-us")
        samples = trim_silence(samples.astype(np.float32), sr)
        dur = len(samples) / sr
        best_samples, best_sr = samples, sr
        if dur <= max_dur:
            return best_samples, best_sr
        speed = min(1.45, speed * (dur / max_dur) * 1.03)

    # Pitch-preserving FFmpeg atempo trim if still slightly longer than scene window
    dur = len(best_samples) / best_sr
    if dur > max_dur:
        tempo = min(1.5, (dur / max_dur) * 1.01)
        tmp_in = Path("assets/.tmp_seg_in.wav")
        tmp_out = Path("assets/.tmp_seg_out.wav")
        sf.write(tmp_in, best_samples, best_sr)
        subprocess.run(
            ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(tmp_in), "-af", f"atempo={tempo:.4f}", str(tmp_out)],
            check=True,
        )
        best_samples, best_sr = sf.read(tmp_out, dtype="float32")
        tmp_in.unlink(missing_ok=True)
        tmp_out.unlink(missing_ok=True)
    return best_samples, best_sr


def normalize_token(w: str) -> str:
    return re.sub(r"[^a-z0-9]", "", w.lower())


def align_segment_words(
    script_text: str,
    whisper_words: list[tuple[str, float, float]],
    seg_start: float,
    seg_end: float,
) -> list[dict]:
    """Map Whisper word timestamps onto canonical script tokens (handling contractions/hyphenations)."""
    raw_tokens = script_text.replace("...", " ").split()
    clean_script = [t.strip(".,!?;:\"'()[]{}") for t in raw_tokens if t.strip(".,!?;:\"'()[]{}")]

    if not whisper_words:
        step = (seg_end - seg_start) / max(1, len(clean_script))
        return [
            {
                "word": w,
                "start": round(seg_start + i * step, 3),
                "end": round(seg_start + (i + 0.9) * step, 3),
            }
            for i, w in enumerate(clean_script)
        ]

    # Match sequentially using normalized text similarity / monotonic cursor
    aligned = []
    wi = 0
    nw = len(whisper_words)
    for idx, sw in enumerate(clean_script):
        norm_s = normalize_token(sw)
        best_j = wi
        if wi < nw:
            # Look ahead up to 2 words for an exact/prefix match
            for j in range(wi, min(nw, wi + 3)):
                nw_tok = normalize_token(whisper_words[j][0])
                if nw_tok == norm_s or (norm_s and nw_tok and (norm_s.startswith(nw_tok) or nw_tok.startswith(norm_s))):
                    best_j = j
                    break
            st = max(seg_start, whisper_words[best_j][1])
            en = min(seg_end, max(st + 0.06, whisper_words[best_j][2]))
            # If this canonical word is hyphenated (e.g. super-salty) and Whisper split it into 2 words, absorb next
            if "-" in sw and best_j + 1 < nw:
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

    # Enforce strict monotonic non-overlapping timestamps
    for i in range(len(aligned)):
        if i > 0 and aligned[i]["start"] < aligned[i - 1]["end"]:
            aligned[i]["start"] = aligned[i - 1]["end"]
        if aligned[i]["end"] <= aligned[i]["start"]:
            aligned[i]["end"] = round(aligned[i]["start"] + 0.06, 3)
    return aligned


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate local Kokoro TTS narration and word timings.")
    parser.add_argument("--voice", default="am_michael", help="Kokoro voice name (default: am_michael)")
    parser.add_argument("--speed", type=float, default=1.22, help="Base speaking speed (default: 1.22)")
    parser.add_argument("--whisper-model", default="base.en", help="Local faster-whisper model (default: base.en)")
    parser.add_argument("--out-dir", default="assets", help="Output directory (default: assets)")
    parser.add_argument(
        "--model-dir",
        default=os.path.expanduser("~/.cache/kokoro"),
        help="Directory holding kokoro-v1.0.onnx and voices-v1.0.bin",
    )
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    model_path, voices_path = ensure_models(Path(args.model_dir))

    print(f"Initializing Kokoro ONNX ({args.voice}, speed={args.speed})...")
    kokoro = Kokoro(str(model_path), str(voices_path))

    sr = 24000
    total_dur = 24.60
    canvas = np.zeros(int(total_dur * sr), dtype=np.float32)

    placed_segments: list[tuple[float, float, str]] = []
    for win_start, win_end, text in SEGMENTS:
        max_dur = win_end - win_start
        samples, seg_sr = synth_to_fit(kokoro, text, args.voice, max_dur, args.speed)
        assert seg_sr == sr
        dur = len(samples) / sr
        i0 = int(win_start * sr)
        i1 = min(len(canvas), i0 + len(samples))
        canvas[i0:i1] += samples[: i1 - i0]
        actual_end = round(win_start + dur, 3)
        placed_segments.append((win_start, actual_end, text))
        print(f"  [{win_start:5.2f}s -> {actual_end:5.2f}s / {win_end:5.2f}s] {text}")

    raw_wav = out_dir / "narration_raw.wav"
    final_wav = out_dir / "narration.wav"
    final_mp3 = out_dir / "narration.mp3"
    sf.write(raw_wav, canvas, sr)

    # Loudness-normalize locally with FFmpeg so narration sits clearly above music
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(raw_wav),
            "-af",
            "loudnorm=I=-16:TP=-1.5:LRA=7",
            "-ar",
            "48000",
            "-ac",
            "1",
            str(final_wav),
        ],
        check=True,
    )
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(final_wav),
            "-c:a",
            "libmp3lame",
            "-b:a",
            "192k",
            str(final_mp3),
        ],
        check=True,
    )
    raw_wav.unlink(missing_ok=True)

    print(f"Aligning word timestamps locally with faster-whisper ({args.whisper_model})...")
    whisper = WhisperModel(args.whisper_model, device="cpu", compute_type="int8")
    segments_gen, _ = whisper.transcribe(str(final_wav), language="en", word_timestamps=True)
    all_whisper_words: list[tuple[str, float, float]] = []
    for seg in segments_gen:
        if seg.words:
            for w in seg.words:
                all_whisper_words.append((w.word.strip(), float(w.start), float(w.end)))

    words_out: list[dict] = []
    seen_counts: dict[str, int] = {}
    for seg_start, seg_end, text in placed_segments:
        # Collect whisper words whose midpoint lies inside this segment window
        seg_w = [
            w for w in all_whisper_words if (seg_start - 0.12) <= ((w[1] + w[2]) / 2) <= (seg_end + 0.15)
        ]
        for item in align_segment_words(text, seg_w, seg_start, seg_end):
            tok_base = "@" + normalize_token(item["word"])
            count = seen_counts.get(tok_base, 0) + 1
            seen_counts[tok_base] = count
            item["token"] = tok_base if count == 1 else f"{tok_base}#{count}"
            words_out.append(item)

    words_path = out_dir / "words.json"
    words_path.write_text(json.dumps(words_out, indent=2) + "\n", encoding="utf-8")
    print(f"Generated {final_wav}, {final_mp3}, and {words_path} ({len(words_out)} words).")


if __name__ == "__main__":
    main()
