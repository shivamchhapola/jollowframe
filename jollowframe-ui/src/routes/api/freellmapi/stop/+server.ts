import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { stopFreeLlmServer } from '$lib/server/freellmapi';

export const POST: RequestHandler = async () => {
	const result = await stopFreeLlmServer();
	return json(result);
};
