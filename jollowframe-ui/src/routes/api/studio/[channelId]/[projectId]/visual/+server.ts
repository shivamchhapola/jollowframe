import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { runVisualPipeline } from '$lib/server/visual/orchestrator';

export const POST: RequestHandler = async ({ params, request }) => {
  const body = await request.json().catch(() => ({}));
  try {
    const result = await runVisualPipeline({
      channelId: params.channelId,
      projectId: params.projectId,
      forceRegenerateBlueprint: Boolean(body?.forceBlueprint),
      config: {
        allowUnverifiedClaims: Boolean(body?.overrideFactGate || body?.forceFactGate),
      },
    });
    const mp4Name = result.finalOutputPath ? result.finalOutputPath.split(/\\|\//).pop() : null;
    return json({
      ...result,
      ok: result.ok,
      finalOutput: result.finalOutputPath,
      finalOutputUrl: mp4Name
        ? `/static/channels/${encodeURIComponent(params.channelId)}/projects/${encodeURIComponent(params.projectId)}/visual-pipeline/${encodeURIComponent(mp4Name)}`
        : null,
    }, { status: result.ok ? 200 : 422 });
  } catch (err) {
    console.error('[visual] Pipeline failed:', err);
    return json(
      { ok: false, error: err instanceof Error ? err.message : 'Visual pipeline failed.' },
      { status: 500 },
    );
  }
};
