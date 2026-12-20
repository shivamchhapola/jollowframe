import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { generatePublishMetadata } from '$lib/server/publish';

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		const body = await request.json().catch(() => ({}));
		const model = typeof body?.model === 'string' && body.model !== 'auto' ? body.model : undefined;
		const extraPrompt =
			typeof body?.extraPrompt === 'string' ? body.extraPrompt.trim().slice(0, 400) : undefined;
		const mode = body?.mode === 'local' ? 'local' : 'ai';
		const res = await generatePublishMetadata(params.channelId, params.projectId, {
			model,
			extraPrompt,
			mode
		});
		return json(res, { status: res.ok ? 200 : 400 });
	} catch (err) {
		console.error('Error generating publish metadata:', err);
		return json(
			{ ok: false, error: err instanceof Error ? err.message : 'Metadata generation failed.' },
			{ status: 500 }
		);
	}
};
