import crypto from "node:crypto";
import path from "node:path";
import fs from "fs-extra";
import { CHANNELS_DIR, isValidId, resolveSafeChild } from "../paths.ts";
import type {
  ProductionDocument,
  TimelineManifest,
} from "../../types/production";
import { evaluateFactualGate } from "./fact-gate.ts";
import { generateVisualBlueprint, hashTimeline } from "./blueprint-generator.ts";
import {
  applyDirectorPlanToBlueprint,
  generateDirectorPlan,
} from "./director.ts";
import { VisionVerifier } from "./assets/verify.ts";
import { computeRealMediaPct, validateVisualBlueprint } from "./schema.ts";
import { AssetCache } from "./assets/cache.ts";
import { DEFAULT_LICENSE_POLICY } from "./assets/licensing.ts";
import {
  buildAssetAttributionManifest,
  resolveAssetsForShot,
} from "./assets/index.ts";
import type { AssetProvider } from "./assets/providers/wikimedia.ts";
import {
  composeFinalVideo,
  extractVideoStill,
  generateSrtFromWords,
  probeVideo,
  renderShotWithFfmpeg,
  validateAudioVideoSync,
} from "./renderers/ffmpeg.ts";
import { renderShotWithDesignedScene } from "./renderers/scene.ts";
import { renderShotWithManim } from "./renderers/manim.ts";
import type {
  AssetAttributionManifest,
  DirectorPlan,
  FactualGateReport,
  PipelineStageName,
  PipelineState,
  ProjectBundle,
  ShotRenderRecord,
  VisualBlueprint,
  VisualPipelineConfig,
  VisualRenderer,
  VisualShot,
} from "./types";

export const DEFAULT_VISUAL_PIPELINE_CONFIG: VisualPipelineConfig = {
  width: 1080,
  height: 1920,
  fps: 30,
  realMediaTargetPct: 45,
  maxShotRetries: 2,
  // Includes vision verification calls (~4.4k tokens per candidate image) plus
  // the director plan (~4.5k). Typical 30s video with one photo scene ≈ 9k.
  tokenBudget: 15000,
  useLlmPlanning: true,
  allowUnverifiedClaims: false,
  licensePolicy: DEFAULT_LICENSE_POLICY,
  pexelsApiKey: process.env.PEXELS_API_KEY,
};

export type ShotRendererFn = (
  shot: VisualShot,
  outputPath: string,
  workDir: string,
  opts: { width: number; height: number; fps: number },
) => Promise<{ ok: boolean; rendererUsed: VisualRenderer; error?: string }>;

export interface RunVisualPipelineOptions {
  channelId: string;
  projectId: string;
  config?: Partial<VisualPipelineConfig>;
  providers?: AssetProvider[];
  skipAssetNetwork?: boolean;
  customShotRenderer?: ShotRendererFn;
  retryShotIds?: string[];
  forceRegenerateBlueprint?: boolean;
  log?: (message: string) => void;
}

export interface RunVisualPipelineResult {
  ok: boolean;
  blockedByFactGate: boolean;
  stageFailed: PipelineStageName | null;
  error: string | null;
  factGate: FactualGateReport;
  blueprint: VisualBlueprint | null;
  state: PipelineState;
  attribution: AssetAttributionManifest | null;
  finalOutputPath: string | null;
  audioVideoSync: { ok: boolean; driftSec: number; reason: string } | null;
  captionsSrtPath: string | null;
  logs: string[];
}

