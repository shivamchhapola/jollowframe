import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { generateAvBlueprintStage } from '$lib/server/production';
import type { ProductionDocument } from '$lib/types/production';

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		const body = await request.json();
		const doc = body?.doc as ProductionDocument | undefined;
		if (!doc || !doc.narration) {
			return json({ ok: false, error: 'Missing production document.' }, { status: 400 });
		}
		const model = typeof body?.model === 'string' ? body.model : undefined;
		const res = await generateAvBlueprintStage(params.channelId, params.projectId, {
			doc,
			model
		});
		return json(res, { status: res.ok ? 200 : 400 });
	} catch (err) {
		console.error('Error generating AV blueprint:', err);
		return json({ ok: false, error: 'AV Blueprint generation failed.' }, { status: 500 });
	}
};
