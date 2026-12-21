import path from "node:path";
import fs from "fs-extra";
import { CHANNELS_DIR, isValidId, resolveSafeChild } from "../paths";
import { extractVideoStill } from "./renderers/ffmpeg";
import type {
  AssetAttributionManifest,
  DirectorPlan,
  FactualGateReport,
  ImageVerificationVerdict,
  PipelineState,
  TokenUsageLog,
  VisualBlueprint,
  VisualShot,
} from "./types";

/**
 * UI-friendly snapshot of the automated visual pipeline for a studio project.
 * Reads only persisted pipeline artifacts (blueprint, state, director plan,
 * attribution) and never mutates project inputs. Missing per-shot stills are
 * extracted lazily from rendered shot MP4s so the studio gallery can show them.
 */
export interface VisualPipelineScene {
  shotId: string;
  sceneId: number;
  kind: "photo" | "diagram" | "illustration";
  motif: string;
  templateId: string;
  rendererRequested: string;
  rendererUsed: string | null;
  status: string;
  attempts: number;
  lastError: string | null;
  startSec: number;
  endSec: number;
  durationSec: number;
  headline: string;
  eyebrow: string;
  subline: string;
  chips: string[];
  metrics: { value: string; label: string }[];
  annotations: string[];
  places: { name: string; lat: number | null; lon: number | null }[];
  actualText: {
    headline: string;
    eyebrow: string;
    subline: string;
    chips: string[];
  };
  narration: string;
  visualDescription: string;
  artNote: string;
  illustrationBrief: string;
  searchQueries: string[];
  mustShow: string;
  mustAvoid: string[];
  isRealMedia: boolean;
  usesIllustrativeFallback: boolean;
  videoUrl: string | null;
  videoBytes: number;
  stillUrl: string | null;
  asset: {
    id: string;
    provider: string;
    title: string;
    creator: string | null;
    license: string;
    sourceWebsite: string;
    originalUrl: string;
    attributionText: string;
    width: number | null;
    height: number | null;
    relevanceScore: number;
    verification: ImageVerificationVerdict | null;
  } | null;
}

export interface VisualPipelineStatus {
  ok: boolean;
  error?: string;
  projectId: string;
  channelId: string;
  hasPipeline: boolean;
  factGate: FactualGateReport | null;
  directorPlan: DirectorPlan | null;
  blueprint: VisualBlueprint | null;
  state: PipelineState | null;
  attribution: AssetAttributionManifest | null;
  finalOutputPath: string | null;
  finalOutputUrl: string | null;
  finalOutput: {
    exists: boolean;
    fileName: string | null;
    url: string | null;
    bytes: number;
    updatedAt: string | null;
    valid: boolean;
  };
  summary: {
    totalDurationSec: number;
    width: number;
    height: number;
    fps: number;
    sceneCount: number;
    realMediaSceneCount: number;
    realMediaTargetPct: number;
    realMediaActualPct: number;
    tokensUsed: number;
    tokenBudget: number;
    tokenUsage: TokenUsageLog[];
    directorModel: string | null;
    directorUsedFallback: boolean;
    overallDirection: string;
    completedStages: string[];
    lastError: string | null;
    updatedAt: string | null;
  };
  scenes: VisualPipelineScene[];
}

async function fileInfo(filePath: string) {
  const st = await fs.stat(filePath).catch(() => null);
  return st && st.isFile() ? st : null;
}

function pipelineArtifactPaths(channelId: string, projectId: string) {
  if (!isValidId(channelId) || !isValidId(projectId)) return null;
  const channelDir = resolveSafeChild(CHANNELS_DIR, channelId);
  if (!channelDir) return null;
  const projectDir = resolveSafeChild(channelDir, "projects", projectId);
  if (!projectDir) return null;
  const pipelineDir = path.join(projectDir, "visual-pipeline");
  const shotsDir = path.join(pipelineDir, "shots");
  const stillsDir = path.join(pipelineDir, "stills");
  return {
    projectDir,
    pipelineDir,
    shotsDir,
    stillsDir,
    factGateJson: path.join(pipelineDir, "factual-gate-report.json"),
    blueprintJson: path.join(pipelineDir, "visual-blueprint.json"),
    directorPlanJson: path.join(pipelineDir, "director-plan.json"),
    stateJson: path.join(pipelineDir, "visual-pipeline-state.json"),
    attributionJson: path.join(pipelineDir, "asset-attribution.json"),
    finalOutputMp4: path.join(pipelineDir, `${projectId}-ttrh.mp4`),
  };
}

