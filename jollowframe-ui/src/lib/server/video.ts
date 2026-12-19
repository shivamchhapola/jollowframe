import { computeScriptMetrics } from '$lib/production-utils';
import type { ProductionDocument, TimelineManifest } from '$lib/types/production';

function escapeHtml(value: unknown): string {
	return String(value ?? '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

/**
 * Generate a self-contained GiveMotion-style HTML preview locked to the
 * production document + audio timeline. Rendered scenes advance according to
 * `timeline.json` clip timestamps and burned-in captions follow narration lines.
 */
export function generateTimelineHtml(
	doc: ProductionDocument,
	timeline: TimelineManifest | null,
	options: { audioUrl?: string | null } = {}
): string {
	const metrics = computeScriptMetrics(doc.narration.lines, doc.narration.outroHoldSec);
	const totalDuration = timeline?.totalDurationSec || metrics.estimatedDurationSec || 30;
	const palette = doc.avBlueprint.visual.palette;
	const scenes = [...doc.avBlueprint.visual.scenes].sort((a, b) => a.sceneId - b.sceneId);

	const sceneStarts: Record<number, number> = {};
	if (timeline?.sceneCuts) {
		for (const [sceneId, cutTime] of Object.entries(timeline.sceneCuts)) {
			sceneStarts[Number(sceneId)] = Number(cutTime);
		}
	} else {
		for (const scene of scenes) {
			const timing = doc.narration.lines.find((l) => l.sceneId === scene.sceneId);
			const lineIdx = timing ? doc.narration.lines.findIndex((l) => l.id === timing.id) : 0;
			sceneStarts[scene.sceneId] = metrics.lineTimings[lineIdx]?.startSec ?? 0;
		}
	}

	const captionLines = doc.narration.lines.map((line) => ({
		startSec: metrics.lineTimings.find((t) => t.lineId === line.id)?.startSec ?? 0,
		endSec: metrics.lineTimings.find((t) => t.lineId === line.id)?.endSec ?? 0,
		sceneId: line.sceneId,
		text: line.onScreenText || line.text,
		speaker: line.speaker
	}));

	const payload = {
		title: doc.brief.title,
		format: doc.brief.format,
		totalDurationSec: totalDuration,
		fps: doc.avBlueprint.visual.fps || 30,
		palette,
		captionsEnabled: doc.avBlueprint.visual.captions?.enabled !== false,
		scenes: scenes.map((scene) => ({
			sceneId: scene.sceneId,
			title: scene.title,
			heroVisual: scene.heroVisual,
			layoutAction: scene.layoutAction,
			cameraMove: scene.cameraMove,
			transitionIn: scene.transitionIn,
			motionEnergy: scene.motionEnergy,
			focalWord: scene.focalWord,
			notes: scene.notes,
			startSec: sceneStarts[scene.sceneId] ?? 0
		})),
		lines: captionLines
	};

	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(doc.brief.title || 'Video Preview')} · Jollowframe Preview</title>
<style>
  :root {
    --bg: ${palette.bg};
    --surface: ${palette.surface};
    --ink: ${palette.ink};
    --accent: ${palette.accent};
    --secondary: ${palette.secondary};
    --danger: ${palette.danger};
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { height: 100%; background: #0b0b0d; color: var(--ink); font-family: 'Inter', system-ui, sans-serif; overflow: hidden; }
  #stage {
    position: relative;
    width: 100vw;
    height: 100vh;
    background: var(--bg);
    overflow: hidden;
  }
  .scene {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 16px;
    padding: 6vh 8vw 20vh;
    text-align: center;
    opacity: 0;
    transform: scale(1.02);
    transition: opacity 0.35s ease, transform 0.6s ease;
    background:
      radial-gradient(1200px 600px at 20% 10%, color-mix(in srgb, var(--accent) 22%, transparent), transparent 60%),
      radial-gradient(900px 600px at 85% 90%, color-mix(in srgb, var(--secondary) 20%, transparent), transparent 60%),
      var(--bg);
  }
  .scene.active { opacity: 1; transform: scale(1); }
  .scene-kicker {
    font-size: clamp(12px, 1.6vw, 18px);
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: var(--accent);
    font-weight: 700;
  }
  .scene-title { font-size: clamp(28px, 5vw, 72px); font-weight: 800; line-height: 1.05; max-width: 90%; }
  .scene-hero { font-size: clamp(16px, 2.2vw, 28px); color: color-mix(in srgb, var(--ink) 78%, transparent); max-width: 82%; }
  .scene-action { font-size: clamp(13px, 1.5vw, 19px); color: var(--secondary); max-width: 78%; }
  #caption {
    position: absolute;
    left: 50%;
    bottom: 9vh;
    transform: translateX(-50%);
    padding: 10px 22px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--surface) 88%, black);
    border: 1px solid color-mix(in srgb, var(--accent) 40%, transparent);
    color: var(--ink);
    font-size: clamp(16px, 2.2vw, 30px);
    font-weight: 700;
    text-align: center;
    max-width: 82vw;
    opacity: 0;
    transition: opacity 0.18s ease;
    white-space: pre-wrap;
  }
  #caption.visible { opacity: 1; }
  #hud {
    position: absolute;
    top: 16px;
    left: 16px;
    display: flex;
    gap: 8px;
    align-items: center;
    padding: 8px 12px;
    border-radius: 10px;
    background: rgba(0, 0, 0, 0.55);
    font: 12px/1.4 ui-monospace, monospace;
    color: var(--ink);
  }
  #hud .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--danger); }
  #controls {
    position: absolute;
    right: 16px;
    bottom: 16px;
    display: flex;
    gap: 8px;
    align-items: center;
  }
  button {
    cursor: pointer;
    border: 1px solid border;
    border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent);
    background: rgba(0, 0, 0, 0.55);
    color: var(--ink);
    padding: 8px 14px;
    border-radius: 10px;
    font-size: 13px;
    font-weight: 600;
  }
  button:hover { background: color-mix(in srgb, var(--accent) 25%, rgba(0,0,0,0.6)); }
  #clock { font: 13px ui-monospace, monospace; color: var(--ink); padding: 0 6px; }
