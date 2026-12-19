import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { syncChannelWithYouTube } from '$lib/server/youtube';

export const POST: RequestHandler = async ({ params, request }) => {
  const body = await request.json().catch(() => ({}));
  try {
    const rawIds = Array.isArray(body?.projectIds) ? body.projectIds : undefined;
    const projectIds = rawIds
      ? rawIds.filter((x: unknown): x is string => typeof x === 'string' && x.length > 0).slice(0, 50)
      : undefined;
    const limit = typeof body?.limit === 'number' ? Math.max(1, Math.min(50, Math.floor(body.limit))) : undefined;
    const result = await syncChannelWithYouTube(params.channelId, {
      projectIds,
      limit
    });
    return json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Sync failed';
    return json({ ok: false, error: message }, { status: 400 });
  }
};
