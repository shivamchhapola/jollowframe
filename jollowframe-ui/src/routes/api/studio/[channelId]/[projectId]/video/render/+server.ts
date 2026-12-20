import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getVideoStatus, startVideoRender } from '$lib/server/video';

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		const body = await request.json().catch(() => ({}));
		const result = await startVideoRender(params.channelId, params.projectId, {
			quality: typeof body?.quality === 'string' ? body.quality : undefined,
			force: Boolean(body?.force),
			motionBlur: typeof body?.motionBlur === 'string' ? body.motionBlur : undefined
		});
		const status = await getVideoStatus(params.channelId, params.projectId);
		return json({ ...result, status }, { status: result.ok ? 200 : 400 });
	} catch (err) {
		console.error('Error starting video render:', err);
		return json(
			{ ok: false, error: err instanceof Error ? err.message : 'Render failed to start.' },
			{ status: 500 }
		);
	}
};
