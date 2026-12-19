"""Synthesize subtle sci-fi ambient music (116 BPM) and crisp SFX cues locally."""

from __future__ import annotations

import subprocess
from pathlib import Path
import numpy as np
import soundfile as sf

OUT = Path("assets/hd189733b")
OUT.mkdir(parents=True, exist_ok=True)
SR = 48000


def write_wav(name: str, audio: np.ndarray) -> Path:
    p = OUT / name
    peak = np.max(np.abs(audio))
    if peak > 0:
        audio = audio / peak * 0.82
    sf.write(p, audio.astype(np.float32), SR)
    return p


def make_music(dur: float = 31.0, bpm: float = 116.0) -> None:
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    beat_sec = 60.0 / bpm
    # Deep warm analog pad chord progression (D minor -> Bb major -> F major -> C sus4)
    chords = [
        [73.42, 146.83, 220.00, 261.63, 349.23],
        [58.27, 116.54, 174.61, 233.08, 293.66],
        [87.31, 174.61, 220.00, 261.63, 349.23],
        [65.41, 130.81, 196.00, 261.63, 329.63],
    ]
    bar_sec = beat_sec * 4
    pad = np.zeros_like(t)
    for idx, freqs in enumerate(chords):
        # Repeat 4-bar cycle across 31s
        for rep in range(5):
            t0 = (rep * 4 + idx) * bar_sec
            t1 = t0 + bar_sec
            if t0 >= dur:
                continue
            mask = (t >= t0) & (t < t1)
            local = t[mask] - t0
            env = np.minimum(1.0, local / 0.25) * np.minimum(1.0, np.maximum(0.0, (t1 - t[mask]) / 0.35))
            sig = np.zeros_like(local)
            for f in freqs:
                sig += 0.22 * np.sin(2 * np.pi * f * local) + 0.08 * np.sin(2 * np.pi * (f * 1.003) * local)
            pad[mask] += sig * env

    # Subtle rhythmic crystalline pulse on 8th notes
    pulse = np.zeros_like(t)
    step = beat_sec / 2
    n_steps = int(dur / step)
    arp_freqs = [587.33, 659.25, 698.46, 880.00, 698.46, 659.25, 587.33, 523.25]
    for i in range(n_steps):
        ts = i * step
        i0 = int(ts * SR)
        ln = int(0.18 * SR)
        i1 = min(len(t), i0 + ln)
        if i1 <= i0:
            continue
        loc = np.arange(i1 - i0) / SR
        f = arp_freqs[i % len(arp_freqs)]
        env = np.exp(-loc * 18.0) * (0.35 if i % 2 == 0 else 0.16)
        pulse[i0:i1] += env * np.sin(2 * np.pi * f * loc)

    # Soft sub-kick pulse on every beat
    kick = np.zeros_like(t)
    for b in range(int(dur / beat_sec)):
        ts = b * beat_sec
        i0 = int(ts * SR)
        ln = int(0.22 * SR)
        i1 = min(len(t), i0 + ln)
        if i1 <= i0:
            continue
        loc = np.arange(i1 - i0) / SR
        freq_sweep = 95.0 * np.exp(-loc * 22.0) + 42.0
        phase = 2 * np.pi * np.cumsum(freq_sweep) / SR
        kick[i0:i1] += 0.30 * np.exp(-loc * 16.0) * np.sin(phase)

    mix = 0.55 * pad + 0.32 * pulse + 0.45 * kick
    wav_p = write_wav("music.wav", mix)
    mp3_p = OUT / "music.mp3"
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(wav_p), "-c:a", "libmp3lame", "-b:a", "192k", str(mp3_p)],
        check=True,
    )
    wav_p.unlink(missing_ok=True)


def make_sfx() -> None:
    rng = np.random.default_rng(42)

    # 1. Crystalline glass shimmer (for hook glass rain burst)
    dur = 1.2
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    glass = np.zeros_like(t)
    for k, f in enumerate([1760, 2349, 3136, 4186, 5274]):
        delay = k * 0.045
        m = t >= delay
        loc = t[m] - delay
        glass[m] += np.exp(-loc * 5.2) * np.sin(2 * np.pi * f * loc) * (0.28 / (k + 1) ** 0.4)
    write_wav("sfx-glass.wav", glass)

    # 2. Smooth whoosh (scene sweeps)
    dur = 0.65
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    noise = rng.normal(0, 1, len(t))
    # Simple moving average lowpass + swell envelope
    win = np.hanning(len(t))
    kernel = np.ones(48) / 48.0
    whoosh = np.convolve(noise, kernel, mode="same") * win
    write_wav("sfx-whoosh.wav", whoosh)

    # 3. Warm thermal swell (1,000 C heat)
    dur = 1.0
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    env = np.sin(np.pi * t / dur) ** 1.4
    heat = env * (0.5 * np.sin(2 * np.pi * 110 * t) + 0.35 * np.sin(2 * np.pi * 165 * t) + 0.15 * np.sin(2 * np.pi * 220 * t))
    write_wav("sfx-heat.wav", heat)

    # 4. High-speed sideways gale gust (5,400 mph wind)
    dur = 1.4
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    noise = rng.normal(0, 1, len(t))
    k2 = np.ones(22) / 22.0
    wind = np.convolve(noise, k2, mode="same") * (np.sin(np.pi * t / dur) ** 0.9)
    wind += 0.25 * np.sin(2 * np.pi * (240 + 180 * np.sin(np.pi * t / dur)) * t) * np.sin(np.pi * t / dur)
    write_wav("sfx-wind.wav", wind)

    # 5. Deep cosmic finale chime
    dur = 1.8
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    fin = np.exp(-t * 2.1) * (0.5 * np.sin(2 * np.pi * 293.66 * t) + 0.35 * np.sin(2 * np.pi * 440.0 * t) + 0.2 * np.sin(2 * np.pi * 587.33 * t))
    write_wav("sfx-finale.wav", fin)


if __name__ == "__main__":
    make_music()
    make_sfx()
    print("Generated hd189733b music.mp3 and 5 SFX wavs.")
