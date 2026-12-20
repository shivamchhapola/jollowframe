import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { composeVideo, getVideoStatus } from '$lib/server/video';
import type { ProductionDocument } from '$lib/types/production';

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		const body = await request.json().catch(() => ({}));
		const doc = body?.doc && typeof body.doc === 'object' ? (body.doc as ProductionDocument) : undefined;
		const result = await composeVideo(params.channelId, params.projectId, {
			doc,
			model: typeof body?.model === 'string' ? body.model : undefined,
			extraPrompt: typeof body?.extraPrompt === 'string' ? body.extraPrompt : undefined
		});
		const status = await getVideoStatus(params.channelId, params.projectId);
		return json({ ...result, status }, { status: result.composed ? 200 : 400 });
	} catch (err) {
		console.error('Error composing video HTML:', err);
		return json(
			{ ok: false, composed: false, error: err instanceof Error ? err.message : 'Composition authoring failed.' },
			{ status: 500 }
		);
	}
};
