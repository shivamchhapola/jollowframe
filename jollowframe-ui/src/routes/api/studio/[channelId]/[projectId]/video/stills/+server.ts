import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { generateSceneStills, getVideoStatus } from '$lib/server/video';

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		const body = await request.json().catch(() => ({}));
		const sceneId = Number.isFinite(Number(body?.sceneId)) ? Number(body.sceneId) : undefined;
		const result = await generateSceneStills(params.channelId, params.projectId, { sceneId });
		const status = await getVideoStatus(params.channelId, params.projectId);
		return json({ ...result, status }, { status: result.ok ? 200 : 400 });
	} catch (err) {
		console.error('Error generating scene stills:', err);
		return json(
			{ ok: false, error: err instanceof Error ? err.message : 'Scene snapshot failed.' },
			{ status: 500 }
		);
	}
};
