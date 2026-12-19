"""Jollowframe Studio Stage 4 Audio Runner.

Subcommands:
  python studio_audio.py synth-line <job.json>
  python studio_audio.py slice-batch <job.json>
  python studio_audio.py assemble <job.json>

Emits a single JSON object on the last stdout line for the Node server.
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf
from scipy.signal import butter, resample_poly, sosfilt

MODEL_DIR = Path(os.path.expanduser("~/.cache/kokoro"))
AUDIO_ASSETS_DIR = Path(__file__).resolve().parents[2] / "assets" / "audio"
SOUNDFONT_PATH = AUDIO_ASSETS_DIR / "soundfonts" / "GeneralUser-GS.sf2"
SFX_LIBRARY_DIR = AUDIO_ASSETS_DIR / "sfx"
TARGET_SR = 48000

NOTE_SEMITONE = {
    "C": 0, "C#": 1, "DB": 1, "D": 2, "D#": 3, "EB": 3,
    "E": 4, "F": 5, "F#": 6, "GB": 6, "G": 7, "G#": 8,
    "AB": 8, "A": 9, "A#": 10, "BB": 10, "B": 11,
}

NOTE_HZ = {
    "C": 261.63,
    "C#": 277.18,
    "DB": 277.18,
    "D": 293.66,
    "D#": 311.13,
    "EB": 311.13,
    "E": 329.63,
    "F": 349.23,
    "F#": 369.99,
    "GB": 369.99,
    "G": 392.00,
    "G#": 415.30,
    "AB": 415.30,
    "A": 440.00,
    "A#": 466.16,
    "BB": 466.16,
    "B": 493.88,
}


def normalize_token(w: str) -> str:
    return re.sub(r"[^a-z0-9]", "", w.lower())


def emit_json(payload: dict[str, Any]) -> None:
    print(json.dumps(payload), flush=True)


def run_ffmpeg(args: list[str]) -> None:
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", *args],
        check=True,
    )


def trim_silence(samples: np.ndarray, sr: int, threshold: float = 0.0018, pad_ms: int = 65) -> np.ndarray:
    if samples.ndim > 1:
        samples = samples.mean(axis=1)
    mask = np.abs(samples) > threshold
    if not np.any(mask):
        return samples.astype(np.float32)
    pad = int(sr * pad_ms / 1000)
    i0 = max(0, int(np.argmax(mask)) - pad)
    i1 = min(len(samples), len(samples) - int(np.argmax(mask[::-1])) + pad)
    out = samples[i0:i1].astype(np.float32).copy()
    fade = min(int(sr * 0.015), max(0, len(out) // 4))
    if fade > 0:
        out[:fade] *= np.linspace(0.0, 1.0, fade, dtype=np.float32)
        out[-fade:] *= np.linspace(1.0, 0.0, fade, dtype=np.float32)
    return out


def compute_rms_envelope(audio: np.ndarray, sr: int, hop_ms: float = 10.0, win_ms: float = 20.0) -> tuple[np.ndarray, int]:
    hop = max(1, int(sr * hop_ms / 1000.0))
    win = max(hop, int(sr * win_ms / 1000.0))
    sq = audio.astype(np.float64) ** 2
    csum = np.concatenate([[0.0], np.cumsum(sq)])
    starts = np.arange(0, max(1, len(audio) - hop + 1), hop)
    ends = np.minimum(len(audio), starts + win)
    means = (csum[ends] - csum[starts]) / np.maximum(1, ends - starts)
    return np.sqrt(means).astype(np.float32), hop


def find_boundary_cut_points(
    audio: np.ndarray,
    sr: int,
    raw_spans: list[tuple[float, float]],
) -> list[tuple[float, float]]:
    """Snap rough Whisper line spans to true quiet energy valleys so no consonant or tail is ever clipped."""
    total_dur = len(audio) / sr
    if not raw_spans:
        return []
    rms, hop = compute_rms_envelope(audio, sr, hop_ms=10.0, win_ms=20.0)
    frame_sec = hop / sr
    n_frames = len(rms)
    # Adaptive silence threshold anchored to quietest audio frames
    noise_floor = float(np.percentile(rms, 12)) if n_frames else 0.001
    sil_thr = max(0.0025, min(0.018, noise_floor * 3.0))

    def sec_to_f(sec: float) -> int:
        return max(0, min(n_frames - 1, int(round(sec / frame_sec))))

    # 1. Start of first line: walk backward to true silence onset, keep 70ms clean head pad
    f_first = sec_to_f(raw_spans[0][0] + 0.04)
    f_back_lim = max(0, sec_to_f(raw_spans[0][0] - 0.8))
    onset_f = f_first
    for f in range(f_first, f_back_lim - 1, -1):
        if rms[f] <= sil_thr:
            onset_f = f
            break
    else:
        onset_f = f_back_lim
    first_start = max(0.0, onset_f * frame_sec - 0.07)

    # 2. End of last line: walk forward past trailing speech/decay until sustained quiet
    f_last = sec_to_f(raw_spans[-1][1] - 0.04)
    f_fwd_lim = min(n_frames - 1, sec_to_f(raw_spans[-1][1] + 1.2))
    quiet_run = 0
    end_f = f_fwd_lim
    for f in range(f_last, f_fwd_lim + 1):
        if rms[f] <= sil_thr:
            quiet_run += 1
            if quiet_run >= 8:  # 80ms sustained quiet
                end_f = f - 4
                break
        else:
            quiet_run = 0
    last_end = min(total_dur, end_f * frame_sec + 0.09)

    # 3. Interior boundaries: find true silent gap / lowest-RMS valley between line i and line i+1
    starts = [first_start] + [0.0] * (len(raw_spans) - 1)
    ends = [0.0] * (len(raw_spans) - 1) + [last_end]

    for i in range(len(raw_spans) - 1):
        w_end_i = raw_spans[i][1]
        w_start_next = raw_spans[i + 1][0]
        # Generous window around the seam so Whisper drift of ±180ms still lands in the real pause
        mid = 0.5 * (w_end_i + w_start_next)
        lo_sec = max(0.0, min(w_end_i - 0.14, mid - 0.25))
        hi_sec = min(total_dur, max(w_start_next + 0.14, mid + 0.25))
        if hi_sec <= lo_sec + 0.04:
            lo_sec = max(0.0, mid - 0.20)
            hi_sec = min(total_dur, mid + 0.20)

        f0, f1 = sec_to_f(lo_sec), sec_to_f(hi_sec)
        seg = rms[f0 : f1 + 1]
        if len(seg) == 0:
            ends[i] = mid
            starts[i + 1] = mid
            continue

        # Smooth slightly to ignore single-sample consonant dips inside words
        win_k = 3
        smooth = np.convolve(seg, np.ones(win_k, dtype=np.float32) / win_k, mode="same") if len(seg) >= win_k else seg

        # Find longest contiguous run of quiet frames in the boundary window
        quiet_mask = smooth <= sil_thr
        best_run = (0, 0)
        cur_start = None
        for idx_q, is_q in enumerate(quiet_mask):
            if is_q and cur_start is None:
                cur_start = idx_q
            elif not is_q and cur_start is not None:
                if (idx_q - cur_start) > (best_run[1] - best_run[0]):
                    best_run = (cur_start, idx_q)
                cur_start = None
        if cur_start is not None and (len(quiet_mask) - cur_start) > (best_run[1] - best_run[0]):
            best_run = (cur_start, len(quiet_mask))

        if (best_run[1] - best_run[0]) >= 3:
            # Clear pause! End clip i shortly into silence, start clip i+1 shortly before speech resumes.
            gap_lo_sec = (f0 + best_run[0]) * frame_sec
            gap_hi_sec = (f0 + best_run[1]) * frame_sec
            gap_mid = 0.5 * (gap_lo_sec + gap_hi_sec)
            ends[i] = min(gap_mid, gap_lo_sec + 0.085)
            starts[i + 1] = max(gap_mid, gap_hi_sec - 0.070)
        else:
            # Tight phrasing: cut at exact lowest-energy frame in the smoothed valley
            min_f = f0 + int(np.argmin(smooth))
            cut_sec = min(total_dur, max(0.0, min_f * frame_sec))
            ends[i] = cut_sec
            starts[i + 1] = cut_sec

    # Ensure strictly valid non-empty intervals
    out: list[tuple[float, float]] = []
    for i in range(len(raw_spans)):
        s0 = max(0.0, min(total_dur - 0.05, starts[i]))
        s1 = max(s0 + 0.12, min(total_dur, ends[i]))
        out.append((s0, s1))
    return out


def align_local_words(
    script_text: str, whisper_words: list[tuple[str, float, float]], clip_dur: float
) -> list[dict[str, Any]]:
    raw_tokens = script_text.replace("...", " ").replace("—", " ").replace("–", " ").split()
    clean_script = [t.strip(".,!?;:\"'()[]{}") for t in raw_tokens if t.strip(".,!?;:\"'()[]{}")]
    if not clean_script:
        return []
    if not whisper_words:
        step = clip_dur / max(1, len(clean_script))
        return [
            {"word": w, "start": round(i * step, 3), "end": round((i + 0.92) * step, 3)}
            for i, w in enumerate(clean_script)
        ]

    aligned: list[dict[str, Any]] = []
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
            st = max(0.0, whisper_words[best_j][1])
            en = min(clip_dur, max(st + 0.06, whisper_words[best_j][2]))
            if ("-" in sw) and best_j + 1 < nw:
                next_norm = normalize_token(whisper_words[best_j + 1][0])
                if next_norm and next_norm in norm_s:
                    en = min(clip_dur, max(en, whisper_words[best_j + 1][2]))
                    best_j += 1
            wi = best_j + 1
        else:
            prev_end = aligned[-1]["end"] if aligned else 0.0
            rem = max(1, len(clean_script) - idx)
            slot = max(0.08, (clip_dur - prev_end) / rem)
            st = prev_end
            en = min(clip_dur, st + slot * 0.9)
        aligned.append({"word": sw, "start": round(st, 3), "end": round(en, 3)})

    for i in range(len(aligned)):
        if i > 0 and aligned[i]["start"] < aligned[i - 1]["end"]:
            aligned[i]["start"] = aligned[i - 1]["end"]
        if aligned[i]["end"] <= aligned[i]["start"]:
            aligned[i]["end"] = round(aligned[i]["start"] + 0.06, 3)
    return aligned


async def run_edge_tts(text: str, voice: str, rate: str, pitch: str, out_mp3: Path) -> None:
    import edge_tts

    last_err: Exception | None = None
    for attempt in range(3):
        try:
            if attempt > 0:
                await asyncio.sleep(1.2 * attempt)
            comm = edge_tts.Communicate(text=text, voice=voice, rate=rate, pitch=pitch)
            await comm.save(str(out_mp3))
            return
        except Exception as err:
            last_err = err
    if last_err:
        raise last_err


def speed_to_edge_rate(speed: float) -> str:
    pct = round((max(0.7, min(1.5, speed)) - 1.0) * 100)
    return f"+{pct}%" if pct >= 0 else f"{pct}%"


def parse_root_hz(musical_key: str) -> float:
    raw = (musical_key or "A minor").strip().upper()
    m = re.match(r"^([A-G][#B]?)", raw)
    if not m:
        return 220.0
    hz = NOTE_HZ.get(m.group(1), 220.0)
    while hz > 260.0:
        hz /= 2.0
    while hz < 110.0:
        hz *= 2.0
    return hz


def pink_noise(n: int, rng: np.random.Generator) -> np.ndarray:
    """1/f pink noise via FFT spectral shaping (fast, smooth, natural)."""
    white = rng.standard_normal(n).astype(np.float64)
    spec = np.fft.rfft(white)
    freqs = np.fft.rfftfreq(n, d=1.0 / TARGET_SR)
    scale = np.ones_like(freqs)
    nz = freqs > 0
    scale[nz] = 1.0 / np.sqrt(np.maximum(freqs[nz], 20.0))
    scale[0] = 0.0
    out = np.fft.irfft(spec * scale, n=n).astype(np.float32)
    pk = float(np.max(np.abs(out)))
    return out / pk if pk > 1e-6 else out


def brown_noise(n: int, rng: np.random.Generator) -> np.ndarray:
    """1/f^2 Brownian noise with gentle DC removal (great for rain/rumble)."""
    white = rng.standard_normal(n).astype(np.float64)
    b = np.cumsum(white)
    b -= np.mean(b)
    sos = butter(2, 28.0 / (TARGET_SR * 0.5), btype="high", output="sos")
    out = sosfilt(sos, b).astype(np.float32)
    pk = float(np.max(np.abs(out)))
    return out / pk if pk > 1e-6 else out


def butter_filter(sig: np.ndarray, cutoff_hz: float | tuple[float, float], btype: str = "low", order: int = 2) -> np.ndarray:
    nyq = TARGET_SR * 0.5
    if isinstance(cutoff_hz, tuple):
        norm = [max(0.001, min(0.99, cutoff_hz[0] / nyq)), max(0.002, min(0.995, cutoff_hz[1] / nyq))]
    else:
        norm = max(0.001, min(0.99, cutoff_hz / nyq))
    sos = butter(order, norm, btype=btype, output="sos")
    return sosfilt(sos, sig).astype(np.float32)


def karplus_strong_pluck(freq: float, dur_sec: float, rng: np.random.Generator, damping: float = 0.993) -> np.ndarray:
    """Organic plucked string synthesis via Karplus-Strong delay loop."""
    n = max(1, int(dur_sec * TARGET_SR))
    period = max(4, int(round(TARGET_SR / max(45.0, freq))))
    buf = butter_filter(rng.uniform(-1.0, 1.0, period).astype(np.float32), min(5200.0, freq * 8.0), "low", 2)
    out = np.zeros(n, dtype=np.float32)
    idx = 0
    for i in range(n):
        nxt = (idx + 1) % period
        val = buf[idx]
        out[i] = val
        buf[idx] = damping * 0.5 * (val + buf[nxt])
        idx = nxt
    return out


def schroeder_reverb_stereo(stereo: np.ndarray, wet: float = 0.22, room: float = 0.78) -> np.ndarray:
    """Lightweight stereo Schroeder reverb (comb + allpass) using NumPy/SciPy."""
    if wet <= 0.0 or stereo.size == 0:
        return stereo
    out = np.zeros_like(stereo, dtype=np.float32)
    comb_ms_base = [29.7, 37.1, 41.1, 43.7]
    allpass_ms = [5.0, 1.7]
    g = max(0.3, min(0.88, float(room)))
    for ch in range(2):
        x = stereo[:, ch].astype(np.float64)
        n = len(x)
        offset = 0.0 if ch == 0 else 1.9
        acc = np.zeros(n, dtype=np.float64)
        for ms in comb_ms_base:
            d = max(16, int((ms + offset) * TARGET_SR / 1000.0))
            b = np.zeros(d + 1, dtype=np.float64)
            b[0] = 1.0
            a = np.zeros(d + 1, dtype=np.float64)
            a[0] = 1.0
            a[d] = -g
            # Simple IIR comb via scipy lfilter
            from scipy.signal import lfilter
            acc += lfilter(b, a, x)
        acc *= 0.25
        for ms in allpass_ms:
            d = max(8, int((ms + offset * 0.3) * TARGET_SR / 1000.0))
            ap_g = 0.5
            b = np.zeros(d + 1, dtype=np.float64)
            b[0] = -ap_g
            b[d] = 1.0
            a = np.zeros(d + 1, dtype=np.float64)
            a[0] = 1.0
            a[d] = -ap_g
            from scipy.signal import lfilter
            acc = lfilter(b, a, acc)
        out[:, ch] = ((1.0 - wet) * x + wet * acc).astype(np.float32)
    return out


def parse_chord_symbol(symbol: str, default_minor: bool = True) -> tuple[int, list[int]]:
    """Return (midi_root_octave_3, intervals) for symbols like Dm, Bb, A7, Fmaj7."""
    s = re.sub(r"[^A-Za-z0-9#]", "", (symbol or "").strip())
    if not s:
        return (57 if default_minor else 60), ([0, 3, 7] if default_minor else [0, 4, 7])
    m = re.match(r"^([A-Ga-g][#bB]?)(.*)$", s)
    if not m:
        return 57, [0, 3, 7]
    name = m.group(1).upper()
    qual = m.group(2).lower()
    semi = NOTE_SEMITONE.get(name, 9)
    root_midi = 48 + semi  # C3..B3 range
    if "dim" in qual:
        intervals = [0, 3, 6]
    elif "min" in qual or (qual.startswith("m") and not qual.startswith("maj")):
        intervals = [0, 3, 7]
    elif "sus2" in qual:
        intervals = [0, 2, 7]
    elif "sus4" in qual:
        intervals = [0, 5, 7]
    else:
        intervals = [0, 4, 7]
    if "maj7" in qual:
        intervals.append(11)
    elif "7" in qual:
        intervals.append(10)
    return root_midi, intervals


def parse_chord_progression(progression: str, musical_key: str) -> list[tuple[int, list[int]]]:
    is_minor = "maj" not in (musical_key or "").lower()
    raw_parts = [p.strip() for p in re.split(r"(?:->|→|–|-|\||,)+", progression or "") if p.strip()]
    chords = [parse_chord_symbol(p, is_minor) for p in raw_parts if re.match(r"^[A-Ga-g]", p)]
    if len(chords) >= 2:
        return chords[:8]
    # Sensible progression rooted on musicalKey
    root_midi, base_iv = parse_chord_symbol(musical_key.split()[0] if musical_key else "A", is_minor)
    if is_minor:
        return [(root_midi, [0, 3, 7]), (root_midi - 2, [0, 4, 7]), (root_midi - 4, [0, 4, 7]), (root_midi - 5, [0, 4, 7, 10])]
    return [(root_midi, [0, 4, 7]), (root_midi + 7, [0, 4, 7]), (root_midi + 9, [0, 3, 7]), (root_midi + 5, [0, 4, 7])]


def resolve_cc0_sfx(
    out_path: Path, category: str, duration_sec: float, prompt: str, file_name: str, seed_val: int
) -> str | None:
    """Pick the best matching CC0 SFX sample from global/assets/audio/sfx and normalize to 48kHz mono WAV."""
    if not SFX_LIBRARY_DIR.exists():
        return None
    cat = (category or "impact").lower()
    query_tokens = set(re.findall(r"[a-z]{3,}", f"{prompt} {file_name}".lower()))
    synonyms = {
        "hit": "impact", "thud": "impact", "boom": "impact", "slam": "impact", "punch": "punch",
        "whoosh": "scroll", "swoosh": "scroll", "swipe": "scroll", "sweep": "phaser",
        "page": "book", "paper": "book", "rustle": "cloth", "step": "footstep", "walk": "footstep",
        "chime": "confirmation", "ping": "select", "ding": "bell", "alarm": "error", "buzz": "glitch",
        "snap": "click", "pop": "pluck", "boing": "pep", "beep": "tick", "static": "glitch",
        "drop": "drop", "creak": "creak", "door": "door", "glass": "glass", "metal": "metal",
        "wood": "wood", "coin": "coins", "knife": "knife", "cloth": "cloth",
    }
    expanded = set(query_tokens)
    for qt in query_tokens:
        if qt in synonyms:
            expanded.add(synonyms[qt])

    cat_dir = SFX_LIBRARY_DIR / cat
    cat_files = sorted([p for p in cat_dir.iterdir() if p.suffix.lower() in (".wav", ".ogg")]) if cat_dir.exists() else []
    if not cat_files:
        return None

    # First score within requested category; also check all categories for strong literal keyword hits
    best_path: Path | None = None
    best_score = 0
    all_candidates = list(cat_files)
    for other_dir in sorted(SFX_LIBRARY_DIR.iterdir()):
        if other_dir.is_dir() and other_dir.name != cat:
            all_candidates.extend(sorted([p for p in other_dir.iterdir() if p.suffix.lower() in (".wav", ".ogg")]))

    for cand in all_candidates:
        stem_tokens = set(re.findall(r"[a-z]{3,}", cand.stem.lower()))
        overlap = len(expanded & stem_tokens)
        in_cat_bonus = 1 if cand.parent == cat_dir else 0
        # Only cross categories if there's a strong literal keyword match (e.g. "door" or "book")
        if cand.parent != cat_dir and overlap == 0:
            continue
        score = overlap * 3 + in_cat_bonus
        if score > best_score:
            best_score = score
            best_path = cand

    chosen = best_path if best_path and best_score >= 2 else cat_files[seed_val % len(cat_files)]
    data, sr = sf.read(chosen, dtype="float32")
    if data.ndim > 1:
        data = data.mean(axis=1)
    if int(sr) != TARGET_SR:
        from math import gcd
        g = gcd(int(sr), TARGET_SR)
        data = resample_poly(data, TARGET_SR // g, int(sr) // g).astype(np.float32)

    # Preserve crisp natural hits; only cap very long samples relative to requested duration
    max_samples = int(max(duration_sec * 1.45, 0.9) * TARGET_SR)
    if len(data) > max_samples:
        data = data[:max_samples].copy()
        fade_n = min(int(0.08 * TARGET_SR), len(data) // 4)
        if fade_n > 0:
            data[-fade_n:] *= np.linspace(1.0, 0.0, fade_n, dtype=np.float32)
    pk = float(np.max(np.abs(data)))
    if pk > 1e-6:
        data = (data / pk) * 0.85
    sf.write(out_path, data.astype(np.float32), TARGET_SR)
    return f"cc0:{chosen.parent.name}/{chosen.name}"


def synth_sfx_file(out_path: Path, category: str, duration_sec: float, seed_val: int) -> None:
    """Upgraded procedural NumPy/SciPy DSP SFX fallback (pink/brown noise + filters)."""
    dur = max(0.12, min(4.0, float(duration_sec or 0.45)))
    n = int(dur * TARGET_SR)
    t = np.linspace(0, dur, n, endpoint=False)
    rng = np.random.default_rng(seed_val)
    cat = (category or "impact").lower()

    if cat == "transition":
        noise = butter_filter(pink_noise(n, rng), (260.0, 2400.0), "band", 2)
        env = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 1.35
        sig = noise * env * 0.82 + 0.20 * np.exp(-t * 5.5) * np.sin(2 * np.pi * np.cumsum(240 + 680 * (t / dur)) / TARGET_SR)
    elif cat == "foley":
        noise = butter_filter(pink_noise(n, rng), (180.0, 1800.0), "band", 2)
        sig = np.exp(-t * 13.0) * noise
    elif cat == "ui":
        sig = (
            ((t < 0.07) * np.exp(-t * 32.0) * np.sin(2 * np.pi * 1320 * t))
            + ((t >= 0.08) & (t < 0.20)) * np.exp(-(t - 0.08) * 24.0) * np.sin(2 * np.pi * 1760 * t)
            + ((t >= 0.21) * 0.32 * np.exp(-(t - 0.21) * 16.0) * np.sin(2 * np.pi * 880 * t))
        )
    elif cat == "comedic":
        sig = karplus_strong_pluck(440.0, dur, rng, 0.991) * 0.7 + 0.35 * np.exp(-t * 5.0) * np.sin(
            2 * np.pi * np.cumsum(660 - 290 * (t / dur)) / TARGET_SR
        )
    elif cat == "sting":
        low = np.exp(-t * 2.8) * np.sin(2 * np.pi * np.cumsum(118 * np.exp(-t * 4.2) + 42.0) / TARGET_SR)
        air = butter_filter(brown_noise(n, rng), 900.0, "low", 2) * np.exp(-t * 3.5) * 0.35
        sig = low + air
    else:  # impact
        body = np.exp(-t * 10.5) * np.sin(2 * np.pi * np.cumsum(175 * np.exp(-t * 9.0) + 48.0) / TARGET_SR)
        snap = butter_filter(pink_noise(n, rng), (220.0, 3600.0), "band", 2) * np.exp(-t * 38.0) * 0.45
        sig = np.tanh((body + snap) * 1.45)

    pk = float(np.max(np.abs(sig)))
    if pk > 1e-6:
        sig = sig / pk * 0.80
    sf.write(out_path, sig.astype(np.float32), TARGET_SR)


def render_soundfont_stereo(
    mode: str,
    dur: float,
    bpm: float,
    musical_key: str,
    chord_progression: str,
    mood: str,
) -> np.ndarray | None:
    """Render a stereo 48kHz music bed via tinysoundfont + GeneralUser-GS.sf2."""
    if not SOUNDFONT_PATH.exists():
        return None
    try:
        import tinysoundfont
    except Exception:
        return None

    synth = tinysoundfont.Synth(samplerate=TARGET_SR)
    sfid = synth.sfload(str(SOUNDFONT_PATH))
    if sfid < 0:
        return None

    mood_l = (mood or "").lower()
    is_dark = any(k in mood_l for k in ("tense", "horror", "eerie", "creepy", "dark", "dread", "ominous", "mystery", "suspense"))
    is_ambient = mode == "ambient_bed"
    is_cinematic = mode == "soundfont_cinematic"

    # GM presets: 0 Grand Piano, 4 Tine E-Piano, 10 Music Box, 12 Marimba, 33 Finger Bass, 48 Fast Strings, 49 Slow Strings, 89 Warm Pad
    if is_ambient:
        pad_prog, arp_prog, bass_prog, use_drums = 49, 10, 33, False
    elif is_dark or is_cinematic:
        pad_prog, arp_prog, bass_prog, use_drums = 49, 4, 33, not is_ambient
    else:
        pad_prog, arp_prog, bass_prog, use_drums = 89, 12, 33, True

    synth.program_select(0, sfid, 0, pad_prog)   # Pad / Strings
    synth.program_select(1, sfid, 0, arp_prog)   # Lead / Pluck / E-Piano
    synth.program_select(2, sfid, 0, bass_prog)  # Bass
    synth.program_select(9, sfid, 128, 0)        # GM Drums (Standard 1)

    chords = parse_chord_progression(chord_progression, musical_key)
    beat_sec = 60.0 / max(60.0, min(180.0, float(bpm or 116.0)))
    step_sec = beat_sec / 2.0  # 8th note grid

    # Build event schedule (time_sec, kind, ch, note, vel)
    events: list[tuple[float, str, int, int, int]] = []
    bar_sec = beat_sec * 4.0
    total_bars = int(np.ceil(dur / bar_sec)) + 1

    for b in range(total_bars):
        root_midi, ivs = chords[b % len(chords)]
        t_bar = b * bar_sec
        if t_bar >= dur:
            break
        # Warm sustained pad / string chord
        pad_vel = 42 if is_ambient else 52
        for iv in ivs:
            events.append((t_bar, "on", 0, root_midi + iv, pad_vel))
            events.append((min(dur, t_bar + bar_sec * 0.96), "off", 0, root_midi + iv, 0))
        # Grounded bass root on beats 1 and 3
        bass_note = root_midi - 12
        while bass_note < 36:
            bass_note += 12
        events.append((t_bar, "on", 2, bass_note, 68 if not is_ambient else 48))
        events.append((min(dur, t_bar + beat_sec * 1.85), "off", 2, bass_note, 0))
        if not is_ambient:
            events.append((t_bar + beat_sec * 2.0, "on", 2, bass_note, 56))
            events.append((min(dur, t_bar + bar_sec * 0.95), "off", 2, bass_note, 0))

        # Melodic arpeggio / pulse on 8th notes (sparse for ambient/dark)
        arp_notes = [root_midi + 12 + ivs[i % len(ivs)] for i in range(4)]
        arp_step = 4 if is_ambient else (2 if is_dark else 1)
        for s_i in range(0, 8, arp_step):
            ts = t_bar + s_i * step_sec
            if ts >= dur:
                break
            note = arp_notes[(s_i // max(1, arp_step)) % len(arp_notes)]
            vel = 46 if is_ambient else (62 if s_i % 2 == 0 else 44)
            events.append((ts, "on", 1, note, vel))
            events.append((min(dur, ts + step_sec * arp_step * 0.85), "off", 1, note, 0))

        # Subtle GM percussion (kick 36, closed hat 42, soft rim/snare 37)
        if use_drums:
            for beat_i in range(4):
                tb = t_bar + beat_i * beat_sec
                if tb >= dur:
                    break
                if beat_i in (0, 2) or (not is_dark and beat_i == 3 and b % 2 == 1):
                    events.append((tb, "on", 9, 36, 56 if not is_dark else 42))
                    events.append((tb + 0.12, "off", 9, 36, 0))
                if not is_dark:
                    events.append((tb + beat_sec * 0.5, "on", 9, 42, 34))
                    events.append((tb + beat_sec * 0.5 + 0.06, "off", 9, 42, 0))
                if beat_i in (1, 3):
                    events.append((tb, "on", 9, 37, 36 if is_dark else 42))
                    events.append((tb + 0.08, "off", 9, 37, 0))

    events.sort(key=lambda e: e[0])
    total_samples = int(dur * TARGET_SR)
    out = np.zeros((total_samples, 2), dtype=np.float32)
    cur = 0
    for ts, kind, ch, note, vel in events:
        target = min(total_samples, int(ts * TARGET_SR))
        if target > cur:
            buf = synth.generate(target - cur)
            out[cur:target] = np.frombuffer(buf, dtype=np.float32).reshape(-1, 2)
            cur = target
        if kind == "on":
            synth.noteon(ch, int(note), int(vel))
        else:
            synth.noteoff(ch, int(note))
    if cur < total_samples:
        buf = synth.generate(total_samples - cur)
        out[cur:total_samples] = np.frombuffer(buf, dtype=np.float32).reshape(-1, 2)

    return schroeder_reverb_stereo(out, wet=0.26 if is_ambient or is_dark else 0.18, room=0.80)


def build_music_bed(
    out_mp3: Path,
    mode: str,
    total_dur: float,
    bpm: float,
    musical_key: str,
    base_volume: float,
    duck_ratio: float,
    fade_in: float,
    fade_out: float,
    speech_spans: list[tuple[float, float]],
    pause_cue: dict[str, Any] | None,
    chord_progression: str = "",
    mood: str = "",
) -> str:
    dur = max(2.0, total_dur + 0.8)
    n = int(dur * TARGET_SR)
    t = np.linspace(0, dur, n, endpoint=False)
    root = parse_root_hz(musical_key)
    is_minor = "maj" not in (musical_key or "").lower()
    third = 2 ** ((3 if is_minor else 4) / 12)
    fifth = 2 ** (7 / 12)
    bpm = max(60.0, min(180.0, float(bpm or 120.0)))
    beat_sec = 60.0 / bpm
    engine_label = "dsp:karplus_strong"

    mix_stereo: np.ndarray | None = None

    if mode == "ambient_bed":
        rng = np.random.default_rng(1518)
        # Organic Brownian rain + bandpass fluorescent hum + modulated sub-drone
        rain_l = butter_filter(brown_noise(n, rng), (180.0, 2200.0), "band", 2) * 0.24
        rain_r = butter_filter(brown_noise(n, rng), (180.0, 2200.0), "band", 2) * 0.24
        hum_base = 0.13 * np.sin(2 * np.pi * 60.0 * t) + 0.06 * np.sin(2 * np.pi * 120.0 * t)
        hum = butter_filter(hum_base.astype(np.float32), 260.0, "low", 2)
        drone_f = root * 0.25
        while drone_f < 42.0:
            drone_f *= 2.0
        drone = 0.30 * np.sin(2 * np.pi * drone_f * t) * (0.70 + 0.30 * np.sin(2 * np.pi * 0.12 * t))
        amb = np.column_stack([rain_l + hum + drone, rain_r + hum + drone]).astype(np.float32)
        sf_layer = render_soundfont_stereo("ambient_bed", dur, bpm, musical_key, chord_progression, mood)
        if sf_layer is not None:
            pk_sf = float(np.max(np.abs(sf_layer)))
            if pk_sf > 1e-6:
                sf_layer = (sf_layer / pk_sf) * 0.34
            mix_stereo = amb * 0.72 + sf_layer
            engine_label = "soundfont+dsp:ambient"
        else:
            mix_stereo = schroeder_reverb_stereo(amb, wet=0.25, room=0.82)
            engine_label = "dsp:ambient_pink_reverb"
    else:
        # Prefer SoundFont2 rendering via tinysoundfont + GeneralUser-GS.sf2
        if mode in ("soundfont_groove", "soundfont_cinematic", "procedural_groove"):
            sf_mix = render_soundfont_stereo(mode, dur, bpm, musical_key, chord_progression, mood)
            if sf_mix is not None and float(np.max(np.abs(sf_mix))) > 1e-5:
                mix_stereo = sf_mix
                engine_label = f"soundfont:{SOUNDFONT_PATH.name}"

        # Upgraded Karplus-Strong + pink-noise kick fallback if SoundFont is unavailable
        if mix_stereo is None:
            rng = np.random.default_rng(2026)
            bar_sec = beat_sec * 4
            chords = parse_chord_progression(chord_progression, musical_key)
            pad = np.zeros(n, dtype=np.float32)
            total_bars = int(np.ceil(dur / bar_sec)) + 1
            for b in range(total_bars):
                r_midi, ivs = chords[b % len(chords)]
                f0 = 440.0 * (2.0 ** ((r_midi - 69) / 12.0))
                t0 = b * bar_sec
                t1 = t0 + bar_sec
                m = (t >= t0) & (t < t1)
                if not np.any(m):
                    continue
                loc = t[m] - t0
                env = np.minimum(1.0, loc / 0.14) * np.minimum(1.0, np.maximum(0.0, (t1 - t[m]) / 0.24))
                chord_sig = np.zeros_like(loc)
                for iv in ivs:
                    fi = f0 * (2.0 ** (iv / 12.0))
                    chord_sig += 0.14 * (np.sin(2 * np.pi * fi * loc) + 0.18 * np.sin(2 * np.pi * fi * 1.003 * loc))
                pad[m] += (chord_sig * env).astype(np.float32)
            pad = butter_filter(pad, 1400.0, "low", 2)

            pluck = np.zeros(n, dtype=np.float32)
            step = beat_sec / 2
            for i in range(int(dur / step)):
                ts = i * step
                bar_i = int(ts / bar_sec) % len(chords)
                r_midi, ivs = chords[bar_i]
                note_midi = r_midi + 12 + ivs[i % len(ivs)]
                freq = 440.0 * (2.0 ** ((note_midi - 69) / 12.0))
                i0 = int(ts * TARGET_SR)
                p_dur = min(0.45, (n - i0) / TARGET_SR)
                if p_dur <= 0.04:
                    continue
                ps = karplus_strong_pluck(freq, p_dur, rng, 0.992)
                amp = 0.28 if i % 2 == 0 else 0.16
                pluck[i0 : i0 + len(ps)] += ps * amp

            kick = np.zeros(n, dtype=np.float32)
            for b in range(int(dur / beat_sec)):
                ts = b * beat_sec
                i0 = int(ts * TARGET_SR)
                i1 = min(n, i0 + int(0.16 * TARGET_SR))
                if i1 <= i0:
                    continue
                loc = np.arange(i1 - i0) / TARGET_SR
                ph = 2 * np.pi * np.cumsum(98.0 * np.exp(-loc * 26.0) + 48.0) / TARGET_SR
                kick[i0:i1] += 0.26 * np.exp(-loc * 16.0) * np.sin(ph)

            mono = (0.38 * pad + 0.44 * pluck + 0.34 * kick).astype(np.float32)
            # Subtle stereo Haas offset for width
            shift = int(0.009 * TARGET_SR)
            stereo = np.column_stack([mono, np.roll(mono, shift)]).astype(np.float32)
            mix_stereo = schroeder_reverb_stereo(stereo, wet=0.22, room=0.76)

    # Ducking envelope during speech
    env = np.ones(n, dtype=np.float32)
    duck_val = max(0.05, min(0.9, float(duck_ratio or 0.25)))
    for s0, s1 in speech_spans:
        i0 = max(0, int((s0 - 0.08) * TARGET_SR))
        i1 = min(n, int((s1 + 0.12) * TARGET_SR))
        if i1 > i0:
            env[i0:i1] = np.minimum(env[i0:i1], duck_val)

    # Intentional silence / comedy pause drop
    if pause_cue:
        p0 = float(pause_cue["startSec"])
        p1 = float(pause_cue["endSec"])
        p_vol = max(0.0, min(0.5, float(pause_cue.get("duckToVolume", 0.08))))
        m_low = (t >= p0) & (t < p1)
        env[m_low] = np.minimum(env[m_low], p_vol)

    # Fade in & fade out
    fi = max(0.05, min(4.0, float(fade_in or 0.2)))
    fo = max(0.05, min(4.0, float(fade_out or 1.0)))
    m_in = t < fi
    env[m_in] *= np.linspace(0.0, 1.0, int(np.sum(m_in)), dtype=np.float32)
    m_out = t > max(0.0, total_dur - fo)
    if np.any(m_out):
        rem = np.clip((total_dur - t[m_out]) / fo, 0.0, 1.0)
        env[m_out] *= rem.astype(np.float32)

    # Smooth envelope with tiny moving average to avoid clicks
    win = int(TARGET_SR * 0.025)
    if win > 1:
        env = np.convolve(env, np.ones(win, dtype=np.float32) / win, mode="same")

    pk = float(np.max(np.abs(mix_stereo)))
    if pk > 1e-6:
        mix_stereo = (mix_stereo / pk) * max(0.05, min(1.0, float(base_volume or 0.28))) * env[:, None]

    tmp_wav = out_mp3.with_suffix(".tmp.wav")
    sf.write(tmp_wav, mix_stereo.astype(np.float32), TARGET_SR)
    run_ffmpeg(["-i", str(tmp_wav), "-c:a", "libmp3lame", "-b:a", "192k", str(out_mp3)])
    tmp_wav.unlink(missing_ok=True)
    return engine_label


def resolve_speech_exe() -> str:
    local_app = os.environ.get("LOCALAPPDATA", "")
    if local_app:
        candidate = Path(local_app) / "Programs" / "speech.cpp" / "current" / "speech.exe"
        if candidate.exists():
            return str(candidate)
    return "speech"


def cmd_synth_line(job: dict[str, Any]) -> None:
    line_id = str(job["lineId"])
    text = str(job["text"]).strip()
    engine = str(job.get("engine", "kokoro-onnx"))
    voice_id = str(job.get("voiceId", "am_michael"))
    speed = max(0.7, min(1.5, float(job.get("speed", 1.14))))
    af_filter = str(job.get("ffmpegAf", "loudnorm=I=-16:TP=-1.5:LRA=7")).strip()
    whisper_model_name = str(job.get("whisperModel", "base.en"))
    align_words = bool(job.get("alignWords", True))
    out_dir = Path(job["linesDir"])
    out_dir.mkdir(parents=True, exist_ok=True)

    out_wav = out_dir / f"{line_id}.wav"
    words_json = out_dir / f"{line_id}.words.json"
    raw_tmp = out_dir / f"_{line_id}_raw.wav"
    raw_mp3 = out_dir / f"_{line_id}_raw.mp3"

    try:
        if engine == "raw_file":
            src = Path(job["rawAudioPath"])
            run_ffmpeg(["-i", str(src), "-ar", str(TARGET_SR), "-ac", "1", str(raw_tmp)])
            samples, sr = sf.read(raw_tmp, dtype="float32")
            samples = trim_silence(samples, sr)
            sf.write(raw_tmp, samples, sr)
        elif engine == "qwen3-tts":
            speech_exe = resolve_speech_exe()
            qwen_model = str(job.get("qwenModel") or "qwen3-tts-1.7b:q5_k")
            instructions = str(job.get("instructions") or "").strip()
            cmd = [speech_exe, "tts", qwen_model, "--voice", voice_id, "--language", "en", "-o", str(raw_tmp)]
            if instructions and "0.6b" not in qwen_model.lower():
                cmd.extend(["--instructions", instructions])
            cmd.append(text)
            subprocess.run(cmd, check=True)
            samples, sr = sf.read(raw_tmp, dtype="float32")
            samples = trim_silence(samples, sr)
            sf.write(raw_tmp, samples, sr)
        elif engine == "edge-tts":
            rate_str = str(job.get("edgeRate") or speed_to_edge_rate(speed))
            pitch_str = str(job.get("edgePitch") or "+0Hz")
            asyncio.run(run_edge_tts(text, voice_id, rate_str, pitch_str, raw_mp3))
            run_ffmpeg(["-i", str(raw_mp3), "-ar", str(TARGET_SR), "-ac", "1", str(raw_tmp)])
            samples, sr = sf.read(raw_tmp, dtype="float32")
            samples = trim_silence(samples, sr)
            sf.write(raw_tmp, samples, sr)
        else:
            from kokoro_onnx import Kokoro

            kokoro = Kokoro(str(MODEL_DIR / "kokoro-v1.0.onnx"), str(MODEL_DIR / "voices-v1.0.bin"))
            k_samples, k_sr = kokoro.create(text, voice=voice_id, speed=speed, lang="en-us")
            k_samples = trim_silence(np.asarray(k_samples, dtype=np.float32), int(k_sr))
            sf.write(raw_tmp, k_samples, int(k_sr))

        # Apply speaker FFmpeg FX chain and normalize to 48kHz mono
        af_parts = [p for p in [af_filter] if p]
        if not any("loudnorm" in p for p in af_parts):
            lufs = float(job.get("masterLoudnessLufs", -16))
            af_parts.append(f"loudnorm=I={lufs}:TP=-1.5:LRA=7")
        af = ",".join(af_parts)
        run_ffmpeg(["-i", str(raw_tmp), "-af", af, "-ar", str(TARGET_SR), "-ac", "1", str(out_wav)])

        # Post-FX safety trim if FX added excessive leading/trailing silence (keep reverb tails!)
        final_data, sr = sf.read(out_wav, dtype="float32")
        if final_data.ndim > 1:
            final_data = final_data.mean(axis=1)
        dur = round(len(final_data) / sr, 3)

        # Per-clip word alignment with faster-whisper
        w_words: list[tuple[str, float, float]] = []
        if align_words:
            try:
                from faster_whisper import WhisperModel

                wm = WhisperModel(whisper_model_name, device="cpu", compute_type="int8")
                segs, _ = wm.transcribe(str(out_wav), language="en", word_timestamps=True)
                w_words = [(w.word.strip(), float(w.start), float(w.end)) for s in segs if s.words for w in s.words]
            except Exception:
                w_words = []

        aligned = align_local_words(text, w_words, dur)
        words_json.write_text(json.dumps(aligned, indent=2) + "\n", encoding="utf-8")

        emit_json(
            {
                "ok": True,
                "lineId": line_id,
                "fileName": out_wav.name,
                "durationSec": dur,
                "wordCount": len(aligned),
            }
        )
    finally:
        raw_tmp.unlink(missing_ok=True)
        raw_mp3.unlink(missing_ok=True)


def cmd_slice_batch(job: dict[str, Any]) -> None:
    """Slice one batched TTS WAV (e.g. 1-RPD Gemini TTS call) into per-line clips using faster-whisper."""
    master_raw = Path(job["masterRawPath"])
    lines_dir = Path(job["linesDir"])
    lines_dir.mkdir(parents=True, exist_ok=True)
    lines_spec: list[dict[str, Any]] = job.get("lines", [])
    whisper_model_name = str(job.get("whisperModel", "base.en"))
    lufs = float(job.get("masterLoudnessLufs", -16))

    if not master_raw.exists() or not lines_spec:
        emit_json({"ok": False, "error": "Missing masterRawPath or lines for slice-batch."})
        sys.exit(1)

    norm_wav = lines_dir / "_batch_norm.wav"
    run_ffmpeg(["-i", str(master_raw), "-ar", str(TARGET_SR), "-ac", "1", str(norm_wav)])
    audio, sr = sf.read(norm_wav, dtype="float32")
    if audio.ndim > 1:
        audio = audio.mean(axis=1)
    total_dur = len(audio) / sr

    from faster_whisper import WhisperModel

    wm = WhisperModel(whisper_model_name, device="cpu", compute_type="int8")
    segs, _ = wm.transcribe(str(norm_wav), language="en", word_timestamps=True)
    w_words = [(w.word.strip(), float(w.start), float(w.end)) for s in segs if s.words for w in s.words]
    nw = len(w_words)
    wi = 0

    results: list[dict[str, Any]] = []
    try:
        # First pass: align each script line to Whisper words so we have rough boundaries for every line
        line_entries: list[dict[str, Any]] = []
        raw_spans: list[tuple[float, float]] = []
        for idx, line in enumerate(lines_spec):
            lid = str(line["lineId"])
            text = str(line["text"]).strip()
            af_filter = str(line.get("ffmpegAf") or f"loudnorm=I={lufs}:TP=-1.5:LRA=7").strip()
            raw_tokens = text.replace("...", " ").replace("—", " ").replace("–", " ").split()
            clean_tokens = [t.strip(".,!?;:\"'()[]{}") for t in raw_tokens if t.strip(".,!?;:\"'()[]{}")]
            target_n = len(clean_tokens)

            matched_words: list[tuple[str, float, float]] = []
            if nw > 0 and wi < nw and target_n > 0:
                first_norm = normalize_token(clean_tokens[0])
                start_idx = wi
                for j in range(wi, min(nw, wi + 4)):
                    nt = normalize_token(w_words[j][0])
                    if nt == first_norm or (first_norm and nt and (nt.startswith(first_norm) or first_norm.startswith(nt))):
                        start_idx = j
                        break

                if idx == len(lines_spec) - 1:
                    end_idx = nw - 1
                else:
                    last_norm = normalize_token(clean_tokens[-1])
                    approx_end = min(nw - 1, start_idx + target_n - 1)
                    end_idx = approx_end
                    lo = max(start_idx, approx_end - 3)
                    hi = min(nw - 1, approx_end + 3)
                    for j in range(lo, hi + 1):
                        nt = normalize_token(w_words[j][0])
                        if nt == last_norm or (last_norm and nt and (nt.startswith(last_norm) or last_norm.startswith(nt))):
                            end_idx = j
                            break
                matched_words = w_words[start_idx : end_idx + 1]
                wi = end_idx + 1

            if matched_words:
                raw_s0 = max(0.0, matched_words[0][1])
                raw_s1 = min(total_dur, matched_words[-1][2])
            else:
                prev_end = raw_spans[-1][1] if raw_spans else 0.0
                rem_lines = max(1, len(lines_spec) - idx)
                span = max(0.4, (total_dur - prev_end) / rem_lines)
                raw_s0 = prev_end
                raw_s1 = min(total_dur, raw_s0 + span)

            raw_spans.append((raw_s0, raw_s1))
            line_entries.append({
                "lid": lid,
                "text": text,
                "af_filter": af_filter,
                "matched_words": matched_words,
            })

        # Second pass: snap every rough boundary to real quiet energy valleys in the waveform
        snapped_spans = find_boundary_cut_points(audio, sr, raw_spans)

        for entry, (s0, s1) in zip(line_entries, snapped_spans):
            lid = entry["lid"]
            text = entry["text"]
            af_filter = entry["af_filter"]
            matched_words = entry["matched_words"]

            i0 = max(0, int(s0 * sr))
            i1 = min(len(audio), max(i0 + int(0.15 * sr), int(s1 * sr)))
            clip = audio[i0:i1].copy()
            # Gentle fade only on the edge silence so speech transients stay intact
            fade = min(int(sr * 0.014), max(0, len(clip) // 8))
            if fade > 0:
                clip[:fade] *= np.linspace(0.0, 1.0, fade, dtype=np.float32)
                clip[-fade:] *= np.linspace(1.0, 0.0, fade, dtype=np.float32)

            tmp_slice = lines_dir / f"_{lid}_slice.wav"
            out_wav = lines_dir / f"{lid}.wav"
            sf.write(tmp_slice, clip, sr)
            af_parts = [p for p in [af_filter] if p]
            if not any("loudnorm" in p for p in af_parts):
                af_parts.append(f"loudnorm=I={lufs}:TP=-1.5:LRA=7")
            run_ffmpeg(["-i", str(tmp_slice), "-af", ",".join(af_parts), "-ar", str(TARGET_SR), "-ac", "1", str(out_wav)])
            tmp_slice.unlink(missing_ok=True)

            final_data, fsr = sf.read(out_wav, dtype="float32")
            if final_data.ndim > 1:
                final_data = final_data.mean(axis=1)
            dur = round(len(final_data) / fsr, 3)

            local_w = [(w[0], max(0.0, w[1] - s0), max(0.0, w[2] - s0)) for w in matched_words]
            aligned = align_local_words(text, local_w, dur)
            (lines_dir / f"{lid}.words.json").write_text(json.dumps(aligned, indent=2) + "\n", encoding="utf-8")

            results.append(
                {
                    "lineId": lid,
                    "fileName": out_wav.name,
                    "durationSec": dur,
                    "wordCount": len(aligned),
                    "_endSec": s1,
                }
            )
    finally:
        norm_wav.unlink(missing_ok=True)

    for r in results:
        r.pop("_endSec", None)
    emit_json({"ok": True, "clips": results, "totalSourceSec": round(total_dur, 3)})


def cmd_assemble(job: dict[str, Any]) -> None:
    project_dir = Path(job["projectDir"])
    assets_dir = project_dir / "assets"
    lines_dir = assets_dir / "lines"
    assets_dir.mkdir(parents=True, exist_ok=True)

    lines_spec: list[dict[str, Any]] = job.get("lines", [])
    outro_hold = max(0.1, min(8.0, float(job.get("outroHoldSec", 0.6))))
    base_lead = 0.18
    cursor = base_lead
    chunks: list[np.ndarray] = [np.zeros(int(base_lead * TARGET_SR), dtype=np.float32)]

    clips_out: list[dict[str, Any]] = []
    words_out: list[dict[str, Any]] = []
    counts: dict[str, int] = {}
    scene_cuts: dict[str, float] = {}
    speech_spans: list[tuple[float, float]] = []
    line_timings_by_id: dict[str, dict[str, Any]] = {}

    for idx, line in enumerate(lines_spec):
        lid = str(line["lineId"])
        wav_path = lines_dir / f"{lid}.wav"
        if not wav_path.exists():
            emit_json({"ok": False, "error": f"Missing audio clip for line {lid}. Synthesize all lines first."})
            sys.exit(1)

        samples, sr = sf.read(wav_path, dtype="float32")
        if samples.ndim > 1:
            samples = samples.mean(axis=1)
        if sr != TARGET_SR:
            tmp_rs = lines_dir / f"_{lid}_rs.wav"
            run_ffmpeg(["-i", str(wav_path), "-ar", str(TARGET_SR), "-ac", "1", str(tmp_rs)])
            samples, sr = sf.read(tmp_rs, dtype="float32")
            tmp_rs.unlink(missing_ok=True)

        lead_in = max(0.0, min(6.0, float(line.get("leadInSec", 0.0))))
        pause_after = max(0.0, min(6.0, float(line.get("pauseAfterSec", 0.24))))
        if lead_in > 0:
            chunks.append(np.zeros(int(lead_in * TARGET_SR), dtype=np.float32))
            cursor += lead_in

        dur = round(len(samples) / TARGET_SR, 3)
        start_sec = round(cursor, 3)
        end_sec = round(cursor + dur, 3)
        scene_key = str(line.get("sceneId", 1))
        if scene_key not in scene_cuts:
            scene_cuts[scene_key] = 0.0 if len(scene_cuts) == 0 else max(0.0, round(start_sec - min(0.14, lead_in), 3))

        chunks.append(samples.astype(np.float32))
        speech_spans.append((start_sec, end_sec))

        # Offset local word timings into global video time
        lw_path = lines_dir / f"{lid}.words.json"
        if lw_path.exists():
            local_words = json.loads(lw_path.read_text(encoding="utf-8"))
        else:
            local_words = align_local_words(str(line.get("text", "")), [], dur)

        for lw in local_words:
            w_text = str(lw.get("word", "")).strip()
            if not w_text:
                continue
            tok_base = "@" + normalize_token(w_text)
            c = counts.get(tok_base, 0) + 1
            counts[tok_base] = c
            item = {
                "word": w_text,
                "start": round(start_sec + float(lw.get("start", 0.0)), 3),
                "end": round(start_sec + float(lw.get("end", 0.0)), 3),
                "token": tok_base if c == 1 else f"{tok_base}#{c}",
                "speaker": str(line.get("speaker", "narrator")),
                "lineId": lid,
                "sceneId": int(line.get("sceneId", 1)),
            }
            words_out.append(item)

        clip_meta = {
            "lineId": lid,
            "index": idx,
            "sceneId": int(line.get("sceneId", 1)),
            "speaker": str(line.get("speaker", "narrator")),
            "role": str(line.get("role", "setup")),
            "text": str(line.get("text", "")),
            "file": f"assets/lines/{lid}.wav",
            "leadInSec": lead_in,
            "startSec": start_sec,
            "endSec": end_sec,
            "durationSec": dur,
            "pauseAfterSec": pause_after,
            "engine": str(line.get("engine", "kokoro-onnx")),
            "voiceId": str(line.get("voiceId", "")),
        }
        clips_out.append(clip_meta)
        line_timings_by_id[lid] = clip_meta

        chunks.append(np.zeros(int(pause_after * TARGET_SR), dtype=np.float32))
        cursor += dur + pause_after

    # Outro hold pad so end cards / A-B choice overlays breathe
    chunks.append(np.zeros(int(outro_hold * TARGET_SR), dtype=np.float32))
    total_dur = round(cursor + outro_hold, 3)

    raw_master = assets_dir / "_narration_assembled.wav"
    narration_wav = assets_dir / "narration.wav"
    narration_mp3 = assets_dir / "narration.mp3"
    sf.write(raw_master, np.concatenate(chunks) if chunks else np.zeros(TARGET_SR, dtype=np.float32), TARGET_SR)
    lufs = float(job.get("masterLoudnessLufs", -16))
    run_ffmpeg(["-i", str(raw_master), "-af", f"loudnorm=I={lufs}:TP=-1.5:LRA=7", "-ar", str(TARGET_SR), "-ac", "1", str(narration_wav)])
    run_ffmpeg(["-i", str(narration_wav), "-c:a", "libmp3lame", "-b:a", "192k", str(narration_mp3)])
    raw_master.unlink(missing_ok=True)

    words_path = assets_dir / "words.json"
    words_path.write_text(json.dumps(words_out, indent=2) + "\n", encoding="utf-8")

    # Resolve trigger word helper
    def resolve_cue_time(line_id: str | None, trigger_word: str, offset_sec: float) -> float:
        tw = normalize_token(trigger_word)
        if tw:
            for w in words_out:
                if line_id and w.get("lineId") != line_id:
                    continue
                if normalize_token(w["word"]) == tw or normalize_token(w["word"]).startswith(tw):
                    return max(0.0, round(float(w["start"]) + offset_sec, 3))
        if line_id and line_id in line_timings_by_id:
            return max(0.0, round(float(line_timings_by_id[line_id]["startSec"]) + offset_sec, 3))
        return max(0.0, round(total_dur * 0.5 + offset_sec, 3))

    # Resolve silence drop cue
    pause_cfg = job.get("music", {}).get("pauseCue") or {}
    silence_drop = None
    if pause_cfg.get("enabled"):
        drop_start = resolve_cue_time(
            pause_cfg.get("lineId"),
            str(pause_cfg.get("triggerWord", "")),
            float(pause_cfg.get("offsetSec", -0.25)),
        )
        drop_dur = max(0.15, min(3.0, float(pause_cfg.get("durationSec", 0.85))))
        silence_drop = {
            "startSec": drop_start,
            "endSec": round(min(total_dur, drop_start + drop_dur), 3),
            "duckToVolume": float(pause_cfg.get("duckToVolume", 0.08)),
            "reason": str(pause_cfg.get("reason", "")),
        }

    # Optional music / ambience bed
    music_file_name = None
    music_engine_used = None
    music_cfg = job.get("music") or {}
    if job.get("includeMusic", True) and music_cfg.get("mode", "none") != "none":
        mode = str(music_cfg.get("mode", "procedural_groove"))
        music_file_name = "ambience.mp3" if mode == "ambient_bed" else "music.mp3"
        music_engine_used = build_music_bed(
            assets_dir / music_file_name,
            mode=mode,
            total_dur=total_dur,
            bpm=float(music_cfg.get("bpm", 120)),
            musical_key=str(music_cfg.get("musicalKey", "A minor")),
            base_volume=float(music_cfg.get("baseVolume", 0.28)),
            duck_ratio=float(music_cfg.get("duckRatio", 0.25)),
            fade_in=float(music_cfg.get("fadeInSec", 0.2)),
            fade_out=float(music_cfg.get("fadeOutSec", 1.0)),
            speech_spans=speech_spans,
            pause_cue=silence_drop,
            chord_progression=str(music_cfg.get("chordProgression", "")),
            mood=str(music_cfg.get("mood", "")),
        )

    # Optional SFX cues (CC0 Kenney library first, upgraded NumPy DSP fallback)
    sfx_out: list[dict[str, Any]] = []
    if job.get("includeSfx", True):
        for idx, cue in enumerate(job.get("sfx", [])):
            fname = str(cue.get("fileName") or f"sfx-cue-{idx+1}.wav")
            if not fname.endswith(".wav"):
                fname = re.sub(r"\.[^.]+$", "", fname) + ".wav"
            out_sfx = assets_dir / fname
            cue_dur = float(cue.get("durationSec", 0.45))
            cue_cat = str(cue.get("category", "impact"))
            cue_prompt = str(cue.get("prompt", ""))
            sfx_source = resolve_cc0_sfx(out_sfx, cue_cat, cue_dur, cue_prompt, fname, 1000 + idx * 37)
            if not sfx_source:
                synth_sfx_file(out_sfx, cue_cat, cue_dur, 1000 + idx * 37)
                sfx_source = "dsp:procedural"
            cue_time = resolve_cue_time(
                cue.get("lineId"),
                str(cue.get("triggerWord", "")),
                float(cue.get("offsetSec", 0.0)),
            )
            sfx_out.append(
                {
                    "id": str(cue.get("id", f"sfx-{idx+1}")),
                    "fileName": fname,
                    "category": cue_cat,
                    "source": sfx_source,
                    "timeSec": cue_time,
                    "durationSec": round(cue_dur, 3),
                    "volume": float(cue.get("volume", 0.78)),
                    "lineId": cue.get("lineId"),
                    "triggerWord": str(cue.get("triggerWord", "")),
                }
            )

    timeline = {
        "version": 1,
        "projectId": str(job.get("projectId", project_dir.name)),
        "channelId": str(job.get("channelId", "")),
        "assembledAt": datetime.now(timezone.utc).isoformat(),
        "totalDurationSec": total_dur,
        "outroHoldSec": outro_hold,
        "sceneCuts": scene_cuts,
        "clips": clips_out,
        "sfx": sfx_out,
        "silenceDrop": silence_drop,
        "musicFile": f"assets/{music_file_name}" if music_file_name else None,
        "musicEngine": music_engine_used,
        "narrationFile": "assets/narration.mp3",
        "wordsFile": "assets/words.json",
    }

    (project_dir / "timeline.json").write_text(json.dumps(timeline, indent=2) + "\n", encoding="utf-8")
    emit_json(
        {
            "ok": True,
            "totalDurationSec": total_dur,
            "wordCount": len(words_out),
            "musicFile": music_file_name,
            "musicEngine": music_engine_used,
            "sfxCount": len(sfx_out),
            "sfxSources": [s["source"] for s in sfx_out],
        }
    )


def main() -> None:
    if len(sys.argv) < 3:
        emit_json({"ok": False, "error": "Usage: studio_audio.py <synth-line|assemble> <job.json>"})
        sys.exit(1)
    cmd = sys.argv[1]
    job_path = Path(sys.argv[2])
    try:
        job = json.loads(job_path.read_text(encoding="utf-8"))
        if cmd == "synth-line":
            cmd_synth_line(job)
        elif cmd == "slice-batch":
            cmd_slice_batch(job)
        elif cmd == "assemble":
            cmd_assemble(job)
        else:
            emit_json({"ok": False, "error": f"Unknown subcommand: {cmd}"})
            sys.exit(1)
    except Exception as exc:
        emit_json({"ok": False, "error": str(exc)})
        sys.exit(1)


if __name__ == "__main__":
    main()
