import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { runVisualPipeline } from "$lib/server/visual/orchestrator";
import { getVisualPipelineStatus } from "$lib/server/visual/status";

export const POST: RequestHandler = async ({ params, request }) => {
  const body = await request.json().catch(() => ({}));
  try {
    const result = await runVisualPipeline({
      channelId: params.channelId,
      projectId: params.projectId,
      skipAssetNetwork: Boolean(body?.skipAssetNetwork),
      forceRegenerateBlueprint: Boolean(body?.forceBlueprint),
      config: {
        allowUnverifiedClaims: false,
      },
    });
    const status = await getVisualPipelineStatus(params.channelId, params.projectId);
    const mp4Name = result.finalOutputPath
      ? result.finalOutputPath.split(/\\|\//).pop()
      : status.finalOutput.fileName;
    return json(
      {
        ...result,
        ...status,
        ok: result.ok,
        factGate: result.factGate || status.factGate,
        blueprint: result.blueprint || status.blueprint,
        state: result.state || status.state,
        attribution: result.attribution || status.attribution,
        finalOutput: result.finalOutputPath,
        finalOutputUrl:
          status.finalOutputUrl ||
          (mp4Name
            ? `/static/channels/${encodeURIComponent(params.channelId)}/projects/${encodeURIComponent(params.projectId)}/visual-pipeline/${encodeURIComponent(mp4Name)}`
            : null),
      },
      { status: result.ok ? 200 : 422 },
    );
  } catch (err) {
    console.error("[visual] Pipeline failed:", err);
    return json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Visual pipeline failed.",
      },
      { status: 500 },
    );
  }
};
