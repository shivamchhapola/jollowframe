import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { formatLabel, getChannelIdeaContext, readIdeas } from '$lib/server/ideas';
import { checkHealth, readConfig } from '$lib/server/freellmapi';

export const GET: RequestHandler = async ({ params }) => {
	try {
		const ctx = await getChannelIdeaContext(params.channelId);
		if (!ctx) {
			return json({ error: 'Channel not found.' }, { status: 404 });
		}

		const [ideas, config] = await Promise.all([readIdeas(params.channelId), readConfig()]);
		const health = await checkHealth(config.baseUrl, config.apiKey, true);

		return json({
			channel: {
				id: ctx.channelId,
				name: ctx.name,
				description: ctx.description,
				format: ctx.format,
				formatLabel: formatLabel(ctx.format),
				allowedStyles: ctx.allowedStyles,
				narratorTone: ctx.narratorTone,
				existingCount: ctx.existingTitles.length,
				stories: ctx.stories
			},
			ideas,
			gateway: {
				reachable: health.reachable,
				needsKey: Boolean(health.needsKey),
				ready: health.reachable && !health.needsKey,
				models: health.models || [],
				error: health.error
			}
		});
	} catch (err) {
		console.error('Error loading ideas:', err);
		return json({ error: 'Failed to load channel ideas.' }, { status: 500 });
	}
};