</style>
</head>
<body>
<div id="stage">
  <div id="scenes"></div>
  <div id="caption"></div>
  <div id="hud"><span class="dot"></span><span id="hud-title"></span></div>
  <div id="controls">
    <button id="btn-play">▶ Play</button>
    <button id="btn-restart">⟲ Restart</button>
    <span id="clock">0.0s / 0.0s</span>
  </div>
  <audio id="audio" preload="auto" ${options.audioUrl ? `src="${escapeHtml(options.audioUrl)}"` : ''}></audio>
</div>
<script>
(function () {
  const data = ${JSON.stringify(payload)};
  const audio = document.getElementById('audio');
  const scenesRoot = document.getElementById('scenes');
  const captionEl = document.getElementById('caption');
  const clockEl = document.getElementById('clock');
  const btnPlay = document.getElementById('btn-play');

  document.getElementById('hud-title').textContent = data.title + ' · ' + data.totalDurationSec.toFixed(1) + 's';

  data.scenes.forEach((scene) => {
    const el = document.createElement('div');
    el.className = 'scene';
    el.dataset.sceneId = String(scene.sceneId);
    el.innerHTML =
      '<div class="scene-kicker">Scene ' + scene.sceneId + ' · ' + scene.motionEnergy + ' · ' + scene.cameraMove + '</div>' +
      '<div class="scene-title"></div>' +
      '<div class="scene-hero"></div>' +
      '<div class="scene-action"></div>';
    el.querySelector('.scene-title').textContent = scene.title || ('Scene ' + scene.sceneId);
    el.querySelector('.scene-hero').textContent = scene.heroVisual || '';
    el.querySelector('.scene-action').textContent = scene.layoutAction || '';
    scenesRoot.appendChild(el);
  });

  const sceneEls = Array.from(document.querySelectorAll('.scene'));
  let playing = false;
  let startAt = 0;
  let rafId = 0;

  function currentTime() {
    if (audio && audio.src) {
      return audio.currentTime;
    }
    if (!playing) return startAt;
    return startAt + (performance.now() - playStartedAt) / 1000;
  }

  let playStartedAt = 0;

  function renderAt(t) {
    const time = Math.max(0, Math.min(t, data.totalDurationSec));
    let activeScene = data.scenes[0];
    for (const scene of data.scenes) {
      if (time >= scene.startSec) activeScene = scene;
    }
    for (const el of sceneEls) {
      el.classList.toggle('active', el.dataset.sceneId === String(activeScene && activeScene.sceneId));
    }
    const activeLine = data.lines.find((l) => time >= l.startSec && time < l.endSec);
    if (data.captionsEnabled && activeLine) {
      captionEl.textContent = activeLine.text;
      captionEl.classList.add('visible');
    } else {
      captionEl.classList.remove('visible');
    }
    clockEl.textContent = time.toFixed(1) + 's / ' + data.totalDurationSec.toFixed(1) + 's';
  }

  function tick() {
    if (!playing) return;
    const t = currentTime();
    if (t >= data.totalDurationSec) {
      renderAt(data.totalDurationSec);
      stop(false);
      return;
    }
    renderAt(t);
    rafId = requestAnimationFrame(tick);
  }

  function stop(updateButton) {
    playing = false;
    cancelAnimationFrame(rafId);
    if (audio && audio.src && !audio.paused) audio.pause();
    if (updateButton !== false) btnPlay.textContent = '▶ Play';
  }

  function play() {
    if (playing) return;
    playing = true;
    playStartedAt = performance.now();
    btnPlay.textContent = '❚❚ Pause';
    if (audio && audio.src) {
      audio.currentTime = Math.max(0, startAt);
      audio.play().catch(() => {});
    }
    rafId = requestAnimationFrame(tick);
  }

  btnPlay.addEventListener('click', () => (playing ? stop() : play()));
  document.getElementById('btn-restart').addEventListener('click', () => {
    stop();
    startAt = 0;
    if (audio) audio.currentTime = 0;
    renderAt(0);
  });

  if (audio && audio.src) {
    audio.addEventListener('ended', () => stop());
  }

  renderAt(0);
  window.__giveMotionPreview = { data, play, stop, renderAt };
})();
</script>
</body>
</html>`;
}
