import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	DEFAULT_START_COMMAND,
	getFreeLlmStatus,
	portFromBaseUrl,
	readConfig,
	validateFreeLlmApiDir,
	writeConfig
} from '$lib/server/freellmapi';

export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = await request.json().catch(() => ({}));
		const existing = await readConfig();

		const dir = typeof body?.dir === 'string' ? body.dir.trim() : existing.dir;
		const validation = await validateFreeLlmApiDir(dir);

		// Base URL is the single source of truth; auto-populate from detected .env only when blank
		const rawBaseUrl = typeof body?.baseUrl === 'string' ? body.baseUrl.trim() : '';
		const baseUrl = rawBaseUrl
			? rawBaseUrl.replace(/\/+$/, '')
			: validation.detectedPort
				? `http://127.0.0.1:${validation.detectedPort}/v1`
				: existing.baseUrl;
		const port = portFromBaseUrl(baseUrl, validation.detectedPort || 3001);

		const rawCmd =
			typeof body?.startCommand === 'string'
				? body.startCommand.replace(/[\r\n]+/g, ' ').trim()
				: existing.startCommand;
		const startCommand = rawCmd || DEFAULT_START_COMMAND;

		const autoStart = typeof body?.autoStart === 'boolean' ? body.autoStart : existing.autoStart;

		let apiKey = existing.apiKey;
		if (body?.clearApiKey === true) {
			apiKey = '';
		} else if (typeof body?.apiKey === 'string' && body.apiKey.trim().length > 0) {
			apiKey = body.apiKey.trim();
		}

		await writeConfig({ dir, baseUrl, port, startCommand, autoStart, apiKey });
		const status = await getFreeLlmStatus();
		return json({ ok: true, status });
	} catch (err) {
		console.error('Error saving FreeLLMAPI config:', err);
		return json({ ok: false, error: 'Failed to save FreeLLMAPI configuration.' }, { status: 500 });
	}
};
