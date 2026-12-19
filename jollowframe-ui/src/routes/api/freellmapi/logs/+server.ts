import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getFreeLlmLogs } from '$lib/server/freellmapi';

export const GET: RequestHandler = async ({ url }) => {
	const since = Number(url.searchParams.get('since')) || 0;
	return json(getFreeLlmLogs(since));
};
