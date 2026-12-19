import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAllGatewaysStatus } from '$lib/server/gateways';

export const GET: RequestHandler = async () => {
	try {
		const data = await getAllGatewaysStatus();
		return json(data);
	} catch (err) {
		console.error('Error getting gateways status:', err);
		return json({ error: 'Failed to load AI gateways status.' }, { status: 500 });
	}
};
