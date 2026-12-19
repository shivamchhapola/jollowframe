import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { setProjectThumbnail } from '$lib/server/youtube';

export const POST: RequestHandler = async ({ params }) => {
  const { channelId, projectId } = params;
  try {
    const result = await setProjectThumbnail(channelId, projectId);
    return json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Thumbnail upload failed';
    return json({ ok: false, error: message }, { status: 400 });
  }
};
