import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { syncProjectWithYouTube } from '$lib/server/youtube';

export const POST: RequestHandler = async ({ params }) => {
  const { channelId, projectId } = params;
  try {
    const result = await syncProjectWithYouTube(channelId, projectId);
    return json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Sync failed';
    return json({ ok: false, error: message }, { status: 400 });
  }
};
