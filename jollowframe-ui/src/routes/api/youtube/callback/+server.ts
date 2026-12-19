import { redirect, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { exchangeCodeAndSave } from '$lib/server/youtube';

export const GET: RequestHandler = async ({ url }) => {
  const code = url.searchParams.get('code');
  const channelId = url.searchParams.get('state');
  const oauthErr = url.searchParams.get('error');

  if (oauthErr) {
    throw error(400, { code: 400, message: `Google OAuth error: ${oauthErr}` });
  }
  if (!code || !channelId) {
    throw error(400, { code: 400, message: 'Missing OAuth code or channel state' });
  }

  await exchangeCodeAndSave(code, channelId, url.origin);
  throw redirect(302, `/channel/${channelId}?yt=connected`);
};
