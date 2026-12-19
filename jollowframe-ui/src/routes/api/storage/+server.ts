import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { scanStorage } from '$lib/server/storage';

export const GET: RequestHandler = async ({ url }) => {
	try {
		const rawDays = url.searchParams.get('days');
		const days = rawDays === null ? 30 : Number(rawDays);
		const report = await scanStorage(Number.isFinite(days) ? days : 30);
		return json(report);
	} catch (err) {
		console.error('Error scanning storage:', err);
		return json({ error: 'Failed to scan channel storage.' }, { status: 500 });
	}
};
