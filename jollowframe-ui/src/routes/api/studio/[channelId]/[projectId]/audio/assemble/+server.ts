import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { assembleProjectAudio } from '$lib/server/audio';
import type { ProductionDocument } from '$lib/types/production';

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		const body = await request.json();
		const doc = body?.doc as ProductionDocument | undefined;
		if (!doc || !doc.narration) {
			return json({ ok: false, error: 'Missing production document.' }, { status: 400 });
		}
		const res = await assembleProjectAudio(params.channelId, params.projectId, {
			doc,
			includeMusic: body?.includeMusic !== false,
			includeSfx: body?.includeSfx !== false,
			markAudioReady: body?.markAudioReady !== false
		});
		return json(res, { status: res.ok ? 200 : 400 });
	} catch (err) {
		console.error('Error assembling master audio:', err);
		return json({ ok: false, error: err instanceof Error ? err.message : 'Audio assembly failed.' }, { status: 500 });
	}
};