export function getVisualPipelinePaths(channelId: string, projectId: string) {
  if (!isValidId(channelId) || !isValidId(projectId)) return null;
  const channelDir = resolveSafeChild(CHANNELS_DIR, channelId);
  if (!channelDir) return null;
  const projectDir = resolveSafeChild(channelDir, "projects", projectId);
  if (!projectDir) return null;
  const pipelineDir = path.join(projectDir, "visual-pipeline");
  const shotsDir = path.join(pipelineDir, "shots");
  const stillsDir = path.join(pipelineDir, "stills");
  const workDir = path.join(pipelineDir, "work");
  const cacheDir = path.join(channelDir, ".asset-cache");

  return {
    channelDir,
    projectDir,
    pipelineDir,
    shotsDir,
    stillsDir,
    workDir,
    cacheDir,
    productionJson: path.join(projectDir, "production.json"),
    timelineJson: path.join(projectDir, "timeline.json"),
    assetsDir: path.join(projectDir, "assets"),
    factGateJson: path.join(pipelineDir, "factual-gate-report.json"),
    blueprintJson: path.join(pipelineDir, "visual-blueprint.json"),
    directorPlanJson: path.join(pipelineDir, "director-plan.json"),
    verifyCacheJson: path.join(pipelineDir, "vision-verification-cache.json"),
    stateJson: path.join(pipelineDir, "visual-pipeline-state.json"),
    attributionJson: path.join(pipelineDir, "asset-attribution.json"),
    captionsSrt: path.join(pipelineDir, "captions.srt"),
    finalOutputMp4: path.join(pipelineDir, `${projectId}-ttrh.mp4`),
  };
}

export async function loadProjectBundle(
  channelId: string,
  projectId: string,
): Promise<ProjectBundle> {
  const paths = getVisualPipelinePaths(channelId, projectId);
  if (!paths) {
    throw new Error(
      `Invalid channelId (${channelId}) or projectId (${projectId}).`,
    );
  }
  if (!(await fs.pathExists(paths.productionJson))) {
    throw new Error(`production.json not found at ${paths.productionJson}`);
  }
  if (!(await fs.pathExists(paths.timelineJson))) {
    throw new Error(`timeline.json not found at ${paths.timelineJson}`);
  }

  const production = (await fs.readJson(
    paths.productionJson,
  )) as ProductionDocument;
  const timeline = (await fs.readJson(paths.timelineJson)) as TimelineManifest;

  const narrationCandidate = path.join(
    paths.projectDir,
    timeline.narrationFile || "assets/narration.mp3",
  );
  const musicCandidate = timeline.musicFile
    ? path.join(paths.projectDir, timeline.musicFile)
    : path.join(paths.assetsDir, "music.mp3");
  const wordsCandidate = path.join(
    paths.projectDir,
    timeline.wordsFile || "assets/words.json",
  );

  const sfxPaths: Record<string, string> = {};
  for (const sfx of timeline.sfx || []) {
    const p = path.join(paths.assetsDir, sfx.fileName);
    if (await fs.pathExists(p)) sfxPaths[sfx.id] = p;
  }

  return {
    projectDir: paths.projectDir,
    production,
    timeline,
    narrationPath: (await fs.pathExists(narrationCandidate))
      ? narrationCandidate
      : null,
    musicPath: (await fs.pathExists(musicCandidate)) ? musicCandidate : null,
    wordsPath: (await fs.pathExists(wordsCandidate)) ? wordsCandidate : null,
    sfxPaths,
  };
}

function hashShotInput(
  shot: VisualShot,
  width: number,
  height: number,
  fps: number,
): string {
  const primaryAsset = shot.selectedAssets[0];
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        shotId: shot.shotId,
        startTime: shot.startTime,
        endTime: shot.endTime,
        templateId: shot.templateId,
        renderer: shot.renderer,
        headline: shot.textOverlay.headline,
        eyebrow: shot.textOverlay.eyebrow,
        chips: shot.director?.chips || [],
        kind: shot.director?.kind || null,
        motif: shot.director?.motif || null,
        sceneRenderer: "designed-scene-v5",
        usesIllustrativeFallback: shot.usesIllustrativeFallback,
        verification: primaryAsset?.verification?.score ?? null,
        assetId: primaryAsset?.id || null,
        assetPath: primaryAsset?.localCachedPath || null,
        width,
        height,
        fps,
      }),
    )
    .digest("hex")
    .slice(0, 16);
}

function markStage(state: PipelineState, stage: PipelineStageName) {
  if (!state.completedStages.includes(stage)) {
    state.completedStages.push(stage);
  }
  state.updatedAt = new Date().toISOString();
}

