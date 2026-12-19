import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAudioStatus } from '$lib/server/audio';

export const GET: RequestHandler = async ({ params }) => {
	try {
		const status = await getAudioStatus(params.channelId, params.projectId);
		return json(status, { status: status.ok ? 200 : 400 });
	} catch (err) {
		console.error('Error fetching audio status:', err);
		return json({ ok: false, error: 'Failed to read audio status.' }, { status: 500 });
	}
};
