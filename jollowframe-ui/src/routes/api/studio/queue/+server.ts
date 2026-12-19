import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createNewStudioProject, getStudioQueue } from '$lib/server/production';

export const GET: RequestHandler = async () => {
	try {
		const items = await getStudioQueue();
		return json({ items });
	} catch (err) {
		console.error('Error loading studio queue:', err);
		return json({ error: 'Failed to load studio queue.' }, { status: 500 });
	}
};

export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = await request.json();
		const channelId = String(body?.channelId || '').trim();
		const result = await createNewStudioProject(channelId, {
			title: String(body?.title || ''),
			subject: body?.subject ? String(body.subject) : '',
			angle: body?.angle ? String(body.angle) : '',
			targetDurationSec: body?.targetDurationSec,
			hasHumor: body?.hasHumor,
			storyId: body?.storyId ? String(body.storyId) : null
		});
		if (!result.ok) {
			return json(result, { status: 400 });
		}
		return json(result, { status: 201 });
	} catch (err) {
		console.error('Error creating studio project:', err);
		return json({ ok: false, error: 'Failed to create project.' }, { status: 500 });
	}
};
