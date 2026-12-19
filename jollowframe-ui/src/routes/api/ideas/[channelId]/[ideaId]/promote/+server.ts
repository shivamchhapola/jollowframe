import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { promoteIdea } from '$lib/server/ideas';

export const POST: RequestHandler = async ({ params }) => {
	const result = await promoteIdea(params.channelId, params.ideaId);
	return json(result, { status: result.ok ? 200 : 400 });
};
