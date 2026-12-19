import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import type { ProductionDocument } from '$lib/types/production';
import fs from 'fs-extra';
import path from 'path';
import { CHANNELS_DIR, resolveSafeChild, isValidId } from '$lib/server/paths';
import { generateTimelineHtml } from '$lib/server/video';

export const GET: RequestHandler = async ({ params }) => {
	let html = '';
	try {
		const { channelId, projectId } = params;

		if (!isValidId(channelId) || !isValidId(projectId)) {
			return json({ ok: false, error: 'Invalid channel or project ID.' }, { status: 400 });
		}

		const channelDir = resolveSafeChild(CHANNELS_DIR, channelId);
		const projectDir = resolveSafeChild(CHANNELS_DIR, channelId, 'projects', projectId);

		if (!channelDir || !projectDir) {
			return json({ ok: false, error: 'Project not found.' }, { status: 404 });
		}

		const prodPath = path.join(projectDir, 'production.json');
		const prod = await fs.readJson(prodPath).catch(() => null);

		if (!prod) {
			return json({ ok: false, error: 'Production document not found.' }, { status: 404 });
		}

		html = generateTimelineHtml(prod);
		const htmlPath = path.join(projectDir, 'src', 'timeline.html');

		// Ensure src directory exists
		const srcDir = path.dirname(htmlPath);
		await fs.ensureDir(srcDir);

		// Write HTML file
		await fs.writeHtml(htmlPath, html);

		return json({ ok: true, message: 'Preview HTML generated successfully', htmlPath });
	} catch (err) {
		console.error('Error generating timeline HTML:', err);
		return json(
			{
				ok: false,
				error:
					err instanceof Error ? err.message : 'Failed to generate timeline HTML preview'
			},
			{ status: 500 }
		);
	}
};

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		const { channelId, projectId } = params;
		const body = await request.json();
		const doc = body?.doc as ProductionDocument | undefined;

		if (!doc) {
			return json({ ok: false, error: 'Missing production document.' }, { status: 400 });
		}

		const html = generateTimelineHtml(doc);
		const channelDir = resolveSafeChild(CHANNELS_DIR, channelId);
		const projectDir = resolveSafeChild(CHANNELS_DIR, channelId, 'projects', projectId);

		if (!channelDir || !projectDir) {
			return json({ ok: false, error: 'Project not found.' }, { status: 404 });
		}

		const htmlPath = path.join(projectDir, 'src', 'timeline-preview.html');

		// Ensure src directory exists
		const srcDir = path.dirname(htmlPath);
		await fs.ensureDir(srcDir);

		// Write HTML file
		await fs.writeHtml(htmlPath, html);

		return json({
			ok: true,
			message: 'Preview HTML generated successfully',
			htmlPath,
			path: htmlPath
		});
	} catch (err) {
		console.error('Error generating timeline HTML:', err);
		return json(
			{
				ok: false,
				error: err instanceof Error ? err.message : 'Failed to generate timeline HTML'
			},
			{ status: 500 }
		);
	}
};
