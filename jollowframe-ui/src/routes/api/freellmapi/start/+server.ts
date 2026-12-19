import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { startFreeLlmServer } from '$lib/server/freellmapi';

export const POST: RequestHandler = async () => {
	const result = await startFreeLlmServer();
	return json(result, { status: result.ok ? 200 : 400 });
};
