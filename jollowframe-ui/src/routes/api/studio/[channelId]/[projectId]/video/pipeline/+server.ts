import { json } from '@sveltejs/kit';
import fs from 'fs-extra';
import type { RequestHandler } from './$types';
import {
	getVisualPipelinePaths,
	runVisualPipeline,
} from '$lib/server/visual/orchestrator';

export const GET: RequestHandler = async ({ params }) => {
	const paths = getVisualPipelinePaths(params.channelId, params.projectId);
	if (!paths) {
		return json({ ok: false, error: 'Invalid channelId or projectId.' }, { status: 400 });
	}
	const [factGate, blueprint, state, attribution] = await Promise.all([
		fs.readJson(paths.factGateJson).catch(() => null),
		fs.readJson(paths.blueprintJson).catch(() => null),
		fs.readJson(paths.stateJson).catch(() => null),
		fs.readJson(paths.attributionJson).catch(() => null),
	]);
	return json({ ok: true, factGate, blueprint, state, attribution });
};

export const POST: RequestHandler = async ({ params, request }) => {
	const body = await request.json().catch(() => ({}));
	try {
		const result = await runVisualPipeline({
			channelId: params.channelId,
			projectId: params.projectId,
			skipAssetNetwork: Boolean(body?.skipAssetNetwork),
			forceRegenerateBlueprint: Boolean(body?.forceRegenerateBlueprint),
			retryShotIds: Array.isArray(body?.retryShotIds) ? body.retryShotIds : undefined,
			config: {
				allowUnverifiedClaims: Boolean(body?.allowUnverifiedClaims),
			},
		});
		const status = result.blockedByFactGate ? 422 : result.ok ? 200 : 500;
		return json(result, { status });
	} catch (err) {
		return json(
			{ ok: false, error: err instanceof Error ? err.message : 'Pipeline failed.' },
			{ status: 500 },
		);
	}
};
