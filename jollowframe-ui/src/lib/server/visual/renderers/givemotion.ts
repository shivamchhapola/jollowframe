import path from 'node:path';
import fs from 'fs-extra';
import { BASE_DIR } from '../../paths.ts';
import type { VisualShot } from '../types';
import { runCommand } from './ffmpeg.ts';

const GIVEMOTION_CLI_REL = path.join('node_modules', 'givemotion', 'src', 'cli.js');

function findGivemotionCli(): string | null {
	const candidates = [
		path.join(process.cwd(), GIVEMOTION_CLI_REL),
		path.join(BASE_DIR, 'jollowframe-ui', GIVEMOTION_CLI_REL),
	];
	for (const c of candidates) {
		if (fs.existsSync(c)) return c;
	}
	return null;
}

export function isGivemotionAvailable(): boolean {
	return findGivemotionCli() !== null;
}

function escapeHtml(text: string): string {
	return String(text || '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

/**
 * Generate a clean, deterministic, template-based Givemotion HTML file for a single shot.
 * The LLM chooses templateId and parameters; it never writes arbitrary renderer code.
 */
export function buildGivemotionTemplateHtml(
	shot: VisualShot,
	opts: { width: number; height: number; fps: number },
): string {
	const duration = Math.max(0.2, Math.round((shot.endTime - shot.startTime) * 1000) / 1000);
	const { bg, surface, ink, accent, secondary } = {
		bg: shot.composition.backgroundHex || '#0f172a',
		surface: shot.composition.surfaceHex || '#1e293b',
		ink: shot.composition.inkHex || '#f8fafc',
		accent: shot.composition.accentHex || '#f59e0b',
		secondary: shot.composition.secondaryHex || '#38bdf8',
	};

	const eyebrow = escapeHtml(shot.textOverlay.eyebrow || `SCENE ${shot.sceneId}`);
	const headline = escapeHtml(shot.textOverlay.headline || shot.visualDescription);
	const subline = escapeHtml(shot.textOverlay.subline || (shot.usesIllustrativeFallback ? 'Illustrative visual' : ''));
	const badge = shot.usesIllustrativeFallback ? 'ILLUSTRATIVE' : 'TEENY TINY RABBIT HOLES';

	return `<!doctype html>
<html data-width="${opts.width}" data-height="${opts.height}" data-fps="${opts.fps}" data-duration="${duration}" data-safe-zone="shorts">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: ${opts.width}px; height: ${opts.height}px; overflow: hidden;
    background: ${bg}; color: ${ink}; font-family: Inter, system-ui, sans-serif;
  }
  .scene { position: relative; width: 100%; height: 100%; padding: 180px 72px 380px; display: flex; flex-direction: column; justify-content: center; gap: 36px; background: radial-gradient(circle at 72% 34%, ${accent}22 0 180px, transparent 182px), linear-gradient(135deg, ${bg}, ${surface}); }
  .badge { position: absolute; top: 156px; left: 72px; padding: 8px 16px; border-radius: 999px; background: ${surface}; color: ${secondary}; font-family: 'JetBrains Mono', monospace; font-size: 22px; letter-spacing: 0.08em; }
  .eyebrow { color: ${accent}; font-family: 'JetBrains Mono', monospace; font-size: 28px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; }
  .headline { font-family: 'Space Grotesk', Inter, sans-serif; font-size: 86px; font-weight: 800; line-height: 1.05; letter-spacing: -0.02em; }
  .card { background: ${surface}; border-left: 8px solid ${accent}; border-radius: 20px; padding: 40px; font-size: 36px; line-height: 1.35; color: ${ink}; }
  .pulse { position: absolute; right: 72px; bottom: 420px; width: 140px; height: 140px; border-radius: 50%; border: 6px solid ${secondary}; opacity: 0.35; }
</style>
</head>
<body>
  <main data-sequence>
    <section class="scene" id="shot">
      <div class="badge">${escapeHtml(badge)}</div>
      <div class="eyebrow">${eyebrow}</div>
      <h1 class="headline">${headline}</h1>
      ${subline ? `<div class="card">${subline}</div>` : ''}
      <div class="pulse" aria-hidden="true"></div>
    </section>
  </main>
  <script>
    if (window.gm && gm.timeline) {
      gm.timeline('#shot')
        .from('#shot .eyebrow', { opacity: 0, y: 24, duration: 0.45, ease: 'expo.out' }, 0)
        .from('#shot .headline', { opacity: 0, y: 40, duration: 0.6, ease: 'expo.out' }, 0.08)
        .to('#shot .pulse', { scale: 1.25, opacity: 0.15, duration: 1.6, repeat: -1, yoyo: true, ease: 'sine.inOut' }, 0);
    }
  </script>
</body>
</html>
`;
}

/**
 * Render a reusable Givemotion template shot headlessly via the existing CLI.
 */
export async function renderShotWithGivemotion(
	shot: VisualShot,
	outputPath: string,
	workDir: string,
	opts: { width?: number; height?: number; fps?: number } = {},
): Promise<{ ok: boolean; error?: string }> {
	const cli = findGivemotionCli();
	if (!cli) {
		return { ok: false, error: 'givemotion CLI not found.' };
	}

	const width = opts.width ?? 1080;
	const height = opts.height ?? 1920;
	const fps = opts.fps ?? 30;
	const shotHtmlPath = path.join(workDir, `${shot.shotId}.html`);
	await fs.ensureDir(workDir);
	await fs.ensureDir(path.dirname(outputPath));
	await fs.writeFile(shotHtmlPath, buildGivemotionTemplateHtml(shot, { width, height, fps }), 'utf8');

	const res = await runCommand(
		process.execPath,
		[cli, 'render', shotHtmlPath, '-o', outputPath, '--quality', 'standard'],
		{ cwd: path.dirname(path.dirname(path.dirname(cli))), timeoutMs: 180_000 },
	);

	if (res.code !== 0 || res.spawnError || !(await fs.pathExists(outputPath))) {
		return {
			ok: false,
			error: res.spawnError || res.stderr.slice(-400) || `givemotion render exited ${res.code}`,
		};
	}

	return { ok: true };
}
