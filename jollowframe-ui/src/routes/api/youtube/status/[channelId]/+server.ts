import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getChannelAuthStatus } from '$lib/server/youtube';

export const GET: RequestHandler = async ({ params }) => {
  const status = await getChannelAuthStatus(params.channelId);
  return json(status);
};
