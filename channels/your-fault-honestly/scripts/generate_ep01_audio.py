"""Multi-character Kokoro TTS + FFmpeg voice FX + Whisper word timings & PS1 horror-comedy SFX for Your Fault, Honestly (Story 01, Ep 01)."""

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

EP_DIR = Path(__file__).resolve().parent.parent / "stories" / "story-01-night-shift-rulebook" / "episodes" / "ep-01"
OUT_DIR = EP_DIR / "assets"
MODEL_DIR = Path(os.path.expanduser("~/.cache/kokoro"))

# (speaker, text, speed, pause_after_sec, beat_id)
LINES = [
    ("clerk", "First night on the night shift.", 1.15, 0.16, 1),
    ("clerk", "Nobody told me why the last guy quit—until this walked in.", 1.14, 0.35, 1),
    ("clerk", "My manager left two rules on the register:", 1.14, 0.18, 2),
    ("clerk", "never make eye contact, and charge a buck fifty extra for cheese.", 1.14, 0.25, 2),
    ("clerk", "Fine. One mystery hot dog.", 1.10, 0.45, 2),
    ("entity", "Two-for-one Tuesday deal. No cheese.", 0.90, 0.38, 3),
    ("clerk_whisper", "Wait—it's Wednesday.", 1.10, 0.18, 4),
    ("clerk_whisper", "And the register wants a manager override code... written on the whiteboard right behind its head.", 1.15, 0.36, 4),
    ("clerk", "Look up for the code, I break Rule 1.", 1.14, 0.20, 5),
    ("clerk", "Give it two free hot dogs, my manager fires me—or worse.", 1.14, 0.30, 5),
    ("clerk", "Your fault, honestly. A or B?", 1.08, 0.70, 5),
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


def process_entity_voice(samples: np.ndarray, sr: int) -> np.ndarray:
    """Apply deep -16% pitch shift + eerie cavernous echo via FFmpeg to am_onyx."""
    tmp_in = OUT_DIR / "_tmp_entity_in.wav"
    tmp_out = OUT_DIR / "_tmp_entity_out.wav"
    sf.write(tmp_in, samples, sr)
    # Pad tail slightly so reverb decays naturally without abrupt cutoff
    af = (
        "apad=pad_dur=0.35,"
        "asetrate=24000*0.84,aresample=24000,atempo=1.12,"
        "lowpass=f=2600,aecho=0.85:0.75:42|88:0.30|0.18,"
        "loudnorm=I=-16:TP=-1.5:LRA=7"
    )
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(tmp_in), "-af", af, "-ar", str(sr), str(tmp_out)],
        check=True,
    )
    processed, out_sr = sf.read(tmp_out, dtype="float32")
    tmp_in.unlink(missing_ok=True)
    tmp_out.unlink(missing_ok=True)
    assert out_sr == sr
    return trim_silence(processed, sr, threshold=0.003, pad_ms=40)


def process_whisper_voice(samples: np.ndarray, sr: int) -> np.ndarray:
    """Subtle high-pass + close-mic presence for panicked whisper beats."""
    tmp_in = OUT_DIR / "_tmp_wh_in.wav"
    tmp_out = OUT_DIR / "_tmp_wh_out.wav"
    sf.write(tmp_in, samples, sr)
    af = "highpass=f=180,acompressor=threshold=-22dB:ratio=3:attack=5:release=60,volume=0.86"
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(tmp_in), "-af", af, "-ar", str(sr), str(tmp_out)],
        check=True,
    )
    processed, out_sr = sf.read(tmp_out, dtype="float32")
    tmp_in.unlink(missing_ok=True)
    tmp_out.unlink(missing_ok=True)
    assert out_sr == sr
    return processed


