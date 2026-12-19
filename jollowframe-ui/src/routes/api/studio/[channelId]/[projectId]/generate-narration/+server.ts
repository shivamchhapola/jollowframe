import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { generateNarrationStage } from '$lib/server/production';
import type { ProductionDocument } from '$lib/types/production';

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		const body = await request.json();
		const doc = body?.doc as ProductionDocument | undefined;
		if (!doc || !doc.brief) {
			return json({ ok: false, error: 'Missing production document.' }, { status: 400 });
		}
		const scope =
			body?.scope === 'hooks' || body?.scope === 'ending' ? body.scope : 'full';
		const model = typeof body?.model === 'string' ? body.model : undefined;
		const extraPrompt =
			typeof body?.extraPrompt === 'string' ? body.extraPrompt.trim().slice(0, 800) : undefined;
		const res = await generateNarrationStage(params.channelId, params.projectId, {
			doc,
			scope,
			model,
			extraPrompt
		});
		return json(res, { status: res.ok ? 200 : 400 });
	} catch (err) {
		console.error('Error generating narration:', err);
		return json({ ok: false, error: 'Narration generation failed.' }, { status: 500 });
	}
};
