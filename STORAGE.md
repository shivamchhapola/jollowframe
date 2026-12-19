# Jollowframe Storage & GitHub Backup Policy

## GitHub Limits (Why Media Stays Local)
- **Per-file push warning:** 50 MiB
- **Per-file hard block:** 100 MiB (pushes fail above this without Git LFS)
- **Recommended repo size:** under 1 GB (strongly advised under 5 GB)
- **Git LFS caveat:** free quotas are small and cloning/fetching burns bandwidth quickly

Because rendered Shorts (`.mp4`) and narration audio (`.wav`/`.mp3`) easily hit 15–25 MB per video, **GitHub stores only lightweight project data** while heavy media stays local and is cleaned up monthly.

## What Git Tracks vs Ignores

**Backed up to GitHub (private repo):**
- `jollowframe-ui/` dashboard source code & brand icons
- `global/engine/`, scripts, skills, and docs
- Channel configs (`channel.json`), project manifests (`video.json`), scripts, story files, and source HTML/JS/CSS
- Channel branding logos and project thumbnails (`*-thumb.*`)

**Ignored locally (never pushed):**
- Videos: `*.mp4`, `*.mov`, `*.webm`, `*.mkv`, `*.avi`
- Audio: `*.wav`, `*.mp3`, `*.m4a`, `*.ogg`, `*.flac`, `*.aac`
- Regenerable outputs: `channels/**/out/`, `channels/**/src/out/`, `channels/**/review/`
- Dependencies & build caches: `node_modules/`, `.svelte-kit/`, `build/`
- **Secrets (never commit):** `**/auth/`, `*oauth*client*.json`, `*.token.json`, `.env*`

## Monthly Cleanup Routine (30-Day Retention)
1. Open **Storage** in `jollowframe-ui` (`http://localhost:5173/storage`).
2. Keep retention set to **30 days** (default).
3. Review **published** Shorts older than 30 days. Scheduled and draft videos are protected by default.
4. Keep **Videos**, **Audio**, and **Review & temp outputs** checked (leave **Thumbnails** unchecked so the dashboard keeps showing previews).
5. Click **Purge Selected Media** and confirm the MB/GB to be freed.
   - `video.json`, scripts, `src/` source files, `channel.json`, and `auth/` are **never** touched by cleanup.
6. Push code/manifests to GitHub regularly:
   ```bash
   git add -A
   git status
   git commit -m "chore: update channel projects and manifests"
   git push
   ```
