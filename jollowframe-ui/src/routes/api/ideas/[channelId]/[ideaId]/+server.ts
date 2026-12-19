import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { readIdeas, writeIdeas, type IdeaStatus } from '$lib/server/ideas';

const ALLOWED_STATUSES = new Set<IdeaStatus>(['backlog', 'approved', 'dismissed', 'promoted']);

export const PATCH: RequestHandler = async ({ params, request }) => {
	const body = await request.json().catch(() => ({}));
	const ideas = await readIdeas(params.channelId);
	const idx = ideas.findIndex((i) => i.id === params.ideaId);
	if (idx === -1) {
		return json({ ok: false, error: 'Idea not found.' }, { status: 404 });
	}

	const next = { ...ideas[idx] };
	if (typeof body?.status === 'string' && ALLOWED_STATUSES.has(body.status as IdeaStatus)) {
		next.status = body.status as IdeaStatus;
	}
	if (typeof body?.title === 'string' && body.title.trim()) next.title = body.title.trim();
	if (typeof body?.hook === 'string') next.hook = body.hook.trim();
	if (typeof body?.premise === 'string') next.premise = body.premise.trim();

	ideas[idx] = next;
	await writeIdeas(params.channelId, ideas);
	return json({ ok: true, idea: next, ideas });
};

export const DELETE: RequestHandler = async ({ params }) => {
	const ideas = await readIdeas(params.channelId);
	const next = ideas.filter((i) => i.id !== params.ideaId);
	if (next.length === ideas.length) {
		return json({ ok: false, error: 'Idea not found.' }, { status: 404 });
	}
	await writeIdeas(params.channelId, next);
	return json({ ok: true, ideas: next });
};
