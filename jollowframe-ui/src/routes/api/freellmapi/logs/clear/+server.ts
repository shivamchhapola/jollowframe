import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { clearFreeLlmLogs } from '$lib/server/freellmapi';

export const POST: RequestHandler = async () => {
	return json(clearFreeLlmLogs());
};
