import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getVideoStatus, recheckComposition } from '$lib/server/video';

export const POST: RequestHandler = async ({ params }) => {
	try {
		const result = await recheckComposition(params.channelId, params.projectId);
		const status = await getVideoStatus(params.channelId, params.projectId);
		return json({ ...result, status }, { status: result.ok ? 200 : 400 });
	} catch (err) {
		console.error('Error checking composition:', err);
		return json(
			{ ok: false, error: err instanceof Error ? err.message : 'Composition check failed.' },
			{ status: 500 }
		);
	}
};
