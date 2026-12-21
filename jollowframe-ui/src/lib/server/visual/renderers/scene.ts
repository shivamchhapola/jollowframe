import path from "node:path";
import fs from "fs-extra";
import { BASE_DIR } from "../../paths.ts";
import type { DirectorMetric, DirectorPlace, VisualShot } from "../types";
import { runCommand } from "./ffmpeg.ts";

/**
 * Designed GiveMotion scene renderer for the visual pipeline.
 *
 * Every shot becomes a purpose-built 1080x1920 HTML composition rendered on a
 * virtual clock by givemotion (frame-exact). Two families:
 *  - "photo": editorial split layout - cream headline band on top, full-bleed
 *    verified photograph below with slow Ken Burns motion and credit chips.
 *  - "graphic": cream editorial canvas with a painted SVG stage built from the
 *    Visual Director's plan (stat counters, route map, crater cross-section,
 *    split comparison, timeline or title card). These are the illustrative
 *    fallbacks that replace bad/mismatched photos with real motion graphics.
 */

const GIVEMOTION_CLI_REL = path.join("node_modules", "givemotion", "src", "cli.js");

function findGivemotionCli(): string | null {
  const candidates = [
    path.join(process.cwd(), GIVEMOTION_CLI_REL),
    path.join(BASE_DIR, "jollowframe-ui", GIVEMOTION_CLI_REL),
    path.join(process.cwd(), "jollowframe-ui", GIVEMOTION_CLI_REL),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function hexToRgba(hex: string | undefined, alpha: number, fallback = "#1b1a17"): string {
  const cleaned = String(hex || fallback).trim().replace(/^#/, "");
  let r = 27;
  let g = 26;
  let b = 23;
  if (/^[0-9a-f]{6}$/i.test(cleaned)) {
    r = parseInt(cleaned.slice(0, 2), 16);
    g = parseInt(cleaned.slice(2, 4), 16);
    b = parseInt(cleaned.slice(4, 6), 16);
  } else if (/^[0-9a-f]{3}$/i.test(cleaned)) {
    r = parseInt(cleaned[0] + cleaned[0], 16);
    g = parseInt(cleaned[1] + cleaned[1], 16);
    b = parseInt(cleaned[2] + cleaned[2], 16);
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function highlightHeadline(headline: string, focalWord?: string): string {
  const text = String(headline || "").trim();
  const focal = String(focalWord || "").trim();
  if (!text) return "";
  if (!focal) return esc(text);
  const idx = text.toLowerCase().indexOf(focal.toLowerCase());
  if (idx < 0) return esc(text);
  const before = text.slice(0, idx);
  const hit = text.slice(idx, idx + focal.length);
  const after = text.slice(idx + focal.length);
  return `${esc(before)}<em class="focal">${esc(hit)}</em>${esc(after)}`;
}

function headlineFontSize(headline: string): number {
  const words = String(headline || "").trim().split(/\s+/).filter(Boolean).length;
  if (words <= 3) return 112;
  if (words <= 5) return 94;
  if (words <= 7) return 82;
  return 72;
}

interface SceneTheme {
  bg: string;
  surface: string;
  ink: string;
  accent: string;
  secondary: string;
  display: string;
  body: string;
  mono: string;
}

function themeFor(shot: VisualShot): SceneTheme {
  const c = shot.composition;
  return {
    bg: c.backgroundHex || "#f3eee4",
    surface: c.surfaceHex || "#fffaf0",
    ink: c.inkHex || "#1b1a17",
    accent: c.accentHex || "#c2410c",
    secondary: c.secondaryHex || "#1e40af",
    display: "'Playfair Display', Georgia, serif",
    body: "Inter, system-ui, sans-serif",
    mono: "'JetBrains Mono', monospace",
  };
}

function baseCss(t: SceneTheme, duration: number): string {
  return `
  :root {
    --bg: ${t.bg}; --surface: ${t.surface}; --ink: ${t.ink};
    --accent: ${t.accent}; --secondary: ${t.secondary};
    --display: ${t.display}; --body: ${t.body}; --mono: ${t.mono};
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1080px; height: 1920px; overflow: hidden; background: var(--bg); color: var(--ink); font-family: var(--body); }
  #root { position: absolute; inset: 0; overflow: hidden; }
  .paper {
    position: absolute; inset: 0;
    background:
      radial-gradient(620px 620px at 88% 6%, ${hexToRgba(t.accent, 0.14)}, transparent 70%),
      radial-gradient(680px 680px at 4% 98%, ${hexToRgba(t.secondary, 0.12)}, transparent 70%),
      linear-gradient(180deg, var(--bg) 0%, ${hexToRgba(t.ink, 0.03, t.bg)} 100%);
  }
  .dots {
    position: absolute; inset: 0; opacity: .5;
    background-image: radial-gradient(${hexToRgba(t.ink, 0.16)} 1.5px, transparent 1.5px);
    background-size: 36px 36px;
  }
  .vignette { position: absolute; inset: 0; box-shadow: inset 0 0 180px ${hexToRgba(t.ink, 0.08)}; pointer-events: none; }
  .head { position: absolute; left: 64px; right: 64px; top: 152px; z-index: 6; }
  .eyebrow {
    display: flex; align-items: center; gap: 16px;
    font-family: var(--mono); font-size: 27px; font-weight: 700;
    letter-spacing: .14em; text-transform: uppercase; color: var(--accent);
  }
  .eyebrow i { display: block; width: 46px; height: 5px; border-radius: 3px; background: var(--accent); }
  h1 {
    margin-top: 22px; font-family: var(--display); font-weight: 900;
    line-height: 1.02; letter-spacing: -.028em; color: var(--ink);
  }
  h1 em.focal { font-style: italic; color: var(--accent); }
  .chips { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 24px; }
  .chip {
    font-family: var(--mono); font-size: 24px; font-weight: 700; letter-spacing: .06em;
    text-transform: uppercase; padding: 11px 18px; border-radius: 999px;
    background: var(--surface); border: 1.5px solid ${hexToRgba(t.ink, 0.2)}; color: var(--ink);
    white-space: nowrap;
  }
  .foot {
    position: absolute; left: 64px; right: 64px; top: 1344px; height: 40px; z-index: 8;
    display: flex; align-items: center; justify-content: space-between;
    font-family: var(--mono); font-size: 22px; font-weight: 600; letter-spacing: .12em;
    text-transform: uppercase; color: ${hexToRgba(t.ink, 0.55)};
  }
  .foot .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; background: var(--accent); margin-right: 10px; vertical-align: middle; }
  .stage { position: absolute; left: 64px; right: 64px; top: 610px; height: 700px; z-index: 3; transform-origin: 50% 50%; }
  .bgrings { position: absolute; left: -30px; top: -10px; width: 1020px; height: 720px; z-index: 0; overflow: visible; }
  .spin { transform-origin: 450px 350px; animation: spin ${duration + 12}s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .credit-pill {
    position: absolute; right: 26px; top: 622px; z-index: 7;
    font-family: var(--mono); font-size: 21px; font-weight: 600; letter-spacing: .04em;
    padding: 9px 15px; border-radius: 999px; background: ${hexToRgba(t.ink, 0.72)}; color: #fff;
    max-width: 720px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }`;
}

function headerHtml(
  shot: VisualShot,
  t: SceneTheme,
  opts: { includeChips?: boolean; chips?: string[] } = {},
): string {
  const d = shot.director;
  const eyebrow = d?.eyebrow || shot.textOverlay.eyebrow || `SCENE ${shot.sceneId}`;
  const headline = d?.headline || shot.textOverlay.headline || shot.visualDescription;
  const focal = d?.focalWord || "";
  const chips = (opts.chips ?? d?.chips ?? []).filter(Boolean).slice(0, 3);
  const size = headlineFontSize(headline);
  return `<header class="head">
    <div class="eyebrow"><i></i>${esc(eyebrow)}</div>
    <h1 style="font-size:${size}px">${highlightHeadline(headline, focal)}</h1>
    ${
      opts.includeChips !== false && chips.length
        ? `<div class="chips">${chips.map((c) => `<span class="chip">${esc(c)}</span>`).join("")}</div>`
        : ""
    }
  </header>`;
}

function footerHtml(left: string, right: string): string {
  return `<footer class="foot"><span><span class="dot"></span>${esc(left)}</span><span>${esc(right)}</span></footer>`;
}

function bgRings(t: SceneTheme, extra = ""): string {
  return `<svg class="bgrings" viewBox="0 0 900 700" aria-hidden="true">
    <g class="spin">
      <circle cx="450" cy="350" r="296" fill="none" stroke="${hexToRgba(t.accent, 0.16)}" stroke-width="3" stroke-dasharray="6 14"/>
      <circle cx="450" cy="350" r="214" fill="none" stroke="${hexToRgba(t.ink, 0.12)}" stroke-width="3"/>
      <circle cx="450" cy="350" r="132" fill="none" stroke="${hexToRgba(t.secondary, 0.18)}" stroke-width="3" stroke-dasharray="14 10"/>
      ${extra}
    </g>
  </svg>`;
}

// ---------------------------------------------------------------------------
// Variant 1: verified photo - editorial split layout
// ---------------------------------------------------------------------------
function buildPhotoHtml(
  shot: VisualShot,
  imageRelPath: string,
  t: SceneTheme,
  duration: number,
  opts: { isIllustration?: boolean } = {},
): string {
  const d = shot.director;
  const credit = opts.isIllustration
    ? "Illustrative visual"
    : shot.selectedAssets[0]?.creator
      ? `Photo: ${String(shot.selectedAssets[0].creator).slice(0, 46)}`
      : shot.selectedAssets[0]?.provider || "Wikimedia Commons";
  const rightFoot = opts.isIllustration ? "ILLUSTRATION" : "VERIFIED PHOTOGRAPH";
  const panX = shot.cameraMovement.type === "pan_left" ? 26 : -18;
  const panY = -22;

  return `<!doctype html>
<html data-width="1080" data-height="1920" data-fps="30" data-duration="${duration}">
<head><meta charset="utf-8" />
<style>
${baseCss(t, duration)}
.topband { position: absolute; left: 0; right: 0; top: 0; height: 596px; background: var(--bg); z-index: 5; overflow: hidden; }
.topband:after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 6px; background: var(--accent); }
.photo { position: absolute; left: 0; right: 0; top: 596px; bottom: 0; overflow: hidden; background: #101012; }
.photo img { position: absolute; left: -3%; top: -3%; width: 106%; height: 106%; object-fit: cover; will-change: transform; }
.photo .shade { position: absolute; inset: 0; background: linear-gradient(180deg, ${hexToRgba(t.ink, 0.0)} 0%, ${hexToRgba(t.ink, 0.0)} 58%, ${hexToRgba("#0a0a0c", 0.78)} 100%); }
.foot { color: rgba(255,255,255,.9); text-shadow: 0 2px 12px rgba(0,0,0,.55); }
.foot .dot { background: var(--accent); }
</style></head>
<body>
<main id="root">
  <div class="topband"><div class="paper"></div><div class="dots"></div></div>
  ${headerHtml(shot, t)}
  <div class="photo"><img src="${esc(imageRelPath)}" alt="" /><div class="shade"></div></div>
  <div class="credit-pill">${esc(credit)}</div>
  ${footerHtml("Teeny Tiny Rabbit Holes", rightFoot)}
</main>
<script>
  const D = ${duration};
  gm.timeline('#root')
    .from('.paper', { opacity: 0, duration: .5, ease: 'sine.out' }, 0)
    .from('.eyebrow', { opacity: 0, y: 16, duration: .5, ease: 'expo.out' }, .06)
    .from('h1', { opacity: 0, y: 44, filter: 'blur(8px)', duration: .75, ease: 'expo.out' }, .14)
    .from('.chip', { opacity: 0, y: 18, scale: .92, duration: .5, ease: 'back.out(1.5)', stagger: .08 }, .42)
    .from('.photo', { opacity: 0, scale: 1.03, duration: .6, ease: 'sine.out' }, 0)
    .fromTo('.photo img', { scale: 1.07, x: 0, y: 0 }, { scale: 1.16, x: ${panX}, y: ${panY}, duration: D, ease: 'sine.inOut' }, 0)
    .from('.credit-pill', { opacity: 0, y: -12, duration: .5, ease: 'expo.out' }, .55)
    .from('.foot', { opacity: 0, duration: .6, ease: 'sine.out' }, .7);
</script>
</body></html>`;
}

// ---------------------------------------------------------------------------
// Variant 2: stat cards / impact speed
// ---------------------------------------------------------------------------
function parseMetricValue(raw: string): { num: number | null; prefix: string; suffix: string } {
  const s = String(raw || "").trim();
  const m = s.match(/^([^0-9]*)([0-9][0-9,\.]*)(.*)$/);
  if (!m) return { num: null, prefix: "", suffix: s };
  const num = Number(m[2].replace(/,/g, ""));
  return {
    num: Number.isFinite(num) ? num : null,
    prefix: m[1],
    suffix: m[3],
  };
}

function buildStatsHtml(shot: VisualShot, t: SceneTheme, duration: number): string {
  const d = shot.director;
  let metrics: DirectorMetric[] = (d?.metrics || []).slice(0, 3);
  if (metrics.length === 0) {
    metrics = (d?.chips || []).slice(0, 3).map((c) => ({ value: c, label: "" }));
  }
  const rows = metrics.slice(0, 3);
  const rowTop = [20, 226, 432];
  const rowHtml = rows
    .map((m, i) => {
      const parsed = parseMetricValue(m.value);
      const rawMatch = String(m.value || "").trim().match(/^([^0-9]*)([0-9][0-9,\\.]*)(.*)$/);
      const numText = rawMatch ? rawMatch[2] : String(m.value);
      const prefix = rawMatch ? rawMatch[1] : "";
      const suffix = rawMatch ? rawMatch[3] : "";
      const canCount = parsed.num != null && parsed.num >= 10;
      const display = canCount
        ? `${esc(prefix)}<span class="count">${esc(numText)}</span>${esc(suffix)}`
        : esc(m.value);
      return `<div class="stat-row" id="stat-${i}" style="top:${rowTop[i]}px">
        <div class="stat-bar"></div>
        <div class="stat-value">${display}</div>
        <div class="stat-label">${esc(m.label || "")}</div>
      </div>`;
    })
    .join("\n");

  const isSpeed = d?.motif === "impact-speed";
  const tweenRows = rows
    .map(
      (_, i) =>
        `.from('#stat-${i}', { opacity: 0, x: -60, filter: 'blur(8px)', duration: .7, ease: 'expo.out' }, ${0.45 + i * 0.85})
    .from('#stat-${i} .stat-bar', { scaleY: 0, duration: .6, ease: 'back.out(1.6)' }, ${0.45 + i * 0.85})
    .from('#stat-${i} .stat-label', { opacity: 0, x: -20, duration: .5, ease: 'expo.out' }, ${0.68 + i * 0.85})`,
    )
    .join("\n    ");

  const countScripts = rows
    .map((m, i) => {
      const p = parseMetricValue(m.value);
      if (p.num == null || p.num < 10) return "";
      // Counts up from 0 to the number already on screen, keeping its commas/decimals.
      return `gm.from('#stat-${i} .count', { textContent: 0, duration: 1.1, ease: 'power2.out' }, ${0.62 + i * 0.85});`;
    })
    .filter(Boolean)
    .join("\n  ");

  const speedSvg = isSpeed
    ? `<div class="streak" aria-hidden="true"><svg viewBox="0 0 420 120" width="420" height="120">
        <defs><linearGradient id="sg" x1="0" x2="1"><stop offset="0" stop-color="${hexToRgba(t.accent, 0)}"/><stop offset="1" stop-color="${t.accent}"/></linearGradient></defs>
        <line x1="10" y1="96" x2="330" y2="22" stroke="url(#sg)" stroke-width="7" stroke-linecap="round"/>
        <circle cx="336" cy="21" r="13" fill="${t.accent}"/>
        <circle cx="336" cy="21" r="24" fill="none" stroke="${t.accent}" stroke-width="3" opacity=".5"/>
      </svg></div>`
    : "";

  return `<!doctype html>
<html data-width="1080" data-height="1920" data-fps="30" data-duration="${duration}">
<head><meta charset="utf-8" />
<style>
${baseCss(t, duration)}
.stage { top: 600px; height: 716px; }
.stat-row { position: absolute; left: 6px; right: 6px; height: 176px; background: ${hexToRgba(t.surface, 0.94)}; border-radius: 22px; border: 1.5px solid ${hexToRgba(t.ink, 0.1)}; box-shadow: 0 22px 44px ${hexToRgba(t.ink, 0.08)}; padding: 20px 34px 20px 44px; display: flex; flex-direction: column; justify-content: center; overflow: hidden; }
.stat-bar { position: absolute; left: 0; top: 0; bottom: 0; width: 10px; background: var(--accent); transform-origin: 50% 100%; }
#stat-1 .stat-bar { background: var(--secondary); }
#stat-2 .stat-bar { background: var(--ink); }
.stat-value { font-family: var(--mono); font-weight: 700; font-size: 92px; line-height: 1; letter-spacing: -.04em; color: var(--ink); white-space: nowrap; }
#stat-0 .stat-value, #stat-0 .stat-value .count { color: var(--accent); }
.stat-label { margin-top: 10px; font-family: var(--body); font-weight: 700; font-size: 26px; letter-spacing: .12em; text-transform: uppercase; color: ${hexToRgba(t.ink, 0.62)}; }
.streak { position: absolute; right: -10px; top: -132px; z-index: 4; animation: streakIn 1.3s cubic-bezier(.2,.7,.2,1) .15s both; }
@keyframes streakIn { from { transform: translate(120px, -60px) scale(.6); opacity: 0; } to { transform: translate(-8px, 6px) scale(1); opacity: 1; } }
</style></head>
<body>
<main id="root">
  <div class="paper"></div><div class="dots"></div>
  ${headerHtml(shot, t)}
  <section class="stage">
    ${bgRings(t)}
    ${speedSvg}
    ${rowHtml}
  </section>
  ${footerHtml("Teeny Tiny Rabbit Holes", "DATA DIAGRAM")}
  <div class="vignette"></div>
</main>
<script>
  const D = ${duration};
  gm.timeline('#root')
    .to('.stage', { scale: 1.03, duration: D, ease: 'sine.inOut' }, 0)
    .from('.eyebrow', { opacity: 0, y: 16, duration: .5, ease: 'expo.out' }, 0)
    .from('h1', { opacity: 0, y: 44, filter: 'blur(8px)', duration: .7, ease: 'expo.out' }, .08)
    .from('.chip', { opacity: 0, y: 16, stagger: .07, duration: .45, ease: 'back.out(1.4)' }, .34)
    .from('.bgrings', { opacity: 0, scale: .82, duration: 1.1, ease: 'expo.out' }, .15)
    .from('.foot', { opacity: 0, duration: .5 }, .8)
    ${tweenRows};
  ${countScripts}
</script>
</body></html>`;
}

// ---------------------------------------------------------------------------
// Variant 3: route map (two places connected across the Atlantic)
// ---------------------------------------------------------------------------
function formatCoord(lat: number | null, lon: number | null): string {
  if (lat == null || lon == null) return "";
  const ns = lat >= 0 ? "N" : "S";
  const ew = lon >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(2)}°${ns} ${Math.abs(lon).toFixed(2)}°${ew}`;
}

function buildSinglePlaceMapHtml(
  shot: VisualShot,
  t: SceneTheme,
  duration: number,
): string {
  const d = shot.director!;
  const place = d.places?.[0];
  const placeName = place?.name || d.annotations?.[0] || "Location";
  const coord = place ? formatCoord(place.lat, place.lon) : "";
  const labels = (d.annotations || [])
    .filter((a) => a && a.toLowerCase() !== String(placeName).toLowerCase())
    .slice(0, 2);
  const tickAngles = Array.from({ length: 24 }, (_, i) => i * 15);
  const ticks = tickAngles
    .map((deg) => {
      const rad = (deg * Math.PI) / 180;
      const r1 = 250;
      const r2 = 236;
      return `<line x1="${476 + Math.cos(rad) * r1}" y1="${300 + Math.sin(rad) * r1}" x2="${476 + Math.cos(rad) * r2}" y2="${300 + Math.sin(rad) * r2}" stroke="${hexToRgba(t.ink, 0.22)}" stroke-width="3" stroke-linecap="round"/>`;
    })
    .join("");

  return `<!doctype html>
<html data-width="1080" data-height="1920" data-fps="30" data-duration="${duration}">
<head><meta charset="utf-8" />
<style>
${baseCss(t, duration)}
.stage { top: 604px; height: 716px; }
.map-svg { position: absolute; left: 0; top: 0; width: 952px; height: 700px; z-index: 2; overflow: visible; }
.rings { transform-origin: 476px 300px; animation: ringIn 1.3s cubic-bezier(.16,1,.3,1) .2s both; }
@keyframes ringIn { from { transform: scale(.55); opacity: 0; } to { transform: scale(1); opacity: 1; } }
.pin { transform-origin: 476px 300px; animation: pinDrop .8s cubic-bezier(.2,1.5,.4,1) .55s both; }
@keyframes pinDrop { from { transform: translateY(-90px) scale(.5); opacity: 0; } to { transform: translateY(0) scale(1); opacity: 1; } }
.ping { transform-origin: 476px 300px; animation: ping 1.8s ease-out 1.1s 2 both; opacity: 0; }
@keyframes ping { 0% { transform: scale(.4); opacity: .7; } 100% { transform: scale(1.75); opacity: 0; } }
.map-label { position: absolute; z-index: 5; font-family: var(--mono); font-size: 24px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: var(--ink); background: ${hexToRgba(t.surface, 0.96)}; border: 1.5px solid ${hexToRgba(t.ink, 0.2)}; padding: 9px 15px; border-radius: 10px; box-shadow: 0 8px 20px ${hexToRgba(t.ink, 0.12)}; white-space: nowrap; }
.map-label.a { left: 14px; top: 62px; }
.map-label.b { right: 14px; top: 420px; }
.leader { position: absolute; z-index: 4; width: 4px; background: ${hexToRgba(t.ink, 0.3)}; transform-origin: 50% 0; }
.leader.a { left: 178px; top: 112px; height: 120px; transform: rotate(-50deg); }
.leader.b { right: 176px; top: 404px; height: 130px; transform: rotate(38deg); }
.place-pill { position: absolute; left: 50%; top: 626px; transform: translateX(-50%); z-index: 6; display: flex; align-items: center; gap: 18px; padding: 16px 30px; border-radius: 999px; background: var(--ink); color: var(--bg); box-shadow: 0 18px 40px ${hexToRgba(t.ink, 0.28)}; white-space: nowrap; }
.place-pill .pname { font-family: var(--display); font-weight: 900; font-size: 42px; line-height: 1; letter-spacing: -.02em; }
.place-pill .pcoord { font-family: var(--mono); font-size: 22px; font-weight: 700; letter-spacing: .08em; opacity: .8; }
</style></head>
<body>
<main id="root">
  <div class="paper"></div><div class="dots"></div>
  ${headerHtml(shot, t)}
  <section class="stage">
    <svg class="map-svg" viewBox="0 0 952 700" aria-hidden="true">
      <g class="rings">
        ${ticks}
        <circle cx="476" cy="300" r="224" fill="${hexToRgba(t.secondary, 0.08)}" stroke="${hexToRgba(t.secondary, 0.45)}" stroke-width="5" stroke-dasharray="16 10"/>
        <circle cx="476" cy="300" r="168" fill="none" stroke="${hexToRgba(t.accent, 0.55)}" stroke-width="5"/>
        <circle cx="476" cy="300" r="112" fill="${hexToRgba(t.accent, 0.1)}" stroke="${hexToRgba(t.accent, 0.8)}" stroke-width="5"/>
        <circle cx="476" cy="300" r="56" fill="${hexToRgba(t.surface, 0.9)}" stroke="${t.ink}" stroke-width="5"/>
      </g>
      <circle class="ping" cx="476" cy="300" r="172" fill="none" stroke="${t.accent}" stroke-width="5"/>
      <g class="pin">
        <path d="M 476 344 C 442 300, 432 276, 432 246 A 44 44 0 1 1 520 246 C 520 276, 510 300, 476 344 Z" fill="${t.accent}" stroke="${t.ink}" stroke-width="6" stroke-linejoin="round"/>
        <circle cx="476" cy="246" r="16" fill="${t.surface}" stroke="${t.ink}" stroke-width="5"/>
      </g>
    </svg>
    ${labels[0] ? `<div class="leader a"></div><div class="map-label a">${esc(labels[0])}</div>` : ""}
    ${labels[1] ? `<div class="leader b"></div><div class="map-label b">${esc(labels[1])}</div>` : ""}
    <div class="place-pill"><span class="pname">${esc(placeName)}</span>${coord ? `<span class="pcoord">${esc(coord)}</span>` : ""}</div>
  </section>
  ${footerHtml("Teeny Tiny Rabbit Holes", "LOCATOR MAP")}
  <div class="vignette"></div>
</main>
<script>
  const D = ${duration};
  gm.timeline('#root')
    .to('.stage', { scale: 1.03, duration: D, ease: 'sine.inOut' }, 0)
    .from('.eyebrow', { opacity: 0, y: 16, duration: .5, ease: 'expo.out' }, 0)
    .from('h1', { opacity: 0, y: 44, filter: 'blur(8px)', duration: .7, ease: 'expo.out' }, .08)
    .from('.chip', { opacity: 0, y: 16, stagger: .07, duration: .45, ease: 'back.out(1.4)' }, .32)
    .from('.map-svg', { opacity: 0, y: 26, duration: .7, ease: 'expo.out' }, .25)
    .from('.map-label', { opacity: 0, y: 12, scale: .92, stagger: .1, duration: .5, ease: 'back.out(1.5)' }, 1.0)
    .from('.leader', { opacity: 0, scaleY: 0, stagger: .1, duration: .4, ease: 'expo.out' }, .95)
    .from('.place-pill', { opacity: 0, y: 26, scale: .92, duration: .6, ease: 'back.out(1.6)' }, 1.15)
    .from('.foot', { opacity: 0, duration: .5 }, 1.0);
</script>
</body></html>`;
}

function buildRouteHtml(shot: VisualShot, t: SceneTheme, duration: number): string {
  const d = shot.director!;
  const places: DirectorPlace[] = (d.places || []).slice(0, 2);
  if (places.length < 2) return buildSinglePlaceMapHtml(shot, t, duration);
  const names = places.length === 2 ? places.map((p) => p.name) : (d.annotations || []).slice(0, 2);
  const leftName = names[0] || "Nördlingen";
  const rightName = names[1] || "Middlesboro";
  const leftCoord = places[0] ? formatCoord(places[0].lat, places[0].lon) : "";
  const rightCoord = places[1] ? formatCoord(places[1].lat, places[1].lon) : "";
  const leftSub = places[0] ? "GERMANY" : "START";
  const rightSub = places[1] ? "KENTUCKY, USA" : "DESTINATION";
  const midLabel = (d.annotations || []).find((a) => /atlantic|ocean|route/i.test(a)) || "ACROSS THE ATLANTIC";

  const routePath = "M 300 236 C 430 96, 580 610, 720 476";

  const craterIcon = (color: string) => `<svg viewBox="0 0 120 120" width="46" height="46" aria-hidden="true">
    <circle cx="60" cy="60" r="50" fill="none" stroke="${hexToRgba(color, 0.3)}" stroke-width="6" stroke-dasharray="7 9"/>
    <circle cx="60" cy="60" r="30" fill="none" stroke="${color}" stroke-width="9"/>
    <circle cx="60" cy="60" r="12" fill="${color}"/>
  </svg>`;

  return `<!doctype html>
<html data-width="1080" data-height="1920" data-fps="30" data-duration="${duration}">
<head><meta charset="utf-8" />
<style>
${baseCss(t, duration)}
.stage { top: 604px; height: 716px; }
.route-svg { position: absolute; left: 0; top: 40px; width: 952px; height: 640px; z-index: 1; overflow: visible; }
.place-card { position: absolute; width: 336px; padding: 26px 26px 24px; background: ${hexToRgba(t.surface, 0.97)}; border: 1.5px solid ${hexToRgba(t.ink, 0.12)}; border-radius: 24px; box-shadow: 0 24px 48px ${hexToRgba(t.ink, 0.12)}; z-index: 3; }
.place-card.left { left: 0; top: 146px; }
.place-card.right { right: 0; top: 388px; }
.place-card .kicker { display: flex; align-items: center; gap: 10px; font-family: var(--mono); font-size: 22px; font-weight: 700; letter-spacing: .12em; color: var(--accent); white-space: nowrap; }
.place-card.right .kicker { color: var(--secondary); }
.place-card .name { margin-top: 6px; font-family: var(--display); font-weight: 900; font-size: 50px; line-height: 1; letter-spacing: -.02em; color: var(--ink); white-space: nowrap; }
.place-card .sub { margin-top: 10px; font-family: var(--mono); font-size: 22px; font-weight: 600; color: ${hexToRgba(t.ink, 0.6)}; letter-spacing: .06em; }
.midlabel { position: absolute; left: 50%; top: 352px; transform: translateX(-50%); z-index: 4; font-family: var(--mono); font-size: 22px; font-weight: 700; letter-spacing: .16em; color: var(--ink); background: var(--bg); padding: 8px 18px; border-radius: 999px; border: 1.5px solid ${hexToRgba(t.ink, 0.18)}; white-space: nowrap; }
.route-dot { offset-path: path('${routePath}'); offset-rotate: 0deg; animation: fly 1.7s cubic-bezier(.45,.05,.35,1) .95s both; }
@keyframes fly { from { offset-distance: 0%; opacity: 0; } 8% { opacity: 1; } 92% { opacity: 1; } to { offset-distance: 100%; opacity: 0; } }
.pulse { position: absolute; right: 46px; top: 408px; width: 84px; height: 84px; border-radius: 50%; border: 4px solid var(--secondary); z-index: 2; opacity: 0; animation: pulse 1.2s ease-out 2.55s 2 both; }
@keyframes pulse { 0% { transform: scale(.4); opacity: .8; } 100% { transform: scale(1.9); opacity: 0; } }
</style></head>
<body>
<main id="root">
  <div class="paper"></div><div class="dots"></div>
  ${headerHtml(shot, t)}
  <section class="stage">
    <svg class="route-svg" viewBox="0 0 952 640" aria-hidden="true">
      <path d="${routePath}" fill="none" stroke="${hexToRgba(t.ink, 0.14)}" stroke-width="10" stroke-linecap="round"/>
      <path class="route-line" d="${routePath}" fill="none" stroke="${t.accent}" stroke-width="6" stroke-linecap="round" stroke-dasharray="14 12"/>
      <g class="route-dot" transform="translate(-9,-9)">
        <circle cx="0" cy="0" r="13" fill="${t.accent}"/>
        <circle cx="0" cy="0" r="24" fill="${hexToRgba(t.accent, 0.25)}"/>
      </g>
    </svg>
    <div class="midlabel">${esc(midLabel)}</div>
    <div class="pulse" aria-hidden="true"></div>
    <div class="place-card left">
      <div class="kicker">${craterIcon(t.accent)}${esc(leftSub)}</div>
      <div class="name">${esc(leftName)}</div>
      <div class="sub">${esc(leftCoord)}</div>
    </div>
    <div class="place-card right">
      <div class="kicker">${craterIcon(t.secondary)}${esc(rightSub)}</div>
      <div class="name">${esc(rightName)}</div>
      <div class="sub">${esc(rightCoord)}</div>
    </div>
  </section>
  ${footerHtml("Teeny Tiny Rabbit Holes", "ROUTE MAP")}
  <div class="vignette"></div>
</main>
<script>
  const D = ${duration};
  gm.timeline('#root')
    .to('.stage', { scale: 1.03, duration: D, ease: 'sine.inOut' }, 0)
    .from('.eyebrow', { opacity: 0, y: 16, duration: .5, ease: 'expo.out' }, 0)
    .from('h1', { opacity: 0, y: 44, filter: 'blur(8px)', duration: .7, ease: 'expo.out' }, .08)
    .from('.chip', { opacity: 0, y: 16, stagger: .07, duration: .45, ease: 'back.out(1.4)' }, .32)
    .from('.place-card.left', { opacity: 0, x: -90, rotate: -3, duration: .8, ease: 'expo.out' }, .25)
    .from('.place-card.right', { opacity: 0, x: 90, rotate: 3, duration: .8, ease: 'expo.out' }, .45)
    .from('.midlabel', { opacity: 0, y: 18, scale: .9, duration: .5, ease: 'back.out(1.4)' }, .7)
    .from('.route-svg', { opacity: 0, duration: .4 }, .35)
    .from('.route-line', { draw: 0, duration: 1.6, ease: 'power2.inOut' }, .75)
    .from('.foot', { opacity: 0, duration: .5 }, .9);
</script>
</body></html>`;
}

// ---------------------------------------------------------------------------
// Variant 4: erosion layers / crater cross-section
// ---------------------------------------------------------------------------
function buildErosionHtml(shot: VisualShot, t: SceneTheme, duration: number): string {
  const d = shot.director!;
  const rawLabels = (d.annotations || []).filter((a) => a && a.trim());
  // Labels are anchored: top-left -> rim, bottom-centre -> buried layer,
  // top-right -> vegetation. Match the director's labels to those anchors.
  const takeMatch = (re: RegExp): string | undefined => {
    const idx = rawLabels.findIndex((a) => re.test(a));
    if (idx < 0) return undefined;
    return rawLabels.splice(idx, 1)[0];
  };
  const labelTopRight =
    takeMatch(/plant|veget|tree|cover|green/i) || "Plants & soil";
  const labelBottom = takeMatch(/soil|layer|sediment|buried|erosion|sand|rock/i) || "Buried layer";
  const labelTopLeft = rawLabels[0] || "Eroded rim";
  const labels = [labelTopLeft, labelBottom, labelTopRight];
  const isCross = d.motif === "crater-cross-section";
  const trees = [170, 250, 330, 640, 720, 800]
    .map(
      (x, i) =>
        `<g class="tree" style="transform-origin:${x}px 300px"><rect x="${x - 4}" y="268" width="8" height="36" rx="3" fill="${t.ink}" opacity=".8"/><path d="M ${x} 196 L ${x + 30} 272 L ${x - 30} 272 Z" fill="${i % 2 ? t.secondary : t.accent}"/></g>`,
    )
    .join("");

  return `<!doctype html>
<html data-width="1080" data-height="1920" data-fps="30" data-duration="${duration}">
<head><meta charset="utf-8" />
<style>
${baseCss(t, duration)}
.stage { top: 604px; height: 716px; }
.cross-svg { position: absolute; left: 0; top: 14px; width: 952px; height: 700px; z-index: 2; overflow: visible; }
.tree { animation: grow .7s cubic-bezier(.2,1.4,.4,1) both; }
.tree:nth-of-type(2) { animation-delay: .25s; }
.tree:nth-of-type(3) { animation-delay: .45s; }
.tree:nth-of-type(4) { animation-delay: .65s; }
.tree:nth-of-type(5) { animation-delay: .85s; }
.tree:nth-of-type(6) { animation-delay: 1.05s; }
@keyframes grow { from { transform: scaleY(0); opacity: 0; } to { transform: scaleY(1); opacity: 1; } }
.lbl { position: absolute; z-index: 5; font-family: var(--mono); font-size: 24px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--ink); background: ${hexToRgba(t.surface, 0.96)}; border: 1.5px solid ${hexToRgba(t.ink, 0.2)}; padding: 9px 14px; border-radius: 10px; box-shadow: 0 8px 20px ${hexToRgba(t.ink, 0.12)}; white-space: nowrap; }
.lbl.l0 { left: 4px; top: 40px; }
.lbl.l1 { left: 350px; top: 576px; }
.lbl.l2 { right: 4px; top: 126px; }
.leader { position: absolute; z-index: 4; width: 4px; background: ${hexToRgba(t.ink, 0.35)}; transform-origin: 50% 0; }
.leader.a { left: 132px; top: 96px; height: 208px; transform: rotate(-14deg); }
.leader.b { left: 472px; top: 470px; height: 100px; transform: rotate(-6deg); }
.leader.c { right: 148px; top: 168px; height: 120px; transform: rotate(-16deg); }
.badge { position: absolute; left: 50%; top: -2px; transform: translateX(-50%); z-index: 5; font-family: var(--mono); font-size: 23px; font-weight: 700; letter-spacing: .14em; color: var(--accent); background: ${hexToRgba(t.accent, 0.1)}; border: 1.5px solid ${hexToRgba(t.accent, 0.35)}; padding: 8px 16px; border-radius: 999px; white-space: nowrap; }
</style></head>
<body>
<main id="root">
  <div class="paper"></div><div class="dots"></div>
  ${headerHtml(shot, t)}
  <section class="stage">
    <div class="badge">${isCross ? "CRATER CROSS-SECTION" : "WHAT THE SURFACE HIDES"}</div>
    <svg class="cross-svg" viewBox="0 0 952 700" aria-hidden="true">
      <defs>
        <clipPath id="ground"><rect x="0" y="286" width="952" height="414" rx="18"/></clipPath>
        <linearGradient id="soil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hexToRgba(t.accent, 0.22)}"/><stop offset="1" stop-color="${hexToRgba(t.accent, 0.04)}"/></linearGradient>
      </defs>
      <path class="old-rim" d="M 78 286 C 190 286, 232 606, 470 606 C 708 606, 754 286, 870 286" fill="none" stroke="${t.accent}" stroke-width="6" stroke-dasharray="16 12" opacity=".75"/>
      <g clip-path="url(#ground)">
        <rect x="0" y="286" width="952" height="420" fill="${t.surface}"/>
        <rect x="0" y="286" width="952" height="100" fill="url(#soil)"/>
        <path d="M 0 388 C 240 356, 356 470, 470 470 C 584 470, 712 356, 952 388 L 952 700 L 0 700 Z" fill="${hexToRgba(t.secondary, 0.14)}"/>
        <path d="M 0 486 C 260 452, 348 560, 470 560 C 592 560, 692 452, 952 486 L 952 700 L 0 700 Z" fill="${hexToRgba(t.ink, 0.09)}"/>
        <path d="M 0 586 C 250 560, 360 644, 470 644 C 580 644, 700 560, 952 586 L 952 700 L 0 700 Z" fill="${hexToRgba(t.ink, 0.16)}"/>
        <g stroke="${hexToRgba(t.ink, 0.16)}" stroke-width="2" stroke-dasharray="4 9">
          <line x1="0" y1="340" x2="952" y2="340"/><line x1="0" y1="438" x2="952" y2="438"/><line x1="0" y1="538" x2="952" y2="538"/>
        </g>
      </g>
      <path d="M 56 286 L 96 286 C 200 286, 250 462, 470 462 C 690 462, 752 286, 856 286 L 896 286" fill="none" stroke="${t.ink}" stroke-width="8" stroke-linecap="round"/>
      <path d="M 56 286 C 190 286, 250 462, 470 462 C 690 462, 752 286, 896 286 L 952 700 L 0 700 L 0 286 Z" fill="none" stroke="none"/>
      ${trees}
      <g opacity=".65" stroke="${hexToRgba(t.ink, 0.5)}" stroke-width="3" fill="none">
        <path d="M 120 690 L 120 676 M 110 690 L 110 680 M 130 690 L 130 680"/>
        <path d="M 820 688 L 820 674 M 810 688 L 810 678 M 830 688 L 830 678"/>
      </g>
    </svg>
    <div class="leader a"></div><div class="leader b"></div><div class="leader c"></div>
    <div class="lbl l0">${esc(labels[0])}</div>
    <div class="lbl l1">${esc(labels[1])}</div>
    <div class="lbl l2">${esc(labels[2])}</div>
  </section>
  ${footerHtml("Teeny Tiny Rabbit Holes", "CROSS-SECTION DIAGRAM")}
  <div class="vignette"></div>
</main>
<script>
  const D = ${duration};
  gm.timeline('#root')
    .to('.stage', { scale: 1.03, duration: D, ease: 'sine.inOut' }, 0)
    .from('.eyebrow', { opacity: 0, y: 16, duration: .5, ease: 'expo.out' }, 0)
    .from('h1', { opacity: 0, y: 44, filter: 'blur(8px)', duration: .7, ease: 'expo.out' }, .08)
    .from('.chip', { opacity: 0, y: 16, stagger: .07, duration: .45, ease: 'back.out(1.4)' }, .32)
    .from('.badge', { opacity: 0, y: -12, duration: .5, ease: 'expo.out' }, .35)
    .from('.cross-svg', { opacity: 0, y: 26, duration: .7, ease: 'expo.out' }, .3)
    .from('.old-rim', { draw: 0, duration: 1.1, ease: 'power2.inOut' }, .7)
    .from('.lbl.l0', { opacity: 0, y: 14, scale: .92, duration: .5, ease: 'back.out(1.5)' }, 1.1)
    .from('.lbl.l1', { opacity: 0, y: 14, scale: .92, duration: .5, ease: 'back.out(1.5)' }, 1.45)
    .from('.lbl.l2', { opacity: 0, y: 14, scale: .92, duration: .5, ease: 'back.out(1.5)' }, 1.8)
    .from('.leader', { opacity: 0, scaleY: 0, stagger: .18, duration: .45, ease: 'expo.out' }, 1.15)
    .from('.foot', { opacity: 0, duration: .5 }, 1.2);
</script>
</body></html>`;
}

// ---------------------------------------------------------------------------
// Variant 5: split comparison / closing CTA
// ---------------------------------------------------------------------------
function buildSplitHtml(shot: VisualShot, t: SceneTheme, duration: number): string {
  const d = shot.director!;
  const chips = (d.chips || []).filter(Boolean);
  const labels = (d.annotations || []).filter(Boolean);
  const left = chips[0] || labels[0] || "Nördlingen";
  const right = chips[1] || labels[1] || "Middlesboro";
  const cta = chips.find((c) => /follow|more|rabbit|hole/i.test(c)) || chips[2] || "Follow for more";
  const headerChips = chips.filter(
    (c) =>
      c !== cta &&
      c.toLowerCase() !== left.toLowerCase() &&
      c.toLowerCase() !== right.toLowerCase(),
  );
  const leftKicker = /nördlingen|nordlingen/i.test(left) ? "GERMANY" : labels[0] || "PLACE";
  const rightKicker = /middlesboro/i.test(right) ? "KENTUCKY, USA" : labels[1] || "PLACE";

  const craterIcon = (color: string, delay: number) => `<svg viewBox="0 0 220 220" width="220" height="220" class="crater" style="animation-delay:${delay}s" aria-hidden="true">
    <circle cx="110" cy="110" r="96" fill="none" stroke="${hexToRgba(color, 0.25)}" stroke-width="5" stroke-dasharray="8 10"/>
    <circle cx="110" cy="110" r="72" fill="none" stroke="${t.ink}" stroke-width="7"/>
    <circle cx="110" cy="110" r="46" fill="none" stroke="${color}" stroke-width="6" stroke-dasharray="10 8"/>
    <circle cx="110" cy="110" r="24" fill="${color}"/>
    <path d="M 96 112 L 110 88 L 124 112 Z" fill="${t.surface}" stroke="${t.ink}" stroke-width="5" stroke-linejoin="round"/>
    <rect x="101" y="109" width="18" height="20" fill="${t.surface}" stroke="${t.ink}" stroke-width="5"/>
  </svg>`;

  return `<!doctype html>
<html data-width="1080" data-height="1920" data-fps="30" data-duration="${duration}">
<head><meta charset="utf-8" />
<style>
${baseCss(t, duration)}
.stage { top: 600px; height: 720px; }
.split { position: absolute; left: 0; right: 0; top: 26px; display: flex; gap: 28px; justify-content: space-between; }
.cmp { flex: 1; height: 520px; background: ${hexToRgba(t.surface, 0.97)}; border-radius: 28px; border: 1.5px solid ${hexToRgba(t.ink, 0.12)}; box-shadow: 0 28px 54px ${hexToRgba(t.ink, 0.12)}; padding: 30px 26px; display: flex; flex-direction: column; align-items: center; justify-content: space-between; overflow: hidden; position: relative; }
.cmp:before { content: ""; position: absolute; left: 0; right: 0; top: 0; height: 10px; background: var(--accent); }
.cmp.right:before { background: var(--secondary); }
.cmp .kicker { font-family: var(--mono); font-size: 23px; font-weight: 700; letter-spacing: .14em; color: var(--accent); }
.cmp.right .kicker { color: var(--secondary); }
.cmp .name { font-family: var(--display); font-weight: 900; font-size: 58px; line-height: .98; letter-spacing: -.025em; text-align: center; color: var(--ink); }
.cmp .icon { flex: 1; display: flex; align-items: center; justify-content: center; }
.crater { animation: breathe 2.4s ease-in-out infinite alternate both; }
.cmp.right .crater { animation-delay: .5s; }
@keyframes breathe { from { transform: scale(.96) rotate(-2deg); } to { transform: scale(1.05) rotate(2deg); } }
.cta { position: absolute; left: 50%; top: 586px; transform: translateX(-50%); z-index: 6; display: inline-flex; align-items: center; gap: 16px; padding: 22px 40px; border-radius: 999px; background: var(--ink); color: var(--bg); font-family: var(--mono); font-size: 26px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; white-space: nowrap; box-shadow: 0 18px 40px ${hexToRgba(t.ink, 0.28)}; }
.cta svg { flex: none; }
.versus { position: absolute; left: 50%; top: 250px; transform: translateX(-50%); width: 74px; height: 74px; border-radius: 50%; background: var(--accent); color: #fff; display: flex; align-items: center; justify-content: center; font-family: var(--mono); font-weight: 700; font-size: 22px; letter-spacing: .04em; z-index: 8; box-shadow: 0 0 0 10px var(--bg); }
</style></head>
<body>
<main id="root">
  <div class="paper"></div><div class="dots"></div>
  ${headerHtml(shot, t, { chips: headerChips })}
  <section class="stage">
    <div class="split">
      <div class="cmp left">
        <div class="kicker">${esc(leftKicker)}</div>
        <div class="icon">${craterIcon(t.accent, 0)}</div>
        <div class="name">${esc(left)}</div>
      </div>
      <div class="cmp right">
        <div class="kicker">${esc(rightKicker)}</div>
        <div class="icon">${craterIcon(t.secondary, 0.4)}</div>
        <div class="name">${esc(right)}</div>
      </div>
    </div>
    <div class="versus">VS</div>
    <div class="cta">
      <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><path d="M 5 17 H 28 M 19 7 L 29 17 L 19 27" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>
      ${esc(cta)}
    </div>
  </section>
  ${footerHtml("Teeny Tiny Rabbit Holes", "SIDE-BY-SIDE")}
  <div class="vignette"></div>
</main>
<script>
  const D = ${duration};
  gm.timeline('#root')
    .to('.stage', { scale: 1.03, duration: D, ease: 'sine.inOut' }, 0)
    .from('.eyebrow', { opacity: 0, y: 16, duration: .5, ease: 'expo.out' }, 0)
    .from('h1', { opacity: 0, y: 44, filter: 'blur(8px)', duration: .7, ease: 'expo.out' }, .08)
    ${headerChips.length ? ".from('.chip', { opacity: 0, y: 16, stagger: .07, duration: .45, ease: 'back.out(1.4)' }, .32)" : ""}
    .from('.cmp.left', { opacity: 0, x: -110, rotate: -4, duration: .85, ease: 'expo.out' }, .22)
    .from('.cmp.right', { opacity: 0, x: 110, rotate: 4, duration: .85, ease: 'expo.out' }, .38)
    .from('.versus', { opacity: 0, scale: 0, rotate: -90, duration: .55, ease: 'back.out(1.7)' }, .8)
    .from('.cta', { opacity: 0, y: 34, scale: .9, duration: .65, ease: 'back.out(1.5)' }, 1.15)
    .from('.cta svg', { x: -10, opacity: 0, duration: .45, ease: 'expo.out' }, 1.45)
    .from('.foot', { opacity: 0, duration: .5 }, 1.2);
</script>
</body></html>`;
}

// ---------------------------------------------------------------------------
// Variant 6: timeline
// ---------------------------------------------------------------------------
function buildTimelineHtml(shot: VisualShot, t: SceneTheme, duration: number): string {
  const d = shot.director!;
  const items = (d.metrics.length ? d.metrics.map((m) => ({ value: m.value, label: m.label })) : (d.annotations || []).map((a) => ({ value: "", label: a }))).slice(0, 4);
  const nodes = items.length ? items : [{ value: "", label: "Start" }, { value: "", label: "Now" }];
  const step = 520 / Math.max(1, nodes.length - 1);
  const nodeHtml = nodes
    .map(
      (n, i) => `<div class="tl-node" id="tl-${i}" style="top:${i * step}px">
        <div class="tl-dot"></div>
        <div class="tl-body">
          <div class="tl-value">${esc(n.value || "")}</div>
          <div class="tl-label">${esc(n.label)}</div>
        </div>
      </div>`,
    )
    .join("\n");
  const tweenNodes = nodes
    .map((_, i) => `.from('#tl-${i}', { opacity: 0, x: 40, duration: .55, ease: 'expo.out' }, ${0.45 + i * 0.4})`)
    .join("\n    ");
  return `<!doctype html>
<html data-width="1080" data-height="1920" data-fps="30" data-duration="${duration}">
<head><meta charset="utf-8" />
<style>
${baseCss(t, duration)}
.stage { top: 600px; height: 700px; }
.tl-line { position: absolute; left: 58px; top: 44px; width: 6px; height: 520px; border-radius: 4px; background: ${hexToRgba(t.ink, 0.14)}; }
.tl-line-fill { position: absolute; left: 58px; top: 44px; width: 6px; height: 520px; border-radius: 4px; background: var(--accent); transform-origin: 50% 0; }
.tl-node { position: absolute; left: 0; right: 0; height: 120px; }
.tl-node .tl-dot { position: absolute; left: 42px; top: 24px; width: 38px; height: 38px; border-radius: 50%; background: var(--surface); border: 7px solid var(--accent); box-sizing: border-box; box-shadow: 0 0 0 8px var(--bg); }
.tl-node .tl-body { position: absolute; left: 118px; right: 0; top: 4px; padding: 20px 28px; background: ${hexToRgba(t.surface, 0.95)}; border-radius: 20px; border: 1.5px solid ${hexToRgba(t.ink, 0.1)}; box-shadow: 0 16px 34px ${hexToRgba(t.ink, 0.08)}; }
.tl-value { font-family: var(--mono); font-size: 44px; font-weight: 700; letter-spacing: -.02em; color: var(--accent); line-height: 1; }
.tl-value:empty { display: none; }
.tl-label { font-family: var(--body); font-size: 30px; font-weight: 700; letter-spacing: .02em; color: var(--ink); }
</style></head>
<body>
<main id="root">
  <div class="paper"></div><div class="dots"></div>
  ${headerHtml(shot, t)}
  <section class="stage">
    ${bgRings(t)}
    <div class="tl-line"></div>
    <div class="tl-line-fill"></div>
    ${nodeHtml}
  </section>
  ${footerHtml("Teeny Tiny Rabbit Holes", "TIMELINE")}
  <div class="vignette"></div>
</main>
<script>
  const D = ${duration};
  gm.timeline('#root')
    .to('.stage', { scale: 1.03, duration: D, ease: 'sine.inOut' }, 0)
    .from('.eyebrow', { opacity: 0, y: 16, duration: .5, ease: 'expo.out' }, 0)
    .from('h1', { opacity: 0, y: 44, filter: 'blur(8px)', duration: .7, ease: 'expo.out' }, .08)
    .from('.chip', { opacity: 0, y: 16, stagger: .07, duration: .45, ease: 'back.out(1.4)' }, .32)
    .from('.tl-line-fill', { scaleY: 0, duration: Math.max(.8, D * .82), ease: 'power2.inOut' }, .5)
    ${tweenNodes}
    .from('.foot', { opacity: 0, duration: .5 }, .9);
</script>
</body></html>`;
}

// ---------------------------------------------------------------------------
// Variant 7b: photo fallback - no verified photo, so illustrate the place
// ---------------------------------------------------------------------------
function buildPlaceFallbackHtml(shot: VisualShot, t: SceneTheme, duration: number): string {
  const d = shot.director!;
  const place = d.places?.[0];
  const placeName = place?.name || d.subject || d.headline;
  const coord = place ? formatCoord(place.lat, place.lon) : "";
  const label = d.chips?.[0] || "INSIDE THE CRATER";

  const houses = [
    { x: 392, w: 74, h: 96, roof: 46, c: t.secondary },
    { x: 478, w: 64, h: 118, roof: 40, c: t.accent },
    { x: 286, w: 62, h: 84, roof: 38, c: t.ink },
    { x: 556, w: 70, h: 90, roof: 44, c: t.secondary },
  ]
    .map(
      (h, i) => `<g class="bld" style="animation-delay:${0.55 + i * 0.1}s">
        <rect x="${h.x}" y="${560 - h.h}" width="${h.w}" height="${h.h}" rx="4" fill="${t.surface}" stroke="${t.ink}" stroke-width="5"/>
        <path d="M ${h.x - 8} ${560 - h.h} L ${h.x + h.w / 2} ${560 - h.h - h.roof} L ${h.x + h.w + 8} ${560 - h.h} Z" fill="${h.c}" stroke="${t.ink}" stroke-width="5" stroke-linejoin="round"/>
        <rect x="${h.x + h.w / 2 - 9}" y="${560 - 34}" width="18" height="34" fill="${t.ink}"/>
        <rect x="${h.x + 12}" y="${560 - h.h + 24}" width="16" height="18" rx="2" fill="${hexToRgba(t.accent, 0.75)}"/>
      </g>`,
    )
    .join("");

  const church = `<g class="church">
    <rect x="497" y="388" width="46" height="172" rx="3" fill="${t.surface}" stroke="${t.ink}" stroke-width="5"/>
    <path d="M 490 388 L 520 238 L 550 388 Z" fill="${t.accent}" stroke="${t.ink}" stroke-width="5" stroke-linejoin="round"/>
    <circle cx="520" cy="352" r="13" fill="${t.surface}" stroke="${t.ink}" stroke-width="4"/>
    <path d="M 520 228 V 196 M 508 208 H 532" stroke="${t.ink}" stroke-width="5" stroke-linecap="round"/>
  </g>`;

  const craterRings = `<svg class="crater-svg" viewBox="0 0 952 700" aria-hidden="true">
    <ellipse cx="476" cy="580" rx="430" ry="96" fill="${hexToRgba(t.secondary, 0.1)}" stroke="${hexToRgba(t.ink, 0.2)}" stroke-width="4" stroke-dasharray="14 10"/>
    <ellipse cx="476" cy="584" rx="330" ry="70" fill="${hexToRgba(t.accent, 0.1)}" stroke="${hexToRgba(t.accent, 0.55)}" stroke-width="5"/>
    <g class="ring-grow">
      <circle cx="476" cy="330" r="196" fill="none" stroke="${hexToRgba(t.ink, 0.08)}" stroke-width="3"/>
      <circle cx="476" cy="330" r="150" fill="none" stroke="${hexToRgba(t.accent, 0.22)}" stroke-width="4" stroke-dasharray="4 12"/>
    </g>
    <g class="skyline">${church}${houses}</g>
    <path d="M 96 560 H 856" stroke="${t.ink}" stroke-width="6" stroke-linecap="round"/>
  </svg>`;

  return `<!doctype html>
<html data-width="1080" data-height="1920" data-fps="30" data-duration="${duration}">
<head><meta charset="utf-8" />
<style>
${baseCss(t, duration)}
.stage { top: 604px; height: 716px; }
.crater-svg { position: absolute; left: 0; top: 0; width: 952px; height: 700px; z-index: 2; overflow: visible; }
.ring-grow { transform-origin: 476px 330px; animation: ringIn 1.4s cubic-bezier(.16,1,.3,1) .15s both; }
@keyframes ringIn { from { transform: scale(.5); opacity: 0; } to { transform: scale(1); opacity: 1; } }
.bld { transform-origin: 0 560px; animation: rise .7s cubic-bezier(.2,1.3,.4,1) both; }
.church { transform-origin: 520px 560px; animation: rise .85s cubic-bezier(.2,1.3,.4,1) .35s both; }
@keyframes rise { from { transform: translateY(46px) scaleY(.2); opacity: 0; } to { transform: translateY(0) scaleY(1); opacity: 1; } }
.place-pill { position: absolute; left: 50%; top: 656px; transform: translateX(-50%); z-index: 6; display: flex; align-items: center; gap: 18px; padding: 16px 30px; border-radius: 999px; background: var(--ink); color: var(--bg); box-shadow: 0 18px 40px ${hexToRgba(t.ink, 0.28)}; white-space: nowrap; }
.place-pill .pname { font-family: var(--display); font-weight: 900; font-size: 40px; line-height: 1; letter-spacing: -.02em; }
.place-pill .pcoord { font-family: var(--mono); font-size: 22px; font-weight: 700; letter-spacing: .08em; opacity: .8; }
.sublabel { position: absolute; left: 50%; top: 22px; transform: translateX(-50%); z-index: 5; font-family: var(--mono); font-size: 23px; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; color: var(--accent); background: ${hexToRgba(t.accent, 0.1)}; border: 1.5px solid ${hexToRgba(t.accent, 0.35)}; padding: 9px 18px; border-radius: 999px; white-space: nowrap; }
</style></head>
<body>
<main id="root">
  <div class="paper"></div><div class="dots"></div>
  ${headerHtml(shot, t)}
  <section class="stage">
    <div class="sublabel">${esc(label)}</div>
    ${craterRings}
    <div class="place-pill"><span class="pname">${esc(placeName)}</span>${coord ? `<span class="pcoord">${esc(coord)}</span>` : ""}</div>
  </section>
  ${footerHtml("Teeny Tiny Rabbit Holes", "ILLUSTRATION")}
  <div class="vignette"></div>
</main>
<script>
  const D = ${duration};
  gm.timeline('#root')
    .to('.stage', { scale: 1.03, duration: D, ease: 'sine.inOut' }, 0)
    .from('.eyebrow', { opacity: 0, y: 16, duration: .5, ease: 'expo.out' }, 0)
    .from('h1', { opacity: 0, y: 44, filter: 'blur(8px)', duration: .7, ease: 'expo.out' }, .08)
    .from('.chip', { opacity: 0, y: 16, stagger: .07, duration: .45, ease: 'back.out(1.4)' }, .32)
    .from('.sublabel', { opacity: 0, y: -12, duration: .5, ease: 'expo.out' }, .45)
    .from('.crater-svg', { opacity: 0, y: 30, duration: .7, ease: 'expo.out' }, .25)
    .from('.place-pill', { opacity: 0, y: 30, scale: .9, duration: .6, ease: 'back.out(1.6)' }, 1.05)
    .from('.foot', { opacity: 0, duration: .5 }, 1.0);
</script>
</body></html>`;
}

// ---------------------------------------------------------------------------
// Variant 7: title card / closing CTA
// ---------------------------------------------------------------------------
function buildTitleCardHtml(shot: VisualShot, t: SceneTheme, duration: number): string {
  const d = shot.director!;
  const chips = (d.chips || []).filter(Boolean).slice(0, 3);
  const ctaMain = chips[chips.length - 1] || "Follow for more";
  const support = chips.slice(0, Math.max(0, chips.length - 1));
  const bigText = d.subline && d.subline.trim() ? d.subline : "";
  return `<!doctype html>
<html data-width="1080" data-height="1920" data-fps="30" data-duration="${duration}">
<head><meta charset="utf-8" />
<style>
${baseCss(t, duration)}
.stage { top: 604px; height: 716px; }
.lockup { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; z-index: 3; text-align: center; }
.lockup .mark { width: 176px; height: 176px; border-radius: 50%; border: 6px solid var(--ink); display: flex; align-items: center; justify-content: center; background: var(--surface); box-shadow: 0 20px 40px ${hexToRgba(t.ink, 0.14)}; }
.lockup .big { margin-top: 34px; font-family: var(--display); font-weight: 900; font-size: 56px; line-height: 1.08; letter-spacing: -.02em; color: var(--ink); max-width: 820px; }
.lockup .cta { margin-top: 30px; padding: 18px 34px; border-radius: 999px; background: var(--accent); color: #fff; font-family: var(--mono); font-size: 25px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; display: inline-flex; align-items: center; gap: 14px; box-shadow: 0 18px 38px ${hexToRgba(t.accent, 0.32)}; }
.lockup .support { margin-top: 22px; display: flex; gap: 12px; flex-wrap: wrap; justify-content: center; }
.lockup .support span { font-family: var(--mono); font-size: 22px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; padding: 9px 16px; border-radius: 999px; border: 1.5px solid ${hexToRgba(t.ink, 0.2)}; background: ${hexToRgba(t.surface, 0.9)}; }
.float-dot { position: absolute; width: 26px; height: 26px; border-radius: 50%; background: var(--accent); animation: floaty 2.6s ease-in-out infinite alternate both; }
.float-dot.d1 { left: 90px; top: 110px; animation-delay: 0s; }
.float-dot.d2 { right: 110px; top: 320px; background: var(--secondary); animation-delay: .4s; }
.float-dot.d3 { left: 150px; bottom: 90px; background: var(--ink); animation-delay: .8s; }
@keyframes floaty { from { transform: translateY(-12px) scale(.9); opacity: .6; } to { transform: translateY(16px) scale(1.15); opacity: 1; } }
</style></head>
<body>
<main id="root">
  <div class="paper"></div><div class="dots"></div>
  ${headerHtml(shot, t)}
  <section class="stage">
    ${bgRings(t)}
    <div class="float-dot d1"></div><div class="float-dot d2"></div><div class="float-dot d3"></div>
    <div class="lockup">
      <div class="mark" aria-hidden="true">
        <svg width="104" height="104" viewBox="0 0 104 104"><circle cx="52" cy="52" r="44" fill="none" stroke="${t.accent}" stroke-width="6" stroke-dasharray="10 9"/><circle cx="52" cy="52" r="26" fill="${t.accent}"/><path d="M 42 54 L 52 38 L 62 54 Z" fill="${t.surface}" stroke="${t.ink}" stroke-width="4" stroke-linejoin="round"/></svg>
      </div>
      ${bigText ? `<div class="big">${esc(bigText)}</div>` : ""}
      <div class="cta">
        <svg width="30" height="30" viewBox="0 0 34 34" aria-hidden="true"><path d="M 5 17 H 28 M 19 7 L 29 17 L 19 27" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>
        ${esc(ctaMain)}
      </div>
      ${support.length ? `<div class="support">${support.map((s) => `<span>${esc(s)}</span>`).join("")}</div>` : ""}
    </div>
  </section>
  ${footerHtml("Teeny Tiny Rabbit Holes", "ILLUSTRATION")}
  <div class="vignette"></div>
</main>
<script>
  const D = ${duration};
  gm.timeline('#root')
    .to('.stage', { scale: 1.03, duration: D, ease: 'sine.inOut' }, 0)
    .from('.eyebrow', { opacity: 0, y: 16, duration: .5, ease: 'expo.out' }, 0)
    .from('h1', { opacity: 0, y: 44, filter: 'blur(8px)', duration: .7, ease: 'expo.out' }, .08)
    .from('.mark', { opacity: 0, scale: .4, rotate: -30, duration: .8, ease: 'back.out(1.6)' }, .35)
    .from('.lockup .big', { opacity: 0, y: 30, filter: 'blur(6px)', duration: .7, ease: 'expo.out' }, .6)
    .from('.cta', { opacity: 0, y: 26, scale: .9, duration: .6, ease: 'back.out(1.5)' }, .95)
    .from('.support span', { opacity: 0, y: 14, scale: .92, stagger: .09, duration: .45, ease: 'back.out(1.5)' }, 1.2)
    .from('.foot', { opacity: 0, duration: .5 }, 1.1);
</script>
</body></html>`;
}

export function buildDesignedSceneHtml(
  shot: VisualShot,
  opts: {
    width: number;
    height: number;
    fps: number;
    imageRelPath?: string;
    isIllustrationImage?: boolean;
  },
): string {
  const duration = Math.max(
    0.5,
    Math.round((shot.endTime - shot.startTime) * 1000) / 1000,
  );
  const t = themeFor(shot);
  const d = shot.director;
  const imagePath = shot.selectedAssets[0]?.localCachedPath;

  if (imagePath && opts.imageRelPath) {
    return buildPhotoHtml(shot, opts.imageRelPath, t, duration, {
      isIllustration: opts.isIllustrationImage,
    });
  }

  // Photo brief that couldn't be verified: illustrate the named place instead
  // of dropping to a generic title card.
  if (d?.kind === "photo") {
    return buildPlaceFallbackHtml(shot, t, duration);
  }
  const motif = d?.motif || "title-card";
  if (motif === "map-route") return buildRouteHtml(shot, t, duration);
  if (motif === "erosion-layers" || motif === "crater-cross-section")
    return buildErosionHtml(shot, t, duration);
  if (motif === "split-comparison") return buildSplitHtml(shot, t, duration);
  if (motif === "timeline") return buildTimelineHtml(shot, t, duration);
  if (motif === "stat-cards" || motif === "impact-speed")
    return buildStatsHtml(shot, t, duration);
  // Title card fallback, plus stat/data scenes with metrics get the data layout.
  if ((d?.metrics?.length || 0) > 0 && d?.kind === "diagram") {
    return buildStatsHtml(shot, t, duration);
  }
  return buildTitleCardHtml(shot, t, duration);
}

/**
 * Render a shot with givemotion using the designed scene HTML.
 * Returns { ok:false } so callers can fall back to FFmpeg.
 */
export async function renderShotWithDesignedScene(
  shot: VisualShot,
  outputPath: string,
  workDir: string,
  opts: { width?: number; height?: number; fps?: number } = {},
): Promise<{ ok: boolean; error?: string }> {
  const cli = findGivemotionCli();
  if (!cli) return { ok: false, error: "givemotion CLI not found." };

  const width = opts.width ?? 1080;
  const height = opts.height ?? 1920;
  const fps = opts.fps ?? 30;

  await fs.ensureDir(workDir);
  await fs.ensureDir(path.dirname(outputPath));

  let imageRelPath: string | undefined;
  let isIllustrationImage = false;
  const primary = shot.selectedAssets.find((a) => a.localCachedPath);
  if (primary?.localCachedPath && (await fs.pathExists(primary.localCachedPath))) {
    const ext = path.extname(primary.localCachedPath) || ".jpg";
    const fileName = `${shot.shotId}-asset${ext.toLowerCase()}`;
    await fs.copy(primary.localCachedPath, path.join(workDir, fileName), {
      overwrite: true,
    });
    imageRelPath = fileName;
    isIllustrationImage = Boolean(shot.usesIllustrativeFallback);
  }

  const html = buildDesignedSceneHtml(shot, {
    width,
    height,
    fps,
    imageRelPath,
    isIllustrationImage,
  });
  const htmlPath = path.join(workDir, `${shot.shotId}.html`);
  await fs.writeFile(htmlPath, html, "utf8");

  const res = await runCommand(
    process.execPath,
    [
      cli,
      "render",
      htmlPath,
      "-o",
      outputPath,
      "--quality",
      "standard",
      "--no-cache",
    ],
    {
      cwd: path.dirname(path.dirname(path.dirname(cli))),
      timeoutMs: 240_000,
      env: { ...process.env, GIVEMOTION_NO_SKILL_NOTE: "1" },
    },
  );

  if (res.code !== 0 || res.spawnError || !(await fs.pathExists(outputPath))) {
    return {
      ok: false,
      error:
        res.spawnError ||
        res.stderr.slice(-600) ||
        res.stdout.slice(-600) ||
        `givemotion render exited ${res.code}`,
    };
  }
  return { ok: true };
}
