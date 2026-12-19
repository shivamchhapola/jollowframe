import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isGatewayId, stopGatewayServer } from '$lib/server/gateways';

export const POST: RequestHandler = async ({ params }) => {
	if (!isGatewayId(params.id)) {
		return json({ ok: false, error: 'Unknown gateway.' }, { status: 404 });
	}
	const result = await stopGatewayServer(params.id);
	return json(result, { status: result.ok ? 200 : 400 });
};
