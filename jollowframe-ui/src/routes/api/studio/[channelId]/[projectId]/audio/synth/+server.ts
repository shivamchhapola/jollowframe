import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { synthesizeLines } from '$lib/server/audio';
import type { ProductionDocument, TtsEngineId } from '$lib/types/production';

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		const body = await request.json();
		const doc = body?.doc as ProductionDocument | undefined;
		if (!doc || !doc.narration) {
			return json({ ok: false, error: 'Missing production document.' }, { status: 400 });
		}
		const engineOverride: TtsEngineId | undefined =
			body?.engineOverride === 'gemini-tts' ||
			body?.engineOverride === 'qwen3-tts' ||
			body?.engineOverride === 'kokoro-onnx' ||
			body?.engineOverride === 'edge-tts'
				? body.engineOverride
				: undefined;
		const res = await synthesizeLines(params.channelId, params.projectId, {
			doc,
			lineIds: Array.isArray(body?.lineIds) ? body.lineIds.map(String) : undefined,
			onlyMissingOrStale: Boolean(body?.onlyMissingOrStale),
			engineOverride,
			voiceOverride: typeof body?.voiceOverride === 'string' && body.voiceOverride.trim() ? body.voiceOverride.trim() : undefined,
			alignWords: body?.alignWords !== false
		});
		return json(res, { status: res.ok ? 200 : 400 });
	} catch (err) {
		console.error('Error synthesizing audio:', err);
		return json({ ok: false, error: err instanceof Error ? err.message : 'Audio synthesis failed.' }, { status: 500 });
	}
};
