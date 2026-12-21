# Teeny Tiny Rabbit Holes Visual Pipeline

## Run

```powershell
cd jollowframe-ui
npm run visual -- teeny-tiny-rabbit-holes 008-the-city-built-inside-a-meteor-crater
```

API:

```text
POST /api/studio/teeny-tiny-rabbit-holes/008-the-city-built-inside-a-meteor-crater/visual
```

The current 008 fixture is intentionally blocked by its factual gate because Zeleny/1907 and related climate/water claims are unverified.

For visual testing only, run:

```powershell
npm run visual -- teeny-tiny-rabbit-holes 008-the-city-built-inside-a-meteor-crater --override-facts
```

This override does not change locked narration, audio, or fact-check records. It marks the run as a visual-test override and should not be used for publication.

## Outputs

For a project, outputs are stored under:

```text
channels/<channelId>/projects/<projectId>/visual/
```

- `visual-blueprint.json`
- `fact-gate.json`
- `pipeline-state.json`
- `asset-attribution.json`
- `asset-cache/`
- `shots/`
- `shots.txt`
- `visual-only.mp4`
- final `teeny-tiny-rabbit-holes-visual.mp4`

The pipeline does not rewrite `production.json`, narration, timeline, or existing audio files.

## Optional keys

- `PEXELS_API_KEY`: optional legacy Pexels provider. No key is required for normal operation.
- Keyless replacements: Wikimedia Commons, NASA, Internet Archive, and Openverse.

## Required tools

- Node.js 22+
- FFmpeg and ffprobe on `PATH`
- Existing `givemotion` npm dependency
- Manim optional; specialist Manim shots fall back to Givemotion/FFmpeg when unavailable

Manim is installed via:

```powershell
python -m pip install manim
```

Run live provider smoke tests with:

```powershell
cd jollowframe-ui
npm run test:live
```

## Licensing policy

Unknown licenses are rejected by default. Internet Archive items are never assumed to be public domain. Pexels is only enabled with an API key. No API keys or credentials are committed.
