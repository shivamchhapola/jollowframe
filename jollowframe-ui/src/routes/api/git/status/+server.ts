import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getGitStatus } from '$lib/server/git';

export const GET: RequestHandler = async () => {
	try {
		const status = await getGitStatus();
		return json(status);
	} catch (err) {
		console.error('Error reading git status:', err);
		return json({ error: 'Failed to read Git status.' }, { status: 500 });
	}
};
