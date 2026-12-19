import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { generateIdeas } from '$lib/server/ideas';

export const POST: RequestHandler = async ({ params, request }) => {
	const body = await request.json().catch(() => ({}));
	const result = await generateIdeas(params.channelId, {
		count: typeof body?.count === 'number' ? body.count : Number(body?.count) || 5,
		mode: body?.mode,
		storyId: typeof body?.storyId === 'string' ? body.storyId : null,
		winningVote: typeof body?.winningVote === 'string' ? body.winningVote : '',
		focusTopic: typeof body?.focusTopic === 'string' ? body.focusTopic : '',
		model: typeof body?.model === 'string' ? body.model : 'auto',
		useWebResearch: Boolean(body?.useWebResearch)
	});
	return json(result, { status: result.ok ? 200 : 400 });
};
