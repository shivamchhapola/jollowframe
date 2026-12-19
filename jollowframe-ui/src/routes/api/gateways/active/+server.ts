import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAllGatewaysStatus, isGatewayId, setActiveGateway } from '$lib/server/gateways';

export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = await request.json().catch(() => ({}));
		const id = body?.activeGateway;
		if (!isGatewayId(id)) {
			return json({ ok: false, error: 'Invalid gateway id. Expected "omniroute" or "freellmapi".' }, { status: 400 });
		}
		await setActiveGateway(id);
		const data = await getAllGatewaysStatus();
		return json({ ok: true, ...data });
	} catch (err) {
		console.error('Error switching active gateway:', err);
		return json({ ok: false, error: 'Failed to switch active gateway.' }, { status: 500 });
	}
};
