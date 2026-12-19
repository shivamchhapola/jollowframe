import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getFreeLlmStatus } from '$lib/server/freellmapi';

export const GET: RequestHandler = async () => {
	try {
		const status = await getFreeLlmStatus();
		return json(status);
	} catch (err) {
		console.error('Error getting FreeLLMAPI status:', err);
		return json({ error: 'Failed to check FreeLLMAPI status.' }, { status: 500 });
	}
};
