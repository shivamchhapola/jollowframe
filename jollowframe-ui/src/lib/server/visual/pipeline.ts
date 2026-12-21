import crypto from "node:crypto";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import fs from "fs-extra";
import { resolveSafeChild, CHANNELS_DIR, isValidId } from "../paths";
import type {
  ProductionDocument,
  TimelineManifest,
} from "../../types/production";
import type {
  FactualGateReport,
  PipelineState,
  ShotRenderRecord,
  VisualBlueprint,
  VisualShot,
  VisualPipelineConfig,
} from "./types";
import { evaluateFactualGate } from "./fact-gate";
import { generateVisualBlueprint } from "./blueprint-generator";
import { validateVisualBlueprint } from "./schema";
import { AssetCache } from "./assets/cache";
import {
  createDefaultProviders,
  resolveAssetsForShot,
  buildAssetAttributionManifest,
} from "./assets";
import {
  renderShotWithFfmpeg,
  probeVideo as probeRenderedVideo,
} from "./renderers/ffmpeg";
import { renderShotWithGivemotion } from "./renderers/givemotion";
import { renderShotWithManim } from "./renderers/manim";
import { composeFinalVideo, generateSrtFromWords } from "./renderers/ffmpeg";

const execFileAsync = promisify(execFile);

export const DEFAULT_VISUAL_CONFIG: VisualPipelineConfig = {
  width: 1080,
  height: 1920,
  fps: 30,
  realMediaTargetPct: 45,
  maxShotRetries: 2,
  tokenBudget: 15000,
  useLlmPlanning: false,
  allowUnverifiedClaims: false,
  licensePolicy: {
    allowNonCommercial: false,
    allowNoDerivatives: false,
    allowUnknownLicense: false,
    requireAttributionInfo: true,
  },
};

function configFromEnv(): VisualPipelineConfig {
  return {
    ...DEFAULT_VISUAL_CONFIG,
    pexelsApiKey: process.env.PEXELS_API_KEY || undefined,
  };
}

function shotInputHash(shot: VisualShot): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(shot))
    .digest("hex")
    .slice(0, 16);
}

function ffmpegAvailable(): Promise<boolean> {
  return execFileAsync("ffmpeg", ["-version"], {
    windowsHide: true,
    timeout: 5000,
  })
    .then(() => true)
    .catch(() => false);
}

async function probeVideo(
  file: string,
): Promise<{
  valid: boolean;
  width: number | null;
  height: number | null;
  fps: number | null;
  durationSec: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
}> {
  if (!(await fs.pathExists(file)))
    return {
      valid: false,
      width: null,
      height: null,
      fps: null,
      durationSec: null,
      hasVideo: false,
      hasAudio: false,
    };
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration:stream=codec_type,width,height,avg_frame_rate",
        "-of",
        "json",
        file,
      ],
      { windowsHide: true, timeout: 10000 },
    );
    const data = JSON.parse(stdout);
    const streams = Array.isArray(data.streams) ? data.streams : [];
    const video = streams.find((s: any) => s.codec_type === "video");
    const hasAudio = streams.some((s: any) => s.codec_type === "audio");
    let fps: number | null = null;
    if (video?.avg_frame_rate) {
      const [n, d] = String(video.avg_frame_rate).split("/").map(Number);
      if (d) fps = n / d;
    }
    return {
      valid: Boolean(video && Number(data.format?.duration) > 0),
      width: video?.width ?? null,
      height: video?.height ?? null,
      fps,
      durationSec: Number(data.format?.duration) || null,
      hasVideo: Boolean(video),
      hasAudio,
    };
  } catch {
    return {
      valid: false,
      width: null,
      height: null,
      fps: null,
      durationSec: null,
      hasVideo: false,
      hasAudio: false,
    };
  }
}

async function writeJson(file: string, value: unknown) {
  await fs.ensureDir(path.dirname(file));
  await fs.writeJson(file, value, { spaces: 2 });
}

async function loadBundle(channelId: string, projectId: string) {
  if (!isValidId(channelId) || !isValidId(projectId))
    throw new Error("Invalid channelId or projectId.");
  const channelDir = resolveSafeChild(CHANNELS_DIR, channelId);
  if (!channelDir) throw new Error("Invalid channel.");
  const projectDir = resolveSafeChild(channelDir, "projects", projectId);
  if (!projectDir) throw new Error("Invalid project.");
  const production = (await fs.readJson(
    path.join(projectDir, "production.json"),
  )) as ProductionDocument;
  const timeline = (await fs.readJson(
    path.join(projectDir, "timeline.json"),
  )) as TimelineManifest;
  if (!production || !timeline)
    throw new Error("production.json or timeline.json is missing.");
  return { projectDir, production, timeline };
}

