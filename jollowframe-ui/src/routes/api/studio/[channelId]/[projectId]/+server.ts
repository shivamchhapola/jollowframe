import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { loadOrCreateProductionDoc, saveProductionDoc } from '$lib/server/production';
import { checkGatewayHealth, getActiveGatewayConfig } from '$lib/server/gateways';
import type { ProductionDocument } from '$lib/types/production';

export const GET: RequestHandler = async ({ params }) => {
	try {
		const [loaded, config] = await Promise.all([
			loadOrCreateProductionDoc(params.channelId, params.projectId),
			getActiveGatewayConfig()
		]);
		if (!loaded) {
			return json({ error: 'Project not found.' }, { status: 404 });
		}
		const health = await checkGatewayHealth(config.baseUrl, config.apiKey, true, config.label);
		return json({
			...loaded,
			gateway: {
				id: config.id,
				label: config.label,
				reachable: health.reachable,
				needsKey: Boolean(health.needsKey),
				ready: health.reachable && !health.needsKey,
				models: health.models || [],
				error: health.error
			}
		});
	} catch (err) {
		console.error('Error loading studio project:', err);
		return json({ error: 'Failed to load studio project.' }, { status: 500 });
	}
};

export const PUT: RequestHandler = async ({ params, request }) => {
	try {
		const body = await request.json();
		const doc = body?.doc as ProductionDocument | undefined;
		if (!doc || typeof doc !== 'object' || !doc.brief || !doc.narration || !doc.avBlueprint) {
			return json({ ok: false, error: 'Invalid production document payload.' }, { status: 400 });
		}
		const res = await saveProductionDoc(params.channelId, params.projectId, doc);
		if (!res.ok) {
			return json(res, { status: 400 });
		}
		return json(res);
	} catch (err) {
		console.error('Error saving studio project:', err);
		return json({ ok: false, error: 'Failed to save production document.' }, { status: 500 });
	}
};