async function defaultShotRenderer(
  shot: VisualShot,
  outputPath: string,
  workDir: string,
  opts: { width: number; height: number; fps: number },
): Promise<{ ok: boolean; rendererUsed: VisualRenderer; error?: string }> {
  if (shot.renderer === "manim") {
    const res = await renderShotWithManim(shot, outputPath, workDir, opts);
    if (res.ok) return { ok: true, rendererUsed: "manim" };
    // Graceful fallback to FFmpeg editorial/diagram card when Manim is absent or fails
    const fallback = await renderShotWithFfmpeg(shot, outputPath, opts);
    return {
      ok: fallback.ok,
      rendererUsed: "ffmpeg",
      error: fallback.ok
        ? undefined
        : `Manim failed (${res.error}); FFmpeg fallback failed (${fallback.error})`,
    };
  }

  if (shot.renderer === "givemotion") {
    const res = await renderShotWithDesignedScene(
      shot,
      outputPath,
      workDir,
      opts,
    );
    if (res.ok) return { ok: true, rendererUsed: "givemotion" };
    const fallback = await renderShotWithFfmpeg(shot, outputPath, opts);
    return {
      ok: fallback.ok,
      rendererUsed: "ffmpeg",
      error: fallback.ok
        ? undefined
        : `Givemotion failed (${res.error}); FFmpeg fallback failed (${fallback.error})`,
    };
  }

  const res = await renderShotWithFfmpeg(shot, outputPath, opts);
  return { ok: res.ok, rendererUsed: "ffmpeg", error: res.error };
}

/**
 * Run the full headless, resumable Teeny Tiny Rabbit Holes Visual Production Pipeline.
 * Never modifies existing locked narration, research, AV blueprint, or audio files.
 */
