import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { uploadProjectVideo } from '$lib/server/youtube';

export const POST: RequestHandler = async ({ params, request }) => {
  const { channelId, projectId } = params;
  const body = await request.json().catch(() => ({}));

  try {
    const result = await uploadProjectVideo(channelId, projectId, body);
    return json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'YouTube upload failed';
    return json({ ok: false, error: message }, { status: 400 });
  }
};
