# Jollowframe Network Master Context & Registry

This document serves as the live state database and canonical source of truth for the **jollowframe** YouTube Shorts network.

## 1. Umbrella Brand
- **Brand Name:** jollowframe
- **Target Network Size:** ~10 independent channels.
- **Current Active Channels:** 
  1. `teeny-tiny-rabbit-holes` (Informatics, strange facts, science, mysteries)
  2. `your-fault-honestly` (Interactive serialized fiction)

## 2. Channel Registry & Configuration

### Channel 1: Teeny Tiny Rabbit Holes (`channels/teeny-tiny-rabbit-holes/`)
- **Concept:** Interesting discoveries, strange facts, science, history, mysteries, and unusual phenomena ("one rabbit hole at a time").
- **Publishing Target:** 3 Shorts per day.
- **Narrators & Styles:** 
  - `curious-science-host`: Friendly, slightly witty, for general science topics.
  - `deep-cosmic-host`: Deep, cinematic, for space/astronomy topics.
  - `quirky-humorous-host`: Dry, funny, for biology/quirky science.
- **Visual Style:** Flexible across topics. **Color palettes and visual language MUST match each video's subject** (never reuse a default dark-blue theme across unrelated topics—e.g. ocean/space can use deep blues, while physics/relativity can use warm Swiss-editorial parchment or obsidian-amber, and history can use terracotta/parchment). Can range from clean 2D vector motion graphics (Kurzgesagt-inspired) to stylized diagrams or 3D renders. No generic photorealistic.
- **Produced / In-Production Projects:**
  - `001-brine-pools`: "The Lakes Hiding at the Bottom of the Ocean" (Deep-sea brine pools) - Status: QC Passed
  - `002-hd189733b`: "This Planet Might Have Glass Rain" (Exoplanet weather nuance) - Status: QC Passed
  - `003-tardigrades`: "This Tiny Animal Just Turns Itself Off to Survive" (Cryptobiosis / humorous survival) - Status: QC Passed
  - `004-greenland-shark`: "This Shark Was Alive Before the United States Existed" (Greenland shark longevity, 56.7s) - Status: Rendered
  - `005-time-dilation-feet`: "Your Feet Are Younger Than Your Head" (Gravitational time dilation, 32.9s) - Status: Rendered
  - `006-dancing-plague-1518`: "The Summer an Entire City Couldn't Stop Dancing" (1518 Strasbourg Dancing Plague, 43.8s) - Status: Rendered

### Channel 2: Your Fault, Honestly (`channels/your-fault-honestly/`)
- **Concept:** Interactive serialized fiction where viewers vote on outcomes via comments.
- **Genres:** Horror, mystery, psychological thriller, sci-fi, suspense.
- **Story & Episode Structure:** 
  - Managed via isolated story arcs (e.g., `stories/story-01-the-signal/`).
  - Strict tracking of recurring characters, voice profiles, visual aesthetics, and soundscapes per story.
- **Channel Skills:** `channels/your-fault-honestly/skills/comments-decide-horror-comedy/` (comment-driven serialized horror-comedy Shorts playbook).
- **Story Arcs:**
  - `story-01-night-shift-rulebook`: "The 3 AM Night-Shift Rulebook" (PS1/PS2 Horror-Comedy) - Status: Ep 01 Rendered (51.0s)
  - `story-02-malakor-roommate`: "The $400 Apartment Came With Malakor" (PS2 Demon Roommate Horror-Comedy) - Status: Backlog
  - `story-03-ranger-hotline`: "The Forest Ranger's Customer Service Hotline" (PS1 Lookout Horror-Comedy) - Status: Backlog

## 3. Global Engineering & Local Toolchain
- **Hardware Profile:** Windows 11, AMD Ryzen 5 6600H, NVIDIA RTX 3050 Laptop GPU (4GB VRAM).
- **Video Engine:** `givemotion` (HTML/CSS/JS/SVG code-to-video rendering engine).
- **Directory Architecture:**
  - `global/`: Shared schemas, templates, and utilities.
  - `channels/{channel-name}/`: Channel config, auth, assets, and `projects/` containing atomic video bundles with `video.json` manifests.
  - `global/engine/skills/`: Canonical skills & toolkits (`givemotion`, `design-taste-frontend`, `psx-three-3d`, `storytelling-and-narrative`, `short-form-video-script`, `scripting-and-storyboarding`, `video-hook-writer`, `youtube-script-writer`, `youtube-shorts`, `reels-script`, `thumbnail-concept`, `story-interactive-fiction`, `story-series-continuity`, `story-scene-craft`, `story-character-management`).