function runFfmpeg(args: string[], timeoutMs = 120_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "ffmpeg",
      ["-y", "-hide_banner", "-loglevel", "error", ...args],
      {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stderr = "";
    child.stderr?.on("data", (d) => {
      stderr += String(d).slice(-8000);
    });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("FFmpeg timed out."));
    }, timeoutMs);
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr || `FFmpeg exited with code ${code}.`));
    });
  });
}

async function renderShotVideo(
  projectDir: string,
  shot: VisualShot,
  fps: number,
): Promise<string> {
  const visualDir = path.join(projectDir, "visual");
  const shotsDir = path.join(visualDir, "shots");
  const workDir = path.join(visualDir, "renderer-work", shot.shotId);
  await fs.ensureDir(shotsDir);
  const output = path.join(shotsDir, `${shot.shotId}.mp4`);

  if (shot.renderer === "manim") {
    const manim = await renderShotWithManim(shot, output, workDir, {
      width: 1080,
      height: 1920,
      fps,
    });
    if (manim.ok) return output;
  } else if (shot.renderer === "givemotion") {
    const gm = await renderShotWithGivemotion(shot, output, workDir, {
      width: 1080,
      height: 1920,
      fps,
    });
    if (gm.ok) return output;
  }

  const ff = await renderShotWithFfmpeg(shot, output, {
    width: 1080,
    height: 1920,
    fps,
  });
  if (!ff.ok) throw new Error(ff.error || "FFmpeg shot render failed.");
  return output;
}

export interface RunVisualPipelineOptions {
  config?: Partial<VisualPipelineConfig>;
  log?: (message: string) => void;
  forceFactGate?: boolean;
  overrideFactGate?: boolean;
}