def make_ambience_and_sfx(total_dur: float, timings: list[dict]) -> None:
    SR = 48000
    dur = total_dur + 1.0
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    rng = np.random.default_rng(1518)

    # 3 AM gas station soundscape: 60Hz fluorescent hum + 120Hz harmonic + soft rain + low eerie sub-pad
    hum = 0.22 * np.sin(2 * np.pi * 60.0 * t) + 0.10 * np.sin(2 * np.pi * 120.0 * t) + 0.05 * np.sin(2 * np.pi * 180.0 * t)
    rain_raw = rng.normal(0, 1, len(t))
    rain = np.convolve(rain_raw, np.ones(18) / 18, mode="same") * 0.14
    drone = 0.30 * np.sin(2 * np.pi * 49.0 * t) * (0.7 + 0.3 * np.sin(2 * np.pi * 0.15 * t))

    ambience = hum + rain + drone

    # Cut ambience sharply right as Todd starts speaking ("Two-for-one") and before "Your fault, honestly" for comedic tension!
    t_entity = next((x["start"] for x in timings if x.get("speaker") == "entity"), total_dur * 0.45) - 0.18
    t_entity_end = next((x["end"] for x in reversed(timings) if x.get("speaker") == "entity"), t_entity + 2.5) + 0.15
    t_fault = next((x["start"] for x in timings if x["word"].lower().startswith("fault")), total_dur - 2.0) - 0.30

    mask = np.ones_like(t)
    mask[(t >= t_entity) & (t < t_entity_end)] = 0.12
    mask[(t >= t_fault) & (t < t_fault + 0.45)] = 0.08
    ambience *= mask

    wav_a = OUT_DIR / "ambience.wav"
    mp3_a = OUT_DIR / "ambience.mp3"
    sf.write(wav_a, (ambience / max(1e-6, np.max(np.abs(ambience))) * 0.65).astype(np.float32), SR)
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(wav_a), "-c:a", "libmp3lame", "-b:a", "192k", str(mp3_a)],
        check=True,
    )
    wav_a.unlink(missing_ok=True)

    def save_sfx(name: str, data: np.ndarray) -> None:
        pk = np.max(np.abs(data))
        if pk > 0:
            data = data / pk * 0.80
        sf.write(OUT_DIR / name, data.astype(np.float32), SR)

    # 1. Convenience store 2-tone door chime ("Ding-dong!")
    d = 0.85
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    chime = (
        np.exp(-tt * 7.5) * np.sin(2 * np.pi * 880.0 * tt)
        + np.exp(-np.maximum(0, tt - 0.22) * 7.0) * (tt >= 0.22) * np.sin(2 * np.pi * 659.25 * np.maximum(0, tt - 0.22))
    )
    save_sfx("sfx-door-chime.wav", chime)

    # 2. Sticky note peel / paper rustle
    d = 0.28
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    paper = np.exp(-tt * 16) * np.convolve(rng.normal(0, 1, len(tt)), np.ones(8) / 8, mode="same")
    save_sfx("sfx-sticky-note.wav", paper)

    # 3. Heavy claw tap on metal counter
    d = 0.30
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    tap = np.exp(-tt * 28) * np.sin(2 * np.pi * np.cumsum(190 - 110 * (tt / d)) / SR)
    save_sfx("sfx-claw-tap.wav", tap)

    # 4. Rewards keypad beep + error buzz
    d = 0.55
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    beep = ((tt < 0.08) * np.sin(2 * np.pi * 1500 * tt)
            + ((tt >= 0.12) & (tt < 0.20)) * np.sin(2 * np.pi * 1800 * tt)
            + ((tt >= 0.26) & (tt < 0.52)) * 0.6 * np.sign(np.sin(2 * np.pi * 180 * tt)) * np.exp(-np.maximum(0, tt - 0.26) * 4))
    save_sfx("sfx-keypad-beep.wav", beep)

    # 5. PS2 cliffhanger bass slam / horror freeze sting
    d = 1.2
    tt = np.linspace(0, d, int(d * SR), endpoint=False)
    boom = np.exp(-tt * 3.8) * np.sin(2 * np.pi * np.cumsum(120 * np.exp(-tt * 6.0) + 42.0) / SR)
    save_sfx("sfx-boom-freeze.wav", boom)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    kokoro = Kokoro(str(MODEL_DIR / "kokoro-v1.0.onnx"), str(MODEL_DIR / "voices-v1.0.bin"))
    sr = 24000
    t_cursor = 0.22
    chunks = [np.zeros(int(t_cursor * sr), dtype=np.float32)]
    placed: list[tuple[float, float, str, str, int]] = []
    beat_starts: dict[int, float] = {}

    for speaker, text, speed, pause_after, beat_id in LINES:
        voice = "am_onyx" if speaker == "entity" else "am_adam"
        samples, seg_sr = kokoro.create(text, voice=voice, speed=speed, lang="en-us")
        assert seg_sr == sr
        samples = trim_silence(samples.astype(np.float32), sr)
        if speaker == "entity":
            samples = process_entity_voice(samples, sr)
        elif speaker == "clerk_whisper":
            samples = process_whisper_voice(samples, sr)

        dur = len(samples) / sr
        seg_start = round(t_cursor, 3)
        seg_end = round(t_cursor + dur, 3)
        if beat_id not in beat_starts:
            beat_starts[beat_id] = max(0.0, round(seg_start - 0.14, 3))
        placed.append((seg_start, seg_end, speaker, text, beat_id))
        chunks.append(samples)
        chunks.append(np.zeros(int(pause_after * sr), dtype=np.float32))
        t_cursor += dur + pause_after
        print(f"  B{beat_id} [{speaker:13s}] [{seg_start:5.2f}s -> {seg_end:5.2f}s] ({dur:4.2f}s) {text}")

    beat_starts[1] = 0.0
    total_dur = round(t_cursor + 0.6, 2)
    print(f"Beat cuts: {beat_starts} | Total duration: {total_dur:.2f}s")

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
    for seg_start, seg_end, speaker, text, beat_id in placed:
        seg_w = [w for w in w_words if (seg_start - 0.12) <= ((w[1] + w[2]) / 2) <= (seg_end + 0.15)]
        base_speaker = "entity" if speaker == "entity" else "clerk"
        for item in align_segment_words(text, seg_w, seg_start, seg_end):
            tok_base = "@" + normalize_token(item["word"])
            c = counts.get(tok_base, 0) + 1
            counts[tok_base] = c
            item["token"] = tok_base if c == 1 else f"{tok_base}#{c}"
            item["speaker"] = base_speaker
            item["beat"] = beat_id
            words_out.append(item)

    (OUT_DIR / "words.json").write_text(json.dumps(words_out, indent=2) + "\n", encoding="utf-8")
    make_ambience_and_sfx(total_dur, words_out)
    print(f"Saved {final_mp3}, words.json ({len(words_out)} words), ambience.mp3, and 5 SFX wavs.")


if __name__ == "__main__":
    main()
