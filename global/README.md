# Jollowframe Network Structure

This document serves as the definitive reference for the jollowframe content management and production system.

## Directory Structure

```
jollowframe/
│
├── package.json                    # Root package.json for workspace management
├── .gitignore                      # Global gitignore
│
├── global/                         # Network-wide shared resources and configs
│   ├── MASTER_CONTEXT.md          # Live state registry and documentation
│   ├── README.md                  # This file
│   ├── config/
│   │   └── video-manifest.schema.json  # JSON schema for video manifests
│   └── engine/
│       └── skills/                # Shared givemotion reference documentation
│
├── channels/                       # All channel directories
│   ├── channels/                  # Channel-level gitignore
│   │
│   ├── teeny-tiny-rabbit-holes/   # Channel 2: Informatics/facts
│   │   ├── channel.json           # Channel metadata and defaults
│   │   ├── scripts/               # Audio generation scripts
│   │   ├── review/                # Video review assets and notes
│   │   ├── out/                   # Analysis reports (gitignored)
│   │   ├── legacy/                # Migrated old project files
│   │   ├── assets/
│   │   │   ├── branding/          # Channel logos and banners
│   │   │   ├── thumbnails/      # Channel thumbnail templates
│   │   │   └── .gm-parts/         # Shared Givemotion assets (e.g., video clips)
│   │   └── projects/              # Atomic video bundles
│   │       ├── 001-brine-pools/
│   │       │   ├── video.json     # Video manifest (state, metadata, upload info)
│   │       │   ├── src/           # Givemotion source (HTML/CSS/JS/SVG)
│   │       │   ├── assets/        # Video-specific assets (narration, music, SFX)
│   │       │   └── brine-pools.mp4 # Final export
│   │       ├── 002-hd189733b/
│   │       └── 003-tardigrades/
│   │
│   └── your-fault-honestly/       # Channel 1: Serialized fiction
│       └── ...                    # Same structure as above
│
└── assets/                         # Global brand assets
    └── branding/
        └── Umbrella_Logo.png
```

## Video Bundle Structure

Each video project (`projects/{id}/`) is an **atomic unit** containing everything needed:

```
project/
├── video.json           # Finite state machine for the video lifecycle
├── src/                 # Givemotion source code (index.html, scenes/, styles.css)
├── assets/              # Video-specific assets (narration, music, SFX, thumbnails)
└── dist/                # Final rendered output (gitignored until publish)
```

### video.json Schema

```json
{
  "id": "trh-001-brine-pools",
  "channel": "teeny-tiny-rabbit-holes",
  "status": "qc_passed",
  "topic": {
    "title_working": "The Lakes Hiding at the Bottom of the Ocean",
    "subject": "Underwater brine pools",
    "narrator": "curious-science-host",
    "verified_sources": ["NOAA Ocean Explorer"]
  },
  "content": {
    "script": "...",
    "target_duration_sec": 30,
    "has_humor": false
  },
  "technical": { ... },
  "upload": {
    "title": "...",
    "description": "...",
    "tags": ["ocean", "science"],
    "privacy": "private",
    "scheduled_time_utc": null,
    "youtube_id": null
  }
}
```

## Status States

Videos progress through these states:
- `concept` → `scripted` → `audio_ready` → `code_built` → `rendered` → `qc_passed` → `scheduled` → `published`

## Using the Givemotion Engine

Refer to `global/engine/skills/givemotion/` for documentation:
- `SKILL.md` - General overview
- `references/` - Specific techniques and API references
- `references/timeline.md` - Keyframe and animation timing
- `references/media-audio.md` - Audio synchronisation