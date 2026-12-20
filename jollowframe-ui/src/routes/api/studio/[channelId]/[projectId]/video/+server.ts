import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getVideoStatus } from '$lib/server/video';

export const GET: RequestHandler = async ({ params }) => {
	try {
		const status = await getVideoStatus(params.channelId, params.projectId);
		return json(status, { status: status.ok ? 200 : 400 });
	} catch (err) {
		console.error('Error fetching video status:', err);
		return json({ ok: false, error: 'Failed to read video status.' }, { status: 500 });
	}
};