export async function getVisualPipelineStatus(
  channelId: string,
  projectId: string,
): Promise<VisualPipelineStatus> {
  const paths = pipelineArtifactPaths(channelId, projectId);
  if (!paths) {
    return {
      ok: false,
      error: "Invalid channelId or projectId.",
      projectId,
      channelId,
      hasPipeline: false,
      factGate: null,
      directorPlan: null,
      blueprint: null,
      state: null,
      attribution: null,
      finalOutputPath: null,
      finalOutputUrl: null,
      finalOutput: {
        exists: false,
        fileName: null,
        url: null,
        bytes: 0,
        updatedAt: null,
        valid: false,
      },
      summary: {
        totalDurationSec: 0,
        width: 1080,
        height: 1920,
        fps: 30,
        sceneCount: 0,
        realMediaSceneCount: 0,
        realMediaTargetPct: 45,
        realMediaActualPct: 0,
        tokensUsed: 0,
        tokenBudget: 15000,
        tokenUsage: [],
        directorModel: null,
        directorUsedFallback: false,
        overallDirection: "",
        completedStages: [],
        lastError: null,
        updatedAt: null,
      },
      scenes: [],
    };
  }

  const [factGate, directorPlan, blueprint, state, attribution] =
    await Promise.all([
      fs.readJson(paths.factGateJson).catch(() => null) as Promise<FactualGateReport | null>,
      fs.readJson(paths.directorPlanJson).catch(() => null) as Promise<DirectorPlan | null>,
      fs.readJson(paths.blueprintJson).catch(() => null) as Promise<VisualBlueprint | null>,
      fs.readJson(paths.stateJson).catch(() => null) as Promise<PipelineState | null>,
      fs.readJson(paths.attributionJson).catch(() => null) as Promise<AssetAttributionManifest | null>,
    ]);

  const base = `/static/channels/${encodeURIComponent(channelId)}/projects/${encodeURIComponent(projectId)}/visual-pipeline`;
  const finalAbs =
    paths.finalOutputMp4 ||
    (state?.finalOutputPath ? String(state.finalOutputPath) : null);
  const finalStat = finalAbs ? await fileInfo(finalAbs) : null;
  const finalName = finalAbs ? path.basename(finalAbs) : null;
  const finalOutputUrl =
    finalStat && finalName
      ? `${base}/${encodeURIComponent(finalName)}?v=${Math.round(finalStat.mtimeMs)}`
      : null;

  const scenes: VisualPipelineScene[] = [];
  if (blueprint?.shots?.length) {
    for (const shot of blueprint.shots) {
      scenes.push(
        await buildSceneStatus({
          shot,
          channelId,
          projectId,
          base,
          paths,
          state,
        }),
      );
    }
  }

  const blueprintUsage = blueprint?.tokenUsage || [];
  const verifyUsage = state?.tokenUsage || [];
  const tokenUsage = [...blueprintUsage, ...verifyUsage];
  const tokensUsed =
    tokenUsage.length > 0
      ? tokenUsage.reduce((sum, u) => sum + (u.totalTokens || 0), 0)
      : Number(state?.tokensUsed || 0);
  const realMediaSceneCount = scenes.filter(
    (s) => s.isRealMedia && s.asset,
  ).length;

  return {
    ok: true,
    projectId,
    channelId,
    hasPipeline: Boolean(blueprint || state || attribution || finalStat),
    factGate,
    directorPlan,
    blueprint,
    state,
    attribution,
    finalOutputPath: finalAbs,
    finalOutputUrl,
    finalOutput: {
      exists: Boolean(finalStat),
      fileName: finalName,
      url: finalOutputUrl,
      bytes: finalStat?.size || 0,
      updatedAt: finalStat ? new Date(finalStat.mtimeMs).toISOString() : null,
      valid: Boolean(state?.finalOutputValid),
    },
    summary: {
      totalDurationSec: Number(blueprint?.totalDurationSec || 0),
      width: Number(blueprint?.resolution?.[0] || 1080),
      height: Number(blueprint?.resolution?.[1] || 1920),
      fps: Number(blueprint?.fps || 30),
      sceneCount: scenes.length,
      realMediaSceneCount,
      realMediaTargetPct: Number(blueprint?.realMediaTargetPct || 45),
      realMediaActualPct: Number(
        blueprint?.realMediaActualPct || attribution?.realMediaScreenTimePct || 0,
      ),
      tokensUsed,
      tokenBudget: Number(state?.tokenBudget || 15000),
      tokenUsage,
      directorModel: directorPlan?.model || null,
      directorUsedFallback: Boolean(directorPlan?.usedFallback),
      overallDirection: String(directorPlan?.overallDirection || ""),
      completedStages: Array.isArray(state?.completedStages)
        ? state!.completedStages
        : [],
      lastError: state?.lastError || null,
      updatedAt: state?.updatedAt || null,
    },
    scenes,
  };
}

