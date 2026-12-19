import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import type { ProductionDocument, TimelineManifest } from '$lib/types/production';
import fs from 'fs-extra';
import path from 'path';
import { CHANNELS_DIR, isValidId, resolveSafeChild } from '$lib/server/paths';
import { generateTimelineHtml } from '$lib/server/video';

const PREVIEW_FILE = 'timeline-preview.html';

async function resolveProjectDir(channelId: string, projectId: string): Promise<string | null> {
	if (!isValidId(channelId) || !isValidId(projectId)) return null;
	return resolveSafeChild(CHANNELS_DIR, channelId, 'projects', projectId);
}

async function buildPreview(
	channelId: string,
	projectId: string,
	doc: ProductionDocument
): Promise<{ html: string; htmlPath: string; previewUrl: string }> {
	const projectDir = await resolveProjectDir(channelId, projectId);
	if (!projectDir) throw new Error('Project not found.');

	const timeline = (await fs.readJson(path.join(projectDir, 'timeline.json')).catch(() => null)) as
		| TimelineManifest
		| null;

	const narrationExists = await fs
		.pathExists(path.join(projectDir, 'assets', 'narration.mp3'))
		.catch(() => false);
	const audioUrl = narrationExists
		? `/static/channels/${channelId}/projects/${projectId}/assets/narration.mp3?v=${encodeURIComponent(timeline?.assembledAt || String(Date.now()))}`
		: null;

	const html = generateTimelineHtml(doc, timeline, { audioUrl });
	const htmlPath = path.join(projectDir, 'src', PREVIEW_FILE);
	await fs.ensureDir(path.dirname(htmlPath));
	await fs.writeFile(htmlPath, html, 'utf8');

	return {
		html,
		htmlPath,
		previewUrl: `/static/channels/${channelId}/projects/${projectId}/src/${PREVIEW_FILE}`
	};
}

export const GET: RequestHandler = async ({ params }) => {
	try {
		const { channelId, projectId } = params;
		const projectDir = await resolveProjectDir(channelId, projectId);
		if (!projectDir) {
			return json({ ok: false, error: 'Invalid channel or project ID.' }, { status: 400 });
		}

		const htmlPath = path.join(projectDir, 'src', PREVIEW_FILE);
		const exists = await fs.pathExists(htmlPath);
		if (!exists) {
			return json({ ok: false, error: 'No preview has been generated yet.' }, { status: 404 });
		}

		const stat = await fs.stat(htmlPath);
		return json({
			ok: true,
			message: 'Existing preview found.',
			htmlPath,
			previewUrl: `/static/channels/${channelId}/projects/${projectId}/src/${PREVIEW_FILE}?v=${encodeURIComponent(String(stat.mtimeMs))}`
		});
	} catch (err) {
		console.error('Error loading preview:', err);
		return json(
			{ ok: false, error: err instanceof Error ? err.message : 'Failed to load preview.' },
			{ status: 500 }
		);
	}
};

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		const { channelId, projectId } = params;
		const body = await request.json();
		const doc = body?.doc as ProductionDocument | undefined;

		if (!doc || !doc.narration || !doc.avBlueprint) {
			return json({ ok: false, error: 'Missing production document.' }, { status: 400 });
		}

		const built = await buildPreview(channelId, projectId, doc);
		const sceneCount = doc.avBlueprint.visual.scenes.length;
		const lineCount = doc.narration.lines.length;
		return json({
			ok: true,
			message: `Generated preview HTML (${sceneCount} scenes, ${lineCount} captions).`,
			htmlPath: built.htmlPath,
			previewUrl: built.previewUrl
		});
	} catch (err) {
		console.error('Error generating preview:', err);
		return json(
			{ ok: false, error: err instanceof Error ? err.message : 'Preview generation failed.' },
			{ status: 500 }
		);
	}
};
