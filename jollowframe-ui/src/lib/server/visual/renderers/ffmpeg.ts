import { spawn } from "node:child_process";
import path from "node:path";
import fs from "fs-extra";
import type { TimelineManifest } from "../../../types/production";
import type { VideoProbeInfo, VisualShot } from "../types";

export interface ProcessResult {
  code: number | null;
  stdout: string;
  stderr: string;
  spawnError?: string;
}

export function runCommand(
  cmd: string,
  args: string[],
  opts: { cwd?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {},
): Promise<ProcessResult> {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd, args, {
        cwd: opts.cwd,
        env: opts.env,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      resolve({
        code: -1,
        stdout: "",
        stderr: "",
        spawnError: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    let stdout = "";
    let stderr = "";
    let settled = false;

    const timer =
      opts.timeoutMs && opts.timeoutMs > 0
        ? setTimeout(() => {
            if (!settled) {
              try {
                child.kill("SIGKILL");
              } catch {
                /* ignore */
              }
            }
          }, opts.timeoutMs)
        : null;

    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (d: string) => (stdout += d));
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (d: string) => (stderr += d));

    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({ code: -1, stdout, stderr, spawnError: err.message });
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

function escapeDrawtext(text: string): string {
  return String(text || "")
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/%/g, "\\%")
    .replace(/\r?\n/g, " ")
    .slice(0, 120);
}

function toFfmpegColor(hex: string | undefined, fallback = "0x0f172a"): string {
  const cleaned = String(hex || "")
    .trim()
    .replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) return `0x${cleaned}`;
  return fallback;
}

function parseFps(raw: string | undefined): number | null {
  if (!raw) return null;
  if (raw.includes("/")) {
    const [num, den] = raw.split("/").map(Number);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Math.round((num / den) * 100) / 100;
    }
    return null;
  }
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

/**
 * Inspect a media file using ffprobe.
 */
export async function probeVideo(filePath: string): Promise<VideoProbeInfo> {
  if (!(await fs.pathExists(filePath))) {
    return {
      valid: false,
      width: null,
      height: null,
      fps: null,
      durationSec: null,
      hasVideo: false,
      hasAudio: false,
      codec: null,
      error: `File not found: ${filePath}`,
    };
  }

  const res = await runCommand(
    "ffprobe",
    [
      "-v",
      "error",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      filePath,
    ],
    { timeoutMs: 20_000 },
  );

  if (res.code !== 0 || res.spawnError) {
    return {
      valid: false,
      width: null,
      height: null,
      fps: null,
      durationSec: null,
      hasVideo: false,
      hasAudio: false,
      codec: null,
      error:
        res.spawnError || res.stderr.trim() || `ffprobe exited ${res.code}`,
    };
  }

  try {
    const json = JSON.parse(res.stdout);
    const streams: any[] = Array.isArray(json.streams) ? json.streams : [];
    const vStream = streams.find((s) => s.codec_type === "video");
    const aStream = streams.find((s) => s.codec_type === "audio");
    const durationSec = Number(
      json.format?.duration ?? vStream?.duration ?? aStream?.duration,
    );
    return {
      valid:
        Boolean(vStream) && Number.isFinite(durationSec) && durationSec > 0,
      width: vStream ? Number(vStream.width) || null : null,
      height: vStream ? Number(vStream.height) || null : null,
      fps: vStream
        ? parseFps(vStream.avg_frame_rate || vStream.r_frame_rate)
        : null,
      durationSec: Number.isFinite(durationSec)
        ? Math.round(durationSec * 1000) / 1000
        : null,
      hasVideo: Boolean(vStream),
      hasAudio: Boolean(aStream),
      codec: vStream?.codec_name ? String(vStream.codec_name) : null,
    };
  } catch (err) {
    return {
      valid: false,
      width: null,
      height: null,
      fps: null,
      durationSec: null,
      hasVideo: false,
      hasAudio: false,
      codec: null,
      error:
        err instanceof Error ? err.message : "Failed to parse ffprobe JSON.",
    };
  }
}

export function validateAudioVideoSync(
  videoDurationSec: number | null,
  expectedAudioDurationSec: number,
  toleranceSec = 0.35,
): { ok: boolean; driftSec: number; reason: string } {
  if (videoDurationSec == null || !Number.isFinite(videoDurationSec)) {
    return {
      ok: false,
      driftSec: Infinity,
      reason: "Video duration could not be measured.",
    };
  }
  const driftSec =
    Math.round(Math.abs(videoDurationSec - expectedAudioDurationSec) * 1000) /
    1000;
  if (driftSec > toleranceSec) {
    return {
      ok: false,
      driftSec,
      reason: `Video duration (${videoDurationSec.toFixed(3)}s) drifts ${driftSec.toFixed(3)}s from expected audio (${expectedAudioDurationSec.toFixed(3)}s).`,
    };
  }
  return {
    ok: true,
    driftSec,
    reason: `Audio/video sync OK (drift ${driftSec.toFixed(3)}s <= ${toleranceSec}s).`,
  };
}

/**
 * Extract a single representative still frame from a rendered shot/final MP4.
 * Used for the studio scene-card gallery. Best-effort: returns false on failure.
 */
export async function extractVideoStill(
  videoPath: string,
  outputPath: string,
  atSec = 1.0,
): Promise<boolean> {
  if (!(await fs.pathExists(videoPath))) return false;
  await fs.ensureDir(path.dirname(outputPath));
  const res = await runCommand(
    "ffmpeg",
    [
      "-y",
      "-ss",
      String(Math.max(0, atSec)),
      "-i",
      videoPath,
      "-frames:v",
      "1",
      "-q:v",
      "2",
      outputPath,
    ],
    { timeoutMs: 30_000 },
  );
  return res.code === 0 && (await fs.pathExists(outputPath));
}

/**
 * Render an individual shot using FFmpeg (1080x1920, 30 FPS, h264/yuv420p).
 * Supports:
 * - Real photo with slow Ken Burns zoom/pan + editorial overlay
 * - Real video footage trimmed & cropped to vertical 9:16
 * - Styled editorial / illustrative motion-graphic card fallback (always works headlessly)
 */
export async function renderShotWithFfmpeg(
  shot: VisualShot,
  outputPath: string,
  opts: { width?: number; height?: number; fps?: number } = {},
): Promise<{ ok: boolean; error?: string }> {
  const width = opts.width ?? 1080;
  const height = opts.height ?? 1920;
  const fps = opts.fps ?? 30;
  const duration = Math.max(
    0.2,
    Math.round((shot.endTime - shot.startTime) * 1000) / 1000,
  );
  const frames = Math.max(1, Math.round(duration * fps));

  await fs.ensureDir(path.dirname(outputPath));

  const primaryAsset = shot.selectedAssets.find((a) => a.localCachedPath);
  const bg = toFfmpegColor(shot.composition.backgroundHex, "0x0f172a");
  const surface = toFfmpegColor(shot.composition.surfaceHex, "0x1e293b");
  const accent = toFfmpegColor(shot.composition.accentHex, "0xf59e0b");
  const secondary = toFfmpegColor(shot.composition.secondaryHex, "0x38bdf8");
  const ink = toFfmpegColor(shot.composition.inkHex, "0xf8fafc");

  const headline = escapeDrawtext(
    shot.textOverlay.headline || shot.textOverlay.eyebrow || "",
  );
  const eyebrow = escapeDrawtext(
    (shot.textOverlay.eyebrow || "").toUpperCase(),
  );
  const badge =
    shot.usesIllustrativeFallback || shot.textOverlay.isIllustrativeBadge
      ? "ILLUSTRATIVE VISUAL"
      : primaryAsset?.attributionRequired
        ? escapeDrawtext(
            primaryAsset.creator
              ? `CREDIT: ${primaryAsset.creator}`
              : primaryAsset.provider.toUpperCase(),
          )
        : "";

  const textFilters: string[] = [];
  if (eyebrow) {
    textFilters.push(
      `drawtext=text='${eyebrow}':fontcolor=${accent}:fontsize=32:x=(w-text_w)/2:y=220`,
    );
  }
  if (headline) {
    textFilters.push(
      `drawtext=text='${headline}':fontcolor=${ink}:fontsize=56:x=(w-text_w)/2:y=290`,
    );
  }
  if (badge) {
    textFilters.push(
      `drawbox=x=64:y=164:w=360:h=42:color=${surface}@0.82:t=fill`,
      `drawtext=text='${badge}':fontcolor=${secondary}:fontsize=22:x=84:y=174`,
    );
  }

  let args: string[];

  if (
    primaryAsset?.localCachedPath &&
    primaryAsset.mediaType === "image" &&
    (await fs.pathExists(primaryAsset.localCachedPath))
  ) {
    // Real photograph with smooth Ken Burns zoompan
    const zoomStep =
      shot.cameraMovement.type === "zoom_out" ? "-0.0008" : "0.0008";
    const zoomStart = shot.cameraMovement.type === "zoom_out" ? "1.12" : "1.0";
    const vf = [
      `scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase`,
      `crop=${width * 2}:${height * 2}`,
      `zoompan=z='min(max(${zoomStart}+${zoomStep}*on,1.0),1.15)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=${fps}`,
      `drawbox=x=0:y=0:w=iw:h=440:color=black@0.42:t=fill`,
      ...textFilters,
      "format=yuv420p",
    ].join(",");

    args = [
      "-y",
      "-loop",
      "1",
      "-i",
      primaryAsset.localCachedPath,
      "-vf",
      vf,
      "-t",
      String(duration),
      "-r",
      String(fps),
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "22",
      "-an",
      "-movflags",
      "+faststart",
      outputPath,
    ];
  } else if (
    primaryAsset?.localCachedPath &&
    primaryAsset.mediaType === "video" &&
    (await fs.pathExists(primaryAsset.localCachedPath))
  ) {
    // Real footage cropped/scaled to 1080x1920 30 FPS
    const vf = [
      `scale=${width}:${height}:force_original_aspect_ratio=increase`,
      `crop=${width}:${height}`,
      `fps=${fps}`,
      `drawbox=x=0:y=0:w=iw:h=400:color=black@0.35:t=fill`,
      ...textFilters,
      "format=yuv420p",
    ].join(",");

    args = [
      "-y",
      "-stream_loop",
      "-1",
      "-i",
      primaryAsset.localCachedPath,
      "-vf",
      vf,
      "-t",
      String(duration),
      "-r",
      String(fps),
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "22",
      "-an",
      "-movflags",
      "+faststart",
      outputPath,
    ];
  } else {
    // Reusable editorial / illustrative card with animated accent progress bar
    const vf = [
      `drawbox=x=72:y=520:w=${width - 144}:h=720:color=${surface}@0.95:t=fill`,
      `drawbox=x=72:y=520:w=${width - 144}:h=8:color=${accent}:t=fill`,
      `drawbox=x=120:y=1180:w=${width - 240}:h=10:color=${secondary}@0.35:t=fill`,
      ...textFilters,
      `drawtext=text='${escapeDrawtext(shot.templateId.replace(/_/g, " ").toUpperCase())}':fontcolor=${secondary}:fontsize=26:x=(w-text_w)/2:y=860`,
      "format=yuv420p",
    ].join(",");

    args = [
      "-y",
      "-f",
      "lavfi",
      "-i",
      `color=c=${bg}:s=${width}x${height}:r=${fps}:d=${duration}`,
      "-vf",
      vf,
      "-t",
      String(duration),
      "-r",
      String(fps),
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "22",
      "-an",
      "-movflags",
      "+faststart",
      outputPath,
    ];
  }

  const res = await runCommand("ffmpeg", args, { timeoutMs: 120_000 });
  if (res.code !== 0 || res.spawnError) {
    // If drawtext failed (e.g., missing fontconfig), retry with a clean text-free fallback card
    const safeVf = [
      `drawbox=x=72:y=520:w=${width - 144}:h=720:color=${surface}@0.95:t=fill`,
      `drawbox=x=72:y=520:w=${width - 144}:h=8:color=${accent}:t=fill`,
      "format=yuv420p",
    ].join(",");
    const fallbackArgs = [
      "-y",
      "-f",
      "lavfi",
      "-i",
      `color=c=${bg}:s=${width}x${height}:r=${fps}:d=${duration}`,
      "-vf",
      safeVf,
      "-t",
      String(duration),
      "-r",
      String(fps),
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "22",
      "-an",
      "-movflags",
      "+faststart",
      outputPath,
    ];
    const retry = await runCommand("ffmpeg", fallbackArgs, {
      timeoutMs: 60_000,
    });
    if (retry.code !== 0 || retry.spawnError) {
      return {
        ok: false,
        error:
          res.spawnError ||
          res.stderr.slice(-400) ||
          `ffmpeg exited ${res.code}`,
      };
    }
  }

  return { ok: true };
}

function formatSrtTime(sec: number): string {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const whole = Math.floor(s % 60);
  const ms = Math.round((s - Math.floor(s)) * 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(whole).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

/**
 * Generate an SRT caption file from existing assets/words.json without modifying audio.
 */
export async function generateSrtFromWords(
  wordsJsonPath: string,
  srtOutputPath: string,
  wordsPerChunk = 3,
): Promise<boolean> {
  if (!(await fs.pathExists(wordsJsonPath))) return false;
  try {
    const words = (await fs.readJson(wordsJsonPath)) as Array<{
      word: string;
      start: number;
      end: number;
      lineId?: string;
    }>;
    if (!Array.isArray(words) || words.length === 0) return false;

    const chunks: Array<{ start: number; end: number; text: string }> = [];
    let cur: typeof words = [];
    for (const w of words) {
      const prev = cur[cur.length - 1];
      if (
        cur.length &&
        (cur.length >= wordsPerChunk || (prev && prev.lineId !== w.lineId))
      ) {
        chunks.push({
          start: cur[0].start,
          end: cur[cur.length - 1].end,
          text: cur.map((x) => x.word).join(" "),
        });
        cur = [];
      }
      cur.push(w);
    }
    if (cur.length) {
      chunks.push({
        start: cur[0].start,
        end: cur[cur.length - 1].end,
        text: cur.map((x) => x.word).join(" "),
      });
    }

    const srt = chunks
      .map(
        (c, idx) =>
          `${idx + 1}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\n${c.text}\n`,
      )
      .join("\n");
    await fs.ensureDir(path.dirname(srtOutputPath));
    await fs.writeFile(srtOutputPath, srt, "utf8");
    return true;
  } catch {
    return false;
  }
}

/**
 * Concatenate rendered shot clips and mux existing narration + music + SFX audio
 * into the final 1080x1920 30 FPS vertical MP4.
 */
export async function composeFinalVideo(opts: {
  shotPaths: string[];
  outputPath: string;
  narrationPath: string | null;
  musicPath?: string | null;
  timeline: TimelineManifest;
  workDir: string;
  musicVolume?: number;
  fps?: number;
  captionsPath?: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  if (opts.shotPaths.length === 0) {
    return {
      ok: false,
      error: "No shot clips provided for final composition.",
    };
  }

  await fs.ensureDir(opts.workDir);
  await fs.ensureDir(path.dirname(opts.outputPath));

  const concatListPath = path.join(opts.workDir, "concat.txt");
  const concatContent = opts.shotPaths
    .map((p) => `file '${p.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`)
    .join("\n");
  await fs.writeFile(concatListPath, concatContent, "utf8");

  const silentConcatPath = path.join(opts.workDir, "video-only.mp4");
  const concatRes = await runCommand(
    "ffmpeg",
    [
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      concatListPath,
      "-c",
      "copy",
      silentConcatPath,
    ],
    { timeoutMs: 120_000 },
  );
  if (concatRes.code !== 0 || concatRes.spawnError) {
    return {
      ok: false,
      error: `FFmpeg concat failed: ${concatRes.spawnError || concatRes.stderr.slice(-400)}`,
    };
  }

  const duration = Number(opts.timeline.totalDurationSec) || undefined;
  const hasNarration = Boolean(
    opts.narrationPath && (await fs.pathExists(opts.narrationPath)),
  );
  const hasMusic = Boolean(
    opts.musicPath && (await fs.pathExists(opts.musicPath)),
  );

  if (!hasNarration && !hasMusic) {
    await fs.copy(silentConcatPath, opts.outputPath, { overwrite: true });
    return { ok: true };
  }

  const inputs = ["-y", "-i", silentConcatPath];
  let nextInputIndex = 1;
  const audioFilterParts: string[] = [];
  const mixLabels: string[] = [];

  if (hasNarration) {
    inputs.push("-i", opts.narrationPath!);
    audioFilterParts.push(`[${nextInputIndex}:a]volume=1.0[narr]`);
    mixLabels.push("[narr]");
    nextInputIndex++;
  }
  if (hasMusic) {
    inputs.push("-stream_loop", "-1", "-i", opts.musicPath!);
    const mVol = opts.musicVolume ?? 0.22;
    audioFilterParts.push(`[${nextInputIndex}:a]volume=${mVol}[mus]`);
    mixLabels.push("[mus]");
    nextInputIndex++;
  }

  const projectDir = path.dirname(path.dirname(opts.workDir));
  for (const cue of opts.timeline.sfx || []) {
    const sfxPath = path.join(projectDir, "assets", cue.fileName);
    if (!(await fs.pathExists(sfxPath))) continue;
    inputs.push("-i", sfxPath);
    const cueTime = Math.max(0, Number(cue.timeSec) || 0);
    const delayMs = Math.round(cueTime * 1000);
    const volume = Math.max(0, Number(cue.volume) || 0.5);
    const sfxLabel = `sfx${nextInputIndex}`;
    audioFilterParts.push(
      `[${nextInputIndex}:a]volume=${volume},adelay=${delayMs}:all=1[${sfxLabel}]`,
    );
    mixLabels.push(`[${sfxLabel}]`);
    nextInputIndex++;
  }

  let audioFilter = "";
  let audioMap = "";
  if (mixLabels.length === 1) {
    const only = mixLabels[0].slice(1, -1);
    audioMap = `[${only}]`;
    audioFilter = audioFilterParts.join(";");
  } else if (mixLabels.length > 1) {
    audioFilter = `${audioFilterParts.join(";")};${mixLabels.join("")}amix=inputs=${mixLabels.length}:duration=first:dropout_transition=2[aout]`;
    audioMap = "[aout]";
  }

  if (!hasNarration && !hasMusic && mixLabels.length === 0) {
    await fs.copy(silentConcatPath, opts.outputPath, { overwrite: true });
    return { ok: true };
  }

  const args = [...inputs];
  if (audioFilter) {
    args.push("-filter_complex", audioFilter);
  }
  args.push("-map", "0:v:0", "-map", audioMap || "1:a:0");
  if (opts.captionsPath && (await fs.pathExists(opts.captionsPath))) {
    const escapedSrt = opts.captionsPath
      .replace(/\\/g, "/")
      .replace(/:/g, "\\:")
      .replace(/'/g, "\\'");
    args.push(
      "-vf",
      `subtitles='${escapedSrt}':force_style='FontName=Arial,FontSize=42,PrimaryColour=&H00FFFFFF,BackColour=&H80000000,BorderStyle=4,Outline=2,Shadow=0,Alignment=2,MarginV=360'`,
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "22",
    );
  } else {
    args.push("-c:v", "copy");
  }
  args.push("-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-shortest");
  if (duration) {
    args.push("-t", String(duration));
  }
  args.push("-movflags", "+faststart", opts.outputPath);

  const muxRes = await runCommand("ffmpeg", args, { timeoutMs: 120_000 });
  if (muxRes.code !== 0 || muxRes.spawnError) {
    return {
      ok: false,
      error: `FFmpeg audio mux failed: ${muxRes.spawnError || muxRes.stderr.slice(-400)}`,
    };
  }

  return { ok: true };
}