export async function runVisualPipeline(
  channelId: string,
  projectId: string,
  opts: RunVisualPipelineOptions = {},
) {
  const log = opts.log ?? ((m: string) => console.log(m));
  const config = { ...configFromEnv(), ...opts.config };
  const { projectDir, production, timeline } = await loadBundle(
    channelId,
    projectId,
  );
  const visualDir = path.join(projectDir, "visual");
  await fs.ensureDir(visualDir);
  const statePath = path.join(visualDir, "pipeline-state.json");
  const blueprintPath = path.join(visualDir, "visual-blueprint.json");
  const factGatePath = path.join(visualDir, "fact-gate.json");

  const prior = (await fs
    .readJson(statePath)
    .catch(() => null)) as PipelineState | null;
  const state: PipelineState =
    prior && prior.projectId === projectId
      ? prior
      : {
          version: 1,
          projectId,
          channelId,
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

  log(`[visual] Loading ${channelId}/${projectId}`);
  state.completedStages = Array.from(
    new Set([...state.completedStages, "load_project"]),
  );

  const factGate = evaluateFactualGate(production);
  await writeJson(factGatePath, factGate);
  state.completedStages = Array.from(
    new Set([...state.completedStages, "fact_gate"]),
  );
  if (!factGate.passed) {
    state.lastError =
      "Factual gate blocked: unsupported or unverified claims are present.";
    await writeJson(statePath, state);
    log(`[visual] BLOCKED: ${factGate.summary}`);
    return { ok: false, blocked: true, factGate, state, projectDir };
  }

  let bp: VisualBlueprint;
  const cachedBlueprint = (await fs
    .readJson(blueprintPath)
    .catch(() => null)) as VisualBlueprint | null;
  if (
    cachedBlueprint &&
    cachedBlueprint.projectId === projectId &&
    cachedBlueprint.basedOnTimelineHash ===
      generateVisualBlueprint(production, timeline, { ...config })
        .basedOnTimelineHash
  ) {
    bp = cachedBlueprint;
  } else {
    bp = generateVisualBlueprint(production, timeline, {
      width: config.width,
      height: config.height,
      fps: config.fps,
      realMediaTargetPct: config.realMediaTargetPct,
    });
    await writeJson(blueprintPath, bp);
  }
  const schema = validateVisualBlueprint(bp, timeline.totalDurationSec);
  if (!schema.valid)
    throw new Error(
      `VisualBlueprint invalid: ${schema.issues.map((i) => i.message).join("; ")}`,
    );
  state.tokensUsed = bp.tokenUsage.reduce(
    (n, u) => n + (u.totalTokens || 0),
    0,
  );
  state.completedStages = Array.from(
    new Set([...state.completedStages, "visual_blueprint"]),
  );

  const cache = new AssetCache(path.join(visualDir, "asset-cache"));
  const providers = createDefaultProviders(config.pexelsApiKey);
  for (const shot of bp.shots) {
    const resolved = await resolveAssetsForShot(shot, {
      providers,
      cache,
      policy: config.licensePolicy,
      download: true,
      log,
    });
    shot.selectedAssets = resolved.selectedAssets;
    shot.usesIllustrativeFallback = resolved.usesIllustrativeFallback;
    shot.isRealMedia = resolved.isRealMedia;
  }
  bp.realMediaActualPct =
    (bp.shots.reduce(
      (n, s) => n + (s.isRealMedia ? s.endTime - s.startTime : 0),
      0,
    ) /
      bp.totalDurationSec) *
    100;
  await writeJson(blueprintPath, bp);
  state.completedStages = Array.from(
    new Set([...state.completedStages, "asset_research", "asset_download"]),
  );

  if (!(await ffmpegAvailable()))
    throw new Error("FFmpeg is required but was not found on PATH.");

  for (let i = 0; i < bp.shots.length; i++) {
    const shot = bp.shots[i];
    const hash = shotInputHash(shot);
    const existing = state.shots[shot.shotId];
    const out = path.join(visualDir, "shots", `${shot.shotId}.mp4`);
    if (
      existing?.status === "rendered" &&
      existing.inputHash === hash &&
      (await fs.pathExists(out))
    ) {
      state.shots[shot.shotId] = {
        ...existing,
        status: "skipped_cached",
        updatedAt: new Date().toISOString(),
      };
      continue;
    }

    let attempts = existing?.attempts || 0;
    let lastError: string | null = null;
    while (attempts < config.maxShotRetries) {
      attempts++;
      try {
        log(
          `[visual] Rendering shot ${shot.shotId} (${shot.templateId}) attempt ${attempts}/${config.maxShotRetries}`,
        );
        const rendered = await renderShotVideo(projectDir, shot, config.fps);
        const probe = await probeRenderedVideo(rendered);
        if (
          !probe.valid ||
          probe.width !== config.width ||
          probe.height !== config.height
        )
          throw new Error(`Shot validation failed: ${JSON.stringify(probe)}`);
        const durationDrift = Math.abs(
          (probe.durationSec || 0) - (shot.endTime - shot.startTime),
        );
        if (durationDrift > 0.35)
          throw new Error(`Shot duration drift ${durationDrift.toFixed(3)}s`);
        state.shots[shot.shotId] = {
          shotId: shot.shotId,
          status: "rendered",
          rendererUsed: shot.renderer,
          templateId: shot.templateId,
          outputPath: rendered,
          durationSec: probe.durationSec,
          width: probe.width,
          height: probe.height,
          fps: probe.fps,
          attempts,
          lastError: null,
          updatedAt: new Date().toISOString(),
          inputHash: hash,
        };
        await writeJson(statePath, state);
        lastError = null;
        break;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        state.shots[shot.shotId] = {
          shotId: shot.shotId,
          status: "failed",
          rendererUsed: shot.renderer,
          templateId: shot.templateId,
          outputPath: out,
          durationSec: null,
          width: null,
          height: null,
          fps: null,
          attempts,
          lastError,
          updatedAt: new Date().toISOString(),
          inputHash: hash,
        };
        await writeJson(statePath, state);
      }
    }
  }
  state.completedStages = Array.from(
    new Set([...state.completedStages, "render_shots", "validate_shots"]),
  );

  const shotFiles = bp.shots.map((s) =>
    path.join(visualDir, "shots", `${s.shotId}.mp4`),
  );
  const narration = path.join(projectDir, "assets", "narration.mp3");
  const music = path.join(projectDir, "assets", "music.mp3");
  const words = path.join(projectDir, "assets", "words.json");
  const srtPath = path.join(visualDir, "captions.srt");
  await generateSrtFromWords(words, srtPath, 4);

  const finalOutput = path.join(
    projectDir,
    "teeny-tiny-rabbit-holes-visual.mp4",
  );
  const composed = await composeFinalVideo({
    shotPaths: shotFiles,
    outputPath: finalOutput,
    narrationPath: (await fs.pathExists(narration)) ? narration : null,
    musicPath: (await fs.pathExists(music)) ? music : null,
    timeline,
    workDir: visualDir,
    musicVolume: 0.22,
    fps: config.fps,
  });
  if (!composed.ok)
    throw new Error(composed.error || "Final composition failed.");

  const finalProbe = await probeVideo(finalOutput);
  state.completedStages = Array.from(
    new Set([...state.completedStages, "compose_final", "validate_final"]),
  );
  state.finalOutputPath = finalOutput;
  state.finalOutputValid = Boolean(
    finalProbe.valid &&
    finalProbe.width === config.width &&
    finalProbe.height === config.height &&
    finalProbe.hasVideo,
  );
  state.updatedAt = new Date().toISOString();

  const manifest = buildAssetAttributionManifest(bp);
  await writeJson(path.join(visualDir, "asset-attribution.json"), manifest);
  state.completedStages = Array.from(
    new Set([...state.completedStages, "write_manifest"]),
  );
  state.updatedAt = new Date().toISOString();
  state.lastError = null;
  await writeJson(statePath, state);

  log(`[visual] Final output: ${finalOutput}`);
  return {
    ok: state.finalOutputValid,
    factGate,
    state,
    blueprint: bp,
    finalOutput,
    manifest,
  };
}
