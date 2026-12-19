import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { GATEWAY_META, browseForFolder, isGatewayId, validateGatewayDir } from '$lib/server/gateways';

export const POST: RequestHandler = async ({ params }) => {
	if (!isGatewayId(params.id)) {
		return json({ cancelled: true, error: 'Unknown gateway.' }, { status: 404 });
	}
	const result = await browseForFolder(`${GATEWAY_META[params.id].label} folder`);
	if (result.cancelled || !result.path) {
		return json(result);
	}
	const validation = await validateGatewayDir(params.id, result.path);
	return json({ ...result, validation });
};
