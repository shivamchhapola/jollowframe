import path from 'node:path';
import fs from 'fs-extra';
import type { VisualShot } from '../types';
import { runCommand } from './ffmpeg.ts';

const SCENE_MAP: Record<string, string> = {
	map_location_markers: 'MapMarkerScene',
	scientific_cross_section: 'CrossSectionScene',
	timeline_sequence: 'TimelineScene',
	animated_stats_data: 'StatsBarScene',
};

let cachedManimAvailable: boolean | null = null;

export async function isManimAvailable(): Promise<boolean> {
	if (cachedManimAvailable !== null) return cachedManimAvailable;
	const res = await runCommand('manim', ['--version'], { timeoutMs: 10_000 });
	cachedManimAvailable = res.code === 0 && !res.spawnError;
	return cachedManimAvailable;
}

/**
 * Render a specialist diagram/map/timeline/data shot via reusable Manim Python
 * template components. Returns { ok: false } gracefully when Manim is not installed
 * so the orchestrator can fall back without failing the video.
 */
export async function renderShotWithManim(
	shot: VisualShot,
	outputPath: string,
	workDir: string,
	opts: { width?: number; height?: number; fps?: number } = {},
): Promise<{ ok: boolean; error?: string }> {
	const available = await isManimAvailable();
	if (!available) {
		return { ok: false, error: 'manim is not installed in PATH.' };
	}

	const sceneName = SCENE_MAP[shot.templateId] || 'CrossSectionScene';
	const width = opts.width ?? 1080;
	const height = opts.height ?? 1920;
	const fps = opts.fps ?? 30;
	const duration = Math.max(0.5, Math.round((shot.endTime - shot.startTime) * 1000) / 1000);

	await fs.ensureDir(workDir);
	await fs.ensureDir(path.dirname(outputPath));

	const paramsPath = path.join(workDir, `${shot.shotId}.manim.json`);
	await fs.writeJson(
		paramsPath,
		{
			shotId: shot.shotId,
			templateId: shot.templateId,
			duration,
			title: shot.textOverlay.headline || shot.textOverlay.eyebrow || '',
			eyebrow: shot.textOverlay.eyebrow || '',
			label: shot.textOverlay.subline || 'Illustrative diagram',
			accentHex: shot.composition.accentHex || '#f59e0b',
			secondaryHex: shot.composition.secondaryHex || '#38bdf8',
			bgHex: shot.composition.backgroundHex || '#0f172a',
			inkHex: shot.composition.inkHex || '#f8fafc',
			params: shot.animationInstructions.templateParams || {},
		},
		{ spaces: 2 },
	);

	const scriptPath = path.join(
		path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
		'manim_templates.py',
	);

	const res = await runCommand(
		'manim',
		[
			'-qk',
			'-r', `${width},${height}`,
			'--fps', String(fps),
			'--media_dir', path.join(workDir, 'manim_media'),
			'--disable_caching',
			scriptPath,
			sceneName,
		],
		{
			cwd: workDir,
			timeoutMs: 180_000,
			env: { ...process.env, MANIM_SHOT_PARAMS: paramsPath },
		},
	);

	if (res.code !== 0 || res.spawnError) {
		return {
			ok: false,
			error: res.spawnError || res.stderr.slice(-400) || `manim exited ${res.code}`,
		};
	}

	const mediaDir = path.join(workDir, 'manim_media', 'videos', path.basename(scriptPath, '.py'), '1080p30');
	const generated = path.join(mediaDir, `${sceneName}.mp4`);
	if (await fs.pathExists(generated)) {
		await fs.copy(generated, outputPath, { overwrite: true });
	}
	if (!(await fs.pathExists(outputPath))) {
		return { ok: false, error: `Manim completed but output was not found at ${generated}.` };
	}

	return { ok: true };
}
