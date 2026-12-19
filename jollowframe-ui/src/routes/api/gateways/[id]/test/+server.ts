import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	GATEWAY_META,
	checkGatewayHealth,
	isGatewayId,
	readGatewaysStore
} from '$lib/server/gateways';

export const POST: RequestHandler = async ({ params }) => {
	if (!isGatewayId(params.id)) {
		return json({ ok: false, error: 'Unknown gateway.' }, { status: 404 });
	}
	const store = await readGatewaysStore();
	const cfg = store.gateways[params.id];
	const health = await checkGatewayHealth(cfg.baseUrl, cfg.apiKey, true, GATEWAY_META[params.id].label);
	return json({
		ok: Boolean(health.reachable && !health.needsKey && (!health.status || health.status < 400)),
		baseUrl: cfg.baseUrl,
		health
	});
};
