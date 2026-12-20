import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getVideoStatus, setSceneApproval } from '$lib/server/video';

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		const body = await request.json().catch(() => ({}));
		const sceneId = Number(body?.sceneId);
		const approved = Boolean(body?.approved);
		if (!Number.isFinite(sceneId)) {
			return json({ ok: false, error: 'Missing sceneId.' }, { status: 400 });
		}
		const result = await setSceneApproval(
			params.channelId,
			params.projectId,
			sceneId,
			approved,
			typeof body?.note === 'string' ? body.note : undefined
		);
		const status = await getVideoStatus(params.channelId, params.projectId);
		return json({ ...result, status }, { status: result.ok ? 200 : 400 });
	} catch (err) {
		console.error('Error updating scene approval:', err);
		return json(
			{ ok: false, error: err instanceof Error ? err.message : 'Approval update failed.' },
			{ status: 500 }
		);
	}
};
