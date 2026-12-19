---
name: psx-three-3d
description: Builds authentic PS1/PS2-era retro 3D scenes in Three.js inside givemotion compositions (1080x1920 vertical Shorts). Uses low-res render targets, vertex snapping, affine texture mapping, per-vertex Gouraud point lights, fog, and Bayer 4x4 dithering + 15-bit color quantization. Use for "Your Fault, Honestly" 3D horror-comedy episodes and any stylized retro 3D Short.
---

# PS1 / PS2 Low-Poly 3D Pipeline in givemotion + Three.js

Based on MIT-licensed shader pipelines in `references/codedgar-shaders.ts`, `references/codedgar-PSX.ts`, `references/codedgar-presets.ts`, `references/codedgar-busstop.ts`, and `references/picpak-ps1.ts`.

## 1. Core Hardware Traits That Sell the Look
1. **Low Internal Resolution (Upscaled Nearest-Neighbor):** Render to a `WebGLRenderTarget` at `270×480` (PS1 chunky) or `360×640` (PS2 crisp) for `9:16` Shorts (`1080×1920` output), using `THREE.NearestFilter` and `image-rendering: pixelated`.
2. **Vertex Snapping (GTE Jitter):** Snap `clip.xy / clip.w` onto a coarse grid (`uResolution * 0.5`) in the vertex shader (`uJitter = 0.65–1.0` for PS1, `0.2–0.35` for subtle PS2).
3. **Affine Texture Warping:** Pass `vAffineUv = vec3(uv * clip.w, clip.w)` from vertex to fragment shader, then divide `vAffineUv.xy / vAffineUv.z` in fragment to replicate missing perspective correction.
4. **Per-Vertex Gouraud Lighting + Point Light Pools:** Compute directional + quadratic point-light falloff per vertex so low-poly walls/floors pool light softly without modern PBR smoothness.
5. **15-bit Color + Ordered Bayer 4×4 Dither:** Quantize RGB to 32 levels/channel (`uColorLevels = 31.0`, `colorBits = 5`) with a 4×4 Bayer threshold in the fullscreen blit pass.
6. **Per-Vertex Distance Fog:** Clamp view-space depth between `uFogNear` and `uFogFar` so backgrounds melt cleanly into dark fog (`0x0c1424`, `0x160a10`, etc.)—hides low-poly boundaries and builds instant horror tension.

## 2. Mandatory givemotion Integration Rules (`references/javascript.md`)
- **Seekable Clock:** Never use `THREE.Clock().getElapsedTime()` or accumulate state across frames. Drive **all** camera positions, character nods, flickering lamps, and shader `uTime` purely from `gm.onFrame((t) => ...)` (or scene-local time)!
- **Frame-Hold Wobble:** Quantize time for vertex wobble (`Math.floor(t * 15) / 15`) so jitter steps at an authentic retro 15 fps even inside a 30/60 fps video render.
- **Buffer Preservation:** Initialize `new THREE.WebGLRenderer({ canvas, preserveDrawingBuffer: true, antialias: false })` so headless Chromium frame captures never read a cleared WebGL buffer.
- **Procedural Pixel Textures:** Generate `64×64` or `128×128` offscreen `<canvas>` textures (brick, linoleum tiles, wood grain, retro CRT static, character faces) with `tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false;`.

## 3. Character & Camera Grammar for Horror-Comedy
- **Articulated Low-Poly Rigs:** Group hierarchical `THREE.Group` pivots (`torso -> neck -> head`, `shoulder -> arm`, `pelvis -> legs`) so characters bob on speech amplitude/words (`gm.word(...)`), snap-turn toward noises, and visibly slump or freeze on punchlines.
- **PS2 Dialogue & Choice HUD:** Layer crisp HTML/CSS overlays *above* the WebGL canvas (PS2 beveled translucent dialogue boxes at `y ≈ 1240–1520`, floating A/B choice cards in the final 6–8 seconds, within `data-safe-zone="shorts"`).
- **Camera Cuts That Land Comedy:**
  - *Shot 1 (Establishing/Dread):* Fixed *Resident Evil* / *Silent Hill* Dutch corner angle or shaky POV flashlight walk.
  - *Shot 2 (Close-up Snap):* Instant cut (no smooth tween!) to an extreme close-up on the monster/character's deadpan blocky face right as they deliver the mundane comedic line.
  - *Shot 3 (Cliffhanger Freeze):* Slight slow zoom + CRT scanline tint + Option A / Option B cards slam in.

## 4. Installing `three` Locally
Ensure `three` is installed in the project or workspace root (`npm install three`) and imported via relative path or local bundle so `givemotion` headless Chromium renders offline with zero CDN failures.
