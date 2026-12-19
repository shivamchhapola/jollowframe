import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { runGitSync } from '$lib/server/git';

export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = await request.json().catch(() => ({}));
		const action = body?.action;
		if (action !== 'pull' && action !== 'push' && action !== 'commit_push') {
			return json({ ok: false, error: 'Invalid sync action.' }, { status: 400 });
		}
		const message = typeof body?.message === 'string' ? body.message.slice(0, 200) : undefined;
		const result = await runGitSync(action, message);
		return json(result, { status: result.ok ? 200 : 409 });
	} catch (err) {
		console.error('Error running git sync:', err);
		return json({ ok: false, message: 'Git sync failed unexpectedly.' }, { status: 500 });
	}
};
