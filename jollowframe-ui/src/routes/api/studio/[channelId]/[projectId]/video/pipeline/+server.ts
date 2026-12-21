import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { runVisualPipeline } from "$lib/server/visual/orchestrator";
import { getVisualPipelineStatus } from "$lib/server/visual/status";

export const GET: RequestHandler = async ({ params }) => {
  const status = await getVisualPipelineStatus(
    params.channelId,
    params.projectId,
  );
  return json(status, { status: status.ok ? 200 : 400 });
};

export const POST: RequestHandler = async ({ params, request }) => {
  const body = await request.json().catch(() => ({}));
  try {
    const result = await runVisualPipeline({
      channelId: params.channelId,
      projectId: params.projectId,
      skipAssetNetwork: Boolean(body?.skipAssetNetwork),
      forceRegenerateBlueprint: Boolean(body?.forceRegenerateBlueprint),
      retryShotIds: Array.isArray(body?.retryShotIds)
        ? body.retryShotIds
        : undefined,
      config: {
        allowUnverifiedClaims: false,
      },
    });
    const status = result.blockedByFactGate ? 422 : result.ok ? 200 : 500;
    return json(result, { status });
  } catch (err) {
    return json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Pipeline failed.",
      },
      { status: 500 },
    );
  }
};
