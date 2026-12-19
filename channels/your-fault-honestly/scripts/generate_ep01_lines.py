"""Generate expressive per-line Edge-TTS voice clips (with pitch/rate/FX acting) + exact durations for Ep 01."""

from __future__ import annotations

import asyncio
import json
import subprocess
from pathlib import Path

import edge_tts
import soundfile as sf

EP_DIR = Path(__file__).resolve().parent.parent / "stories" / "story-01-night-shift-rulebook" / "episodes" / "ep-01"
LINES_DIR = EP_DIR / "assets" / "lines"

# (id, speaker, voice, rate, pitch, text, visual_start_hint, af_extra)
LINE_SPECS = [
    ("line-01", "clerk", "en-US-AndrewMultilingualNeural", "-3%", "-1Hz",
     "First night on the night shift.", 1.55, ""),
    ("line-02", "clerk", "en-US-AndrewMultilingualNeural", "-3%", "-1Hz",
     "Nobody told me why the last guy quit... until this thing walked in.", 4.00, ""),
    ("line-03", "clerk", "en-US-AndrewMultilingualNeural", "-3%", "-1Hz",
     "My manager left two rules on the register:", 8.55, ""),
    ("line-04", "clerk", "en-US-AndrewMultilingualNeural", "-3%", "-1Hz",
     "never look directly at its eyes... and charge a buck fifty extra for cheese.", 11.25, ""),
    ("line-05", "clerk", "en-US-AndrewMultilingualNeural", "-3%", "-1Hz",
     "It pointed right at the roller grill. Fine... one mystery hot dog.", 15.80, ""),
    ("line-06", "entity", "en-US-ChristopherNeural", "-24%", "-28Hz",
     "Two-for-one Tuesday deal. No cheese.", 21.65,
     "apad=pad_dur=0.4,lowpass=f=2400,aecho=0.85:0.72:45|92:0.32|0.18,loudnorm=I=-15:TP=-1.5:LRA=7"),
    ("line-07", "clerk", "en-US-AndrewMultilingualNeural", "-6%", "-1Hz",
     "Wait... it's Wednesday.", 26.70, "loudnorm=I=-17:TP=-1.5:LRA=7"),
    ("line-08", "clerk", "en-US-AndrewMultilingualNeural", "-1%", "-1Hz",
     "And the register wants a manager override code... written on the whiteboard right behind its head.", 29.00,
     "loudnorm=I=-17:TP=-1.5:LRA=7"),
    ("line-09", "clerk", "en-US-AndrewMultilingualNeural", "-2%", "-1Hz",
     "Look up for the code, I break Rule 1.", 34.90, ""),
    ("line-10", "clerk", "en-US-AndrewMultilingualNeural", "-2%", "-1Hz",
     "Give it two free hot dogs, my manager fires me... or worse.", 37.85, ""),
    ("line-11", "clerk", "en-US-AndrewMultilingualNeural", "-4%", "-1Hz",
     "Your fault, honestly. A... or B?", 42.85, ""),
]


async def synth_one(spec: tuple[str, str, str, str, str, str, float, str]) -> dict:
    lid, speaker, voice, rate, pitch, text, hint_start, af_extra = spec
    raw_mp3 = LINES_DIR / f"_{lid}_raw.mp3"
    out_wav = LINES_DIR / f"{lid}.wav"
    if not out_wav.exists() or out_wav.stat().st_size < 1000:
        last_err = None
        for attempt in range(4):
            try:
                if attempt > 0:
                    await asyncio.sleep(1.5 * attempt)
                comm = edge_tts.Communicate(text=text, voice=voice, rate=rate, pitch=pitch)
                await comm.save(str(raw_mp3))
                last_err = None
                break
            except Exception as err:
                last_err = err
        if last_err is not None:
            raise last_err

        af = "silenceremove=start_periods=1:start_threshold=-42dB:stop_periods=-1:stop_duration=0.3:stop_threshold=-42dB"
        if af_extra:
            af = f"{af},{af_extra}"
        else:
            af = f"{af},loudnorm=I=-16:TP=-1.5:LRA=7"

        subprocess.run(
            ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(raw_mp3), "-af", af, "-ar", "48000", "-ac", "1", str(out_wav)],
            check=True,
        )
        raw_mp3.unlink(missing_ok=True)
    data, sr = sf.read(out_wav, dtype="float32")
    dur = round(len(data) / sr, 3)
    return {
        "id": lid,
        "speaker": speaker,
        "voice": voice,
        "text": text,
        "file": f"assets/lines/{lid}.wav",
        "duration": dur,
        "hintStart": hint_start,
    }


async def main() -> None:
    LINES_DIR.mkdir(parents=True, exist_ok=True)
    results = []
    for spec in LINE_SPECS:
        info = await synth_one(spec)
        results.append(info)
        print(f"  {info['id']} [{info['speaker']:6s}] dur={info['duration']:4.2f}s start~{info['hintStart']:5.2f}s | {info['text']}")
    (LINES_DIR / "manifest.json").write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
    print(f"Saved {len(results)} expressive line takes to {LINES_DIR}")


if __name__ == "__main__":
    asyncio.run(main())
