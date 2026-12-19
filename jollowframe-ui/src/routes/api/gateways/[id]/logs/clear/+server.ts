import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { clearGatewayLogs, isGatewayId } from '$lib/server/gateways';

export const POST: RequestHandler = async ({ params }) => {
	if (!isGatewayId(params.id)) {
		return json({ ok: false, error: 'Unknown gateway.' }, { status: 404 });
	}
	return json(clearGatewayLogs(params.id));
};
