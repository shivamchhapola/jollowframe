import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { checkHealth, readConfig } from '$lib/server/freellmapi';

export const POST: RequestHandler = async () => {
	const config = await readConfig();
	const health = await checkHealth(config.baseUrl, config.apiKey, true);
	return json({
		ok: health.reachable && !health.needsKey,
		baseUrl: config.baseUrl,
		health
	});
};