export async function runVisualPipeline(
  opts: RunVisualPipelineOptions,
): Promise<RunVisualPipelineResult> {
  const logs: string[] = [];
  const log = (msg: string) => {
    const line = `[${new Date().toISOString()}] ${msg}`;
    logs.push(line);
    opts.log?.(line);
  };

  const paths = getVisualPipelinePaths(opts.channelId, opts.projectId);
  if (!paths) {
    throw new Error(
      `Invalid channelId (${opts.channelId}) or projectId (${opts.projectId}).`,
    );
  }
  await fs.ensureDir(paths.pipelineDir);
  await fs.ensureDir(paths.shotsDir);
  await fs.ensureDir(paths.workDir);

  const config: VisualPipelineConfig = {
    ...DEFAULT_VISUAL_PIPELINE_CONFIG,
    ...opts.config,
    licensePolicy: {
      ...DEFAULT_LICENSE_POLICY,
      ...(opts.config?.licensePolicy || {}),
    },
  };

  // Load existing resumable state if present
  const existingState = (await fs
    .readJson(paths.stateJson)
    .catch(() => null)) as PipelineState | null;
  const state: PipelineState =
    existingState && existingState.version === 1
      ? {
          ...existingState,
          updatedAt: new Date().toISOString(),
          lastError: null,
        }
      : {
          version: 1,
          projectId: opts.projectId,
          channelId: opts.channelId,
          startedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          completedStages: [],
          lastError: null,
          shots: {},
          finalOutputPath: null,
          finalOutputValid: false,
          tokenBudget: config.tokenBudget,
          tokensUsed: 0,
        };

  // Keep the persisted budget in sync with the current config default.
  state.tokenBudget = config.tokenBudget;

  const saveState = async () => {
    state.updatedAt = new Date().toISOString();
    await fs.writeJson(paths.stateJson, state, { spaces: 2 });
  };

  // Stage 1: Load project
  log(`Stage 1/9: Loading project ${opts.channelId}/${opts.projectId}...`);
  const bundle = await loadProjectBundle(opts.channelId, opts.projectId);
  markStage(state, "load_project");
  await saveState();

  // Stage 2: Factual integrity gate (NEVER render unsupported claims as documentary truth)
  log("Stage 2/9: Running factual integrity gate...");
  const factGate = evaluateFactualGate(bundle.production);
  await fs.writeJson(paths.factGateJson, factGate, { spaces: 2 });
  markStage(state, "fact_gate");

  if (!factGate.passed && !config.allowUnverifiedClaims) {
    state.lastError = factGate.summary;
    await saveState();
    log(`BLOCKED: ${factGate.summary}`);
    for (const fc of factGate.flaggedClaims) {
      log(`  - [${fc.status}] ${fc.claim} | Missing: ${fc.missingEvidence}`);
    }
    return {
      ok: false,
      blockedByFactGate: true,
      stageFailed: "fact_gate",
      error: factGate.summary,
      factGate,
      blueprint: null,
      state,
      attribution: null,
      finalOutputPath: null,
      audioVideoSync: null,
      captionsSrtPath: null,
      logs,
    };
  }
  if (!factGate.passed) {
    log(
      `WARNING: factual gate overridden (allowUnverifiedClaims=true) for VISUAL TEST ONLY. ${factGate.summary}`,
    );
    for (const fc of factGate.flaggedClaims) {
      log(`  - [${fc.status}] ${fc.claim}`);
    }
  } else {
    log(
      `Factual gate OK (${factGate.verifiedCount}/${factGate.totalClaims} claims verified).`,
    );
  }

  // Stage 3: Generate or load cached Visual Blueprint
  log("Stage 3/9: Generating / loading Visual Blueprint...");
  const timelineHash = hashTimeline(bundle.timeline);
  let blueprint: VisualBlueprint | null = null;
  let directorPlan: DirectorPlan | null = null;

  if (config.useLlmPlanning) {
    if (
      !opts.forceRegenerateBlueprint &&
      (await fs.pathExists(paths.directorPlanJson))
    ) {
      const cachedPlan = (await fs
        .readJson(paths.directorPlanJson)
        .catch(() => null)) as DirectorPlan | null;
      if (cachedPlan && cachedPlan.basedOnTimelineHash === timelineHash) {
        directorPlan = cachedPlan;
        log(
          `Reusing cached Director plan (${directorPlan.model}, ${directorPlan.shots.length} scenes, ${directorPlan.tokenUsage.reduce((s, u) => s + (u.totalTokens || 0), 0)} tokens).`,
        );
      }
    }
    if (!directorPlan) {
      directorPlan = await generateDirectorPlan(
        bundle.production,
        bundle.timeline,
        { log },
      );
      await fs.writeJson(paths.directorPlanJson, directorPlan, { spaces: 2 });
    }
  }

  const directorMatchesBlueprint = (
    bp: VisualBlueprint,
    plan: DirectorPlan,
  ): boolean => {
    const byScene = new Map(plan.shots.map((s) => [s.sceneId, s] as const));
    return bp.shots.every((shot, i) => {
      const expected =
        byScene.get(shot.sceneId) ||
        plan.shots[Math.min(i, plan.shots.length - 1)];
      if (!expected) return true;
      return JSON.stringify(shot.director) === JSON.stringify(expected);
    });
  };

  if (
    !opts.forceRegenerateBlueprint &&
    (await fs.pathExists(paths.blueprintJson))
  ) {
    const cached = (await fs
      .readJson(paths.blueprintJson)
      .catch(() => null)) as VisualBlueprint | null;
    if (cached && cached.basedOnTimelineHash === timelineHash) {
      const v = validateVisualBlueprint(
        cached,
        bundle.timeline.totalDurationSec,
      );
      const directorOk =
        !directorPlan || directorMatchesBlueprint(cached, directorPlan);
      if (v.valid && directorOk) {
        blueprint = cached;
        log("Reusing cached Visual Blueprint (matches locked timeline hash).");
      } else if (v.valid && !directorOk) {
        log("Cached blueprint is missing/differs from Director plan - rebuilding.");
      }
    }
  }
  if (!blueprint) {
    const base = generateVisualBlueprint(bundle.production, bundle.timeline, {
      width: config.width,
      height: config.height,
      fps: config.fps,
      realMediaTargetPct: config.realMediaTargetPct,
    });
    blueprint = directorPlan
      ? applyDirectorPlanToBlueprint(base, directorPlan)
      : base;
    await fs.writeJson(paths.blueprintJson, blueprint, { spaces: 2 });
    log(
      `Generated Visual Blueprint with ${blueprint.shots.length} shots (${blueprint.totalDurationSec}s)${
        directorPlan
          ? ` via Director plan (${directorPlan.model}${directorPlan.usedFallback ? ", fallback" : ""}): ${blueprint.shots
              .map(
                (s) =>
                  `s${s.sceneId}=${s.director?.kind || s.visualType}/${s.director?.motif || s.templateId}`,
              )
              .join(", ")}`
          : ""
      }.`,
    );
  }
  state.tokensUsed = blueprint.tokenUsage.reduce(
    (sum, u) => sum + (u.totalTokens || 0),
    0,
  );
  markStage(state, "visual_blueprint");
  await saveState();

  // Stage 4 & 5: Asset research + download/cache (with LLM vision verification)
  if (!opts.skipAssetNetwork) {
    log(
      "Stage 4/9: Researching and caching real media assets (vision-verified)...",
    );
    const cache = new AssetCache(config.cacheDir || paths.cacheDir);
    const verifier = new VisionVerifier({
      cachePath: paths.verifyCacheJson,
      log,
    });
    const usedAssetIds = new Set<string>();
    for (const s of blueprint.shots) {
      for (const a of s.selectedAssets) {
        if (a?.id) usedAssetIds.add(a.id);
      }
    }

    for (const shot of blueprint.shots) {
      // Director-decided illustrative scenes never get replaced by stock photos.
      if (shot.director && shot.director.kind !== "photo") {
        shot.selectedAssets = [];
        shot.usesIllustrativeFallback = true;
        shot.isRealMedia = false;
        continue;
      }
      if (!["photo", "footage", "map"].includes(shot.visualType)) continue;
      if (
        shot.selectedAssets.length > 0 &&
        shot.selectedAssets[0].localCachedPath &&
        (await fs.pathExists(shot.selectedAssets[0].localCachedPath))
      ) {
        log(
          `[assets] Shot ${shot.shotId}: reusing cached asset "${shot.selectedAssets[0].title}".`,
        );
        continue;
      }

      const ownIds = new Set(shot.selectedAssets.map((a) => a.id));
      const excludeAssetIds = new Set(
        [...usedAssetIds].filter((id) => !ownIds.has(id)),
      );
      const director = shot.director;
      const narration = shot.narrationText || "";

      const resolved = await resolveAssetsForShot(shot, {
        providers: opts.providers,
        cache,
        policy: config.licensePolicy,
        download: true,
        log,
        useDirectedQueriesOnly: Boolean(director),
        excludeAssetIds,
        minRelevanceScore: director ? 25 : undefined,
        maxVerifyCandidates: 6,
        verify: director
          ? (candidate) =>
              verifier.verify(candidate.localCachedPath!, director, {
                narration,
                topic: [
                  bundle.production.brief?.title,
                  bundle.production.brief?.subject,
                  bundle.production.brief?.angle,
                ]
                  .filter(Boolean)
                  .join(" | "),
                title: candidate.title,
                description:
                  candidate.description || candidate.title || "",
              })
          : undefined,
      });

      shot.selectedAssets = resolved.selectedAssets;
      shot.usesIllustrativeFallback = resolved.usesIllustrativeFallback;
      shot.isRealMedia = resolved.isRealMedia;
      if (resolved.usesIllustrativeFallback) {
        shot.selectedAssets = [];
        shot.renderer = "givemotion";
      }
      for (const a of shot.selectedAssets) {
        if (a?.id) usedAssetIds.add(a.id);
      }
      log(
        `[assets] Shot ${shot.shotId} (${director ? `${director.kind}/${director.motif}` : shot.visualType}): ${
          resolved.selectedAssets.length
            ? `using verified photo "${resolved.selectedAssets[0].title}"${
                resolved.selectedAssets[0].verification
                  ? ` (vision score ${resolved.selectedAssets[0].verification.score})`
                  : ""
              }`
            : "no photo passed verification - designed illustration scene"
        }`,
      );
    }
    await verifier.flush();
    const verifyUsage = verifier.getTokenUsage();
    if (verifyUsage.length > 0) {
      state.tokenUsage = [...(state.tokenUsage || []), ...verifyUsage];
    }
    state.tokensUsed =
      blueprint.tokenUsage.reduce((sum, u) => sum + (u.totalTokens || 0), 0) +
      (state.tokenUsage || []).reduce((sum, u) => sum + (u.totalTokens || 0), 0);
    blueprint.realMediaActualPct = computeRealMediaPct(
      blueprint.shots,
      blueprint.totalDurationSec,
    );
    await fs.writeJson(paths.blueprintJson, blueprint, { spaces: 2 });
  } else {
    log(
      "Stage 4/9: Skipping live asset network calls (skipAssetNetwork=true).",
    );
  }
  markStage(state, "asset_research");
  markStage(state, "asset_download");
  await saveState();

  // Stage 6 & 7: Render individual shots (resumable, per-shot retries)
  log("Stage 5/9: Rendering individual shots...");
  const rendererFn = opts.customShotRenderer ?? defaultShotRenderer;
  const forceRetrySet = new Set(opts.retryShotIds || []);
  const shotPaths: string[] = [];

  for (const shot of blueprint.shots) {
    const outputPath = path.join(paths.shotsDir, `${shot.shotId}.mp4`);
    const inputHash = hashShotInput(
      shot,
      config.width,
      config.height,
      config.fps,
    );
    const prev = state.shots[shot.shotId];
    const shouldForce = forceRetrySet.has(shot.shotId);

    if (
      !shouldForce &&
      prev &&
      (prev.status === "rendered" || prev.status === "skipped_cached") &&
      prev.inputHash === inputHash &&
      prev.outputPath &&
      (await fs.pathExists(prev.outputPath))
    ) {
      state.shots[shot.shotId] = {
        ...prev,
        status: "skipped_cached",
        updatedAt: new Date().toISOString(),
      };
      shotPaths.push(prev.outputPath);
      const cachedStill = path.join(paths.stillsDir, `${shot.shotId}.png`);
      if (!(await fs.pathExists(cachedStill))) {
        await extractVideoStill(
          prev.outputPath,
          cachedStill,
          Math.min(1.0, (shot.endTime - shot.startTime) * 0.35),
        );
      }
      log(`[render] Shot ${shot.shotId}: skipped (cached valid render).`);
      continue;
    }

    let attempts = 0;
    let succeeded = false;
    let lastError: string | null = null;
    let rendererUsed: VisualRenderer = shot.renderer;

    while (attempts <= config.maxShotRetries && !succeeded) {
      attempts++;
      log(
        `[render] Shot ${shot.shotId}: attempt ${attempts}/${config.maxShotRetries + 1} via ${shot.renderer} (${shot.templateId})...`,
      );
      const res = await rendererFn(shot, outputPath, paths.workDir, {
        width: config.width,
        height: config.height,
        fps: config.fps,
      });
      rendererUsed = res.rendererUsed;
      if (res.ok) {
        const probe = await probeVideo(outputPath);
        if (probe.valid || opts.customShotRenderer) {
          state.shots[shot.shotId] = {
            shotId: shot.shotId,
            status: "rendered",
            rendererUsed,
            templateId: shot.templateId,
            outputPath,
            durationSec:
              probe.durationSec ??
              Math.round((shot.endTime - shot.startTime) * 1000) / 1000,
            width: probe.width ?? config.width,
            height: probe.height ?? config.height,
            fps: probe.fps ?? config.fps,
            attempts,
            lastError: null,
            updatedAt: new Date().toISOString(),
            inputHash,
          };
          succeeded = true;
          shotPaths.push(outputPath);
          await extractVideoStill(
            outputPath,
            path.join(paths.stillsDir, `${shot.shotId}.png`),
            Math.min(1.0, (shot.endTime - shot.startTime) * 0.35),
          );
          log(
            `[render] Shot ${shot.shotId}: OK (${rendererUsed}, ${state.shots[shot.shotId].durationSec}s).`,
          );
        } else {
          lastError = `Shot validation failed: ${probe.error || "invalid output stream"}`;
        }
      } else {
        lastError = res.error || "Renderer returned failure.";
      }
      if (!succeeded) {
        log(
          `[render] Shot ${shot.shotId}: attempt ${attempts} failed: ${lastError}`,
        );
      }
    }

    if (!succeeded) {
      const record: ShotRenderRecord = {
        shotId: shot.shotId,
        status: "failed",
        rendererUsed,
        templateId: shot.templateId,
        outputPath: null,
        durationSec: null,
        width: null,
        height: null,
        fps: null,
        attempts,
        lastError,
        updatedAt: new Date().toISOString(),
        inputHash,
      };
      state.shots[shot.shotId] = record;
      state.lastError = `Shot ${shot.shotId} failed after ${attempts} attempt(s): ${lastError}`;
      await saveState();
      return {
        ok: false,
        blockedByFactGate: false,
        stageFailed: "render_shots",
        error: state.lastError,
        factGate,
        blueprint,
        state,
        attribution: null,
        finalOutputPath: null,
        audioVideoSync: null,
        captionsSrtPath: null,
        logs,
      };
    }
    await saveState();
  }

  markStage(state, "render_shots");
  markStage(state, "validate_shots");

  // Stage 8: Generate SRT captions from existing words.json (read-only) & compose final MP4
  log("Stage 6/9: Generating captions SRT & composing final MP4...");
  let captionsSrtPath: string | null = null;
  if (bundle.wordsPath) {
    const okSrt = await generateSrtFromWords(
      bundle.wordsPath,
      paths.captionsSrt,
    );
    if (okSrt) captionsSrtPath = paths.captionsSrt;
  }

  const composeRes = await composeFinalVideo({
    shotPaths,
    outputPath: paths.finalOutputMp4,
    narrationPath: bundle.narrationPath,
    musicPath: bundle.musicPath,
    timeline: bundle.timeline,
    workDir: paths.workDir,
    captionsPath: captionsSrtPath,
    musicVolume: bundle.production.avBlueprint?.music?.baseVolume ?? 0.22,
    fps: config.fps,
  });
  if (!composeRes.ok) {
    state.lastError = composeRes.error || "Final composition failed.";
    await saveState();
    return {
      ok: false,
      blockedByFactGate: false,
      stageFailed: "compose_final",
      error: state.lastError,
      factGate,
      blueprint,
      state,
      attribution: null,
      finalOutputPath: null,
      audioVideoSync: null,
      captionsSrtPath,
      logs,
    };
  }
  markStage(state, "compose_final");

  // Stage 9: Validate final MP4 & write attribution manifest
  log("Stage 7/9: Validating final MP4 and audio/video sync...");
  const finalProbe = await probeVideo(paths.finalOutputMp4);
  const audioVideoSync = validateAudioVideoSync(
    finalProbe.durationSec,
    bundle.timeline.totalDurationSec,
    0.45,
  );
  state.finalOutputPath = paths.finalOutputMp4;
  state.finalOutputValid = finalProbe.valid && audioVideoSync.ok;
  markStage(state, "validate_final");

  log("Stage 8/9: Writing asset attribution manifest...");
  const attribution = buildAssetAttributionManifest(blueprint);
  await fs.writeJson(paths.attributionJson, attribution, { spaces: 2 });
  markStage(state, "write_manifest");
  await saveState();

  log(
    `Stage 9/9: Done! Output: ${paths.finalOutputMp4} (${finalProbe.width}x${finalProbe.height}, ${finalProbe.fps}fps, ${finalProbe.durationSec}s, real media ${attribution.realMediaScreenTimePct}%).`,
  );

  return {
    ok: finalProbe.valid && audioVideoSync.ok,
    blockedByFactGate: false,
    stageFailed:
      finalProbe.valid && audioVideoSync.ok ? null : "validate_final",
    error: finalProbe.valid && audioVideoSync.ok ? null : audioVideoSync.reason,
    factGate,
    blueprint,
    state,
    attribution,
    finalOutputPath: paths.finalOutputMp4,
    audioVideoSync,
    captionsSrtPath,
    logs,
  };
}
