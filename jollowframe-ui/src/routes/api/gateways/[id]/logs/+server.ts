import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getGatewayLogs, isGatewayId } from '$lib/server/gateways';

export const GET: RequestHandler = async ({ params, url }) => {
	if (!isGatewayId(params.id)) {
		return json({ error: 'Unknown gateway.' }, { status: 404 });
	}
	const since = Number(url.searchParams.get('since')) || 0;
	return json(getGatewayLogs(params.id, since));
};
