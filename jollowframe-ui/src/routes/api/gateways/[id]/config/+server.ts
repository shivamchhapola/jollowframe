import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	getGatewayStatus,
	isGatewayId,
	readGatewaysStore,
	updateGatewayConfig
} from '$lib/server/gateways';

export const POST: RequestHandler = async ({ params, request }) => {
	if (!isGatewayId(params.id)) {
		return json({ ok: false, error: 'Unknown gateway.' }, { status: 404 });
	}
	try {
		const body = await request.json().catch(() => ({}));
		await updateGatewayConfig(params.id, {
			dir: typeof body?.dir === 'string' ? body.dir : undefined,
			baseUrl: typeof body?.baseUrl === 'string' ? body.baseUrl : undefined,
			startCommand: typeof body?.startCommand === 'string' ? body.startCommand : undefined,
			autoStart: typeof body?.autoStart === 'boolean' ? body.autoStart : undefined,
			apiKey: typeof body?.apiKey === 'string' ? body.apiKey : undefined,
			clearApiKey: body?.clearApiKey === true
		});
		const [status, store] = await Promise.all([getGatewayStatus(params.id), readGatewaysStore()]);
		return json({ ok: true, activeGateway: store.activeGateway, status });
	} catch (err) {
		console.error(`Error saving ${params.id} config:`, err);
		return json({ ok: false, error: 'Failed to save gateway configuration.' }, { status: 500 });
	}
};
