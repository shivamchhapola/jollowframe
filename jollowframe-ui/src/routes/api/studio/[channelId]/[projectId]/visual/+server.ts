import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { runVisualPipeline } from '$lib/server/visual/pipeline';

export const POST: RequestHandler = async ({ params, request }) => {
  const body = await request.json().catch(() => ({}));
  try {
    const result = await runVisualPipeline(params.channelId, params.projectId, {
      forceFactGate: Boolean(body?.forceFactGate),
    });
    return json(result, { status: result.ok ? 200 : 422 });
  } catch (err) {
    console.error('[visual] Pipeline failed:', err);
    return json(
      { ok: false, error: err instanceof Error ? err.message : 'Visual pipeline failed.' },
      { status: 500 },
    );
  }
};