async function buildSceneStatus(args: {
  shot: VisualShot;
  channelId: string;
  projectId: string;
  base: string;
  paths: NonNullable<ReturnType<typeof pipelineArtifactPaths>>;
  state: PipelineState | null;
}): Promise<VisualPipelineScene> {
  const { shot, base, paths, state } = args;
  const record = state?.shots?.[shot.shotId] || null;
  const director = shot.director;

  const videoAbs = path.join(paths.shotsDir, `${shot.shotId}.mp4`);
  const videoStat = await fileInfo(videoAbs);
  const videoUrl = videoStat
    ? `${base}/shots/${encodeURIComponent(shot.shotId)}.mp4?v=${Math.round(videoStat.mtimeMs)}`
    : null;

  const stillAbs = path.join(paths.stillsDir, `${shot.shotId}.png`);
  let stillStat = await fileInfo(stillAbs);
  if (!stillStat && videoStat) {
    const atSec = Math.min(
      1.0,
      Math.max(0.1, (shot.endTime - shot.startTime) * 0.35),
    );
    const ok = await extractVideoStill(videoAbs, stillAbs, atSec).catch(
      () => false,
    );
    if (ok) stillStat = await fileInfo(stillAbs);
  }
  const stillUrl = stillStat
    ? `${base}/stills/${encodeURIComponent(shot.shotId)}.png?v=${Math.round(stillStat.mtimeMs)}`
    : null;

  const primary = shot.selectedAssets?.[0] || null;
  const kind: VisualPipelineScene["kind"] =
    director?.kind ||
    (shot.visualType === "photo" ||
    shot.visualType === "footage" ||
    shot.visualType === "map"
      ? "photo"
      : shot.visualType === "illustration" ||
          shot.visualType === "typography" ||
          shot.visualType === "animation"
        ? "illustration"
        : "diagram");

  const asset = primary
    ? {
        id: primary.id,
        provider: primary.provider,
        title: primary.title,
        creator: primary.creator,
        license: primary.license,
        sourceWebsite: primary.sourceWebsite,
        originalUrl: primary.originalUrl,
        attributionText: primary.attributionText,
        width: primary.width,
        height: primary.height,
        relevanceScore: primary.relevanceScore,
        verification: primary.verification || null,
      }
    : null;

  return {
    shotId: shot.shotId,
    sceneId: Number(shot.sceneId ?? 0),
    kind,
    motif: director?.motif || shot.templateId,
    templateId: shot.templateId,
    rendererRequested: shot.renderer,
    rendererUsed: record?.rendererUsed || null,
    status: record?.status || (videoStat ? "rendered" : "pending"),
    attempts: Number(record?.attempts || 0),
    lastError: record?.lastError || null,
    startSec: Number(shot.startTime || 0),
    endSec: Number(shot.endTime || 0),
    durationSec:
      Math.round((Number(shot.endTime || 0) - Number(shot.startTime || 0)) * 1000) /
      1000,
    headline: director?.headline || shot.textOverlay.headline || "",
    eyebrow: director?.eyebrow || shot.textOverlay.eyebrow || "",
    subline: director?.subline || shot.textOverlay.subline || "",
    chips: Array.isArray(director?.chips) ? director!.chips : [],
    metrics: Array.isArray(director?.metrics) ? director!.metrics : [],
    annotations: Array.isArray(director?.annotations)
      ? director!.annotations
      : [],
    places: Array.isArray(director?.places) ? director!.places : [],
    actualText: {
      headline: shot.textOverlay.headline || "",
      eyebrow: shot.textOverlay.eyebrow || "",
      subline: shot.textOverlay.subline || "",
      chips: Array.isArray(director?.chips) ? director!.chips : [],
    },
    narration: shot.narrationText || "",
    visualDescription: shot.visualDescription || "",
    artNote: director?.artNote || "",
    illustrationBrief: director?.illustrationBrief || "",
    searchQueries: Array.isArray(shot.assetSearchQueries)
      ? shot.assetSearchQueries
      : [],
    mustShow: director?.mustShow || "",
    mustAvoid: Array.isArray(director?.mustAvoid) ? director!.mustAvoid : [],
    isRealMedia: Boolean(shot.isRealMedia && primary),
    usesIllustrativeFallback: Boolean(shot.usesIllustrativeFallback),
    videoUrl,
    videoBytes: videoStat?.size || 0,
    stillUrl,
    asset,
  };
}

export function describeVisualPipelineForPrompt(
  status: VisualPipelineStatus,
): string {
  const lines: string[] = [];
  lines.push(
    `Pipeline: ${status.summary.sceneCount} scenes, ${status.summary.totalDurationSec}s, ${status.summary.realMediaActualPct}% real media, ${status.summary.tokensUsed}/${status.summary.tokenBudget} tokens.`,
  );
  for (const s of status.scenes) {
    lines.push(
      `- ${s.shotId} [${s.kind}/${s.motif}] "${s.headline}" ${s.startSec.toFixed(2)}-${s.endSec.toFixed(2)}s renderer=${s.rendererUsed || s.rendererRequested} realMedia=${s.isRealMedia}`,
    );
  }
  return lines.join("\n");
}
