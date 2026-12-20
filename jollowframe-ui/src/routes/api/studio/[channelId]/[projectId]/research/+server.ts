import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { searchWebViaGateway } from '$lib/server/research';

export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = await request.json();
		const query = String(body?.query || '').trim();
		const maxResults = Number(body?.maxResults) || 5;
		const provider = typeof body?.provider === 'string' ? body.provider.trim() : undefined;
		const res = await searchWebViaGateway(query, maxResults, provider ? { provider } : {});
		return json(res, { status: res.ok ? 200 : 400 });
	} catch (err) {
		console.error('Error running web research:', err);
		return json({ ok: false, error: 'Web research request failed.' }, { status: 500 });
	}
};
