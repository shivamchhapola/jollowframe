import fs from "fs-extra";
import path from "path";
import { spawn, type ChildProcess } from "node:child_process";
import { BASE_DIR, CHANNELS_DIR, isValidId, resolveSafeChild } from "./paths";
import { formatSkillsPromptBlock, loadSkillsForStage } from "./skills";
import { callGatewayContent } from "./production";
import { getVisualPipelineStatus } from "./visual/status";
import { getVideoLook } from "$lib/video-looks";
import type {
  AiCallRecord,
  AiUsage,
  ProductionDocument,
  TimelineManifest,
  VideoCheckSummary,
  VideoIssue,
  VideoRenderProgress,
  VideoSceneReview,
  VideoStatusPayload,
} from "$lib/types/production";

const STATUS_RANK: Record<string, number> = {
  concept: 0,
  scripted: 1,
  audio_ready: 2,
  code_built: 3,
  rendered: 4,
  qc_passed: 5,
  scheduled: 6,
  published: 7,
};

const RENDER_QUALITIES = new Set(["draft", "standard", "high", "max"]);
const CLI_REL = path.join("node_modules", "givemotion", "src", "cli.js");
const MAX_RENDER_LOG = 40;

function getUiRoot(): string {
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, CLI_REL))) return cwd;
  const fromBase = path.join(BASE_DIR, "jollowframe-ui");
  if (fs.existsSync(path.join(fromBase, CLI_REL))) return fromBase;
  return cwd;
}

function getProjectPaths(channelId: string, projectId: string) {
  if (!isValidId(channelId) || !isValidId(projectId)) return null;
  const channelDir = resolveSafeChild(CHANNELS_DIR, channelId);
  if (!channelDir) return null;
  const projectDir = resolveSafeChild(channelDir, "projects", projectId);
  if (!projectDir) return null;
  const reviewDir = path.join(projectDir, "review");
  return {
    channelDir,
    projectDir,
    productionJson: path.join(projectDir, "production.json"),
    timelineJson: path.join(projectDir, "timeline.json"),
    manifestJson: path.join(projectDir, "video.json"),
    compositionHtml: path.join(projectDir, "index.html"),
    assetsDir: path.join(projectDir, "assets"),
    reviewDir,
    checkJson: path.join(reviewDir, "check.json"),
    approvalsJson: path.join(reviewDir, "approvals.json"),
    renderJson: path.join(reviewDir, "render.json"),
    previewDir: path.join(reviewDir, "preview"),
    previewHtml: path.join(reviewDir, "preview", "index.html"),
  };
}

type ProjectPaths = NonNullable<ReturnType<typeof getProjectPaths>>;

function staticBase(channelId: string, projectId: string): string {
  return `/static/channels/${channelId}/projects/${projectId}`;
}

function emptyStatus(error: string): VideoStatusPayload {
  return {
    ok: false,
    error,
    hasComposition: false,
    compositionUrl: null,
    compositionUpdatedAt: null,
    compositionBytes: 0,
    previewUrl: null,
    timeline: null,
    scenes: [],
    check: null,
    render: null,
    output: null,
    technical: null,
    allApproved: false,
    videoLocked: false,
    stale: {
      compositionVsTimeline: false,
      renderVsComposition: false,
      checkVsComposition: false,
      stillsVsComposition: false,
    },
  };
}

function createUsageAccumulator() {
  let calls = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let reasoningTokens = 0;
  let durationMs = 0;
  let hasPrompt = false;
  let hasCompletion = false;
  let hasTotal = false;
  let hasReasoning = false;
  let model = "";
  let requestedModel = "";
  return {
    add(res: { usage?: AiUsage; modelUsed?: string }) {
      if (!res?.usage) return;
      calls++;
      const u = res.usage;
      if (u.promptTokens != null) {
        promptTokens += u.promptTokens;
        hasPrompt = true;
      }
      if (u.completionTokens != null) {
        completionTokens += u.completionTokens;
        hasCompletion = true;
      }
      if (u.totalTokens != null) {
        totalTokens += u.totalTokens;
        hasTotal = true;
      }
      if (u.reasoningTokens != null) {
        reasoningTokens += u.reasoningTokens;
        hasReasoning = true;
      }
      durationMs += Number(u.durationMs || 0);
      if (u.model) model = u.model;
      else if (res.modelUsed) model = res.modelUsed;
      if (u.requestedModel) requestedModel = u.requestedModel;
    },
    count() {
      return calls;
    },
    record(action: string, skillsUsed: string[]): AiCallRecord {
      return {
        model: model || undefined,
        requestedModel: requestedModel || undefined,
        promptTokens: hasPrompt ? promptTokens : undefined,
        completionTokens: hasCompletion ? completionTokens : undefined,
        totalTokens: hasTotal
          ? totalTokens
          : hasPrompt || hasCompletion
            ? promptTokens + completionTokens
            : undefined,
        reasoningTokens: hasReasoning ? reasoningTokens : undefined,
        durationMs: durationMs || undefined,
        action,
        calls,
        skillsUsed,
        at: new Date().toISOString(),
      };
    },
  };
}

async function clearVideoReadyLock(paths: ProjectPaths) {
  const prod = await fs
    .readJson(paths.productionJson)
    .catch(() => null as ProductionDocument | null);
  if (!prod?.video?.locked) return;
  await fs.writeJson(
    paths.productionJson,
    {
      ...prod,
      updatedAt: new Date().toISOString(),
      video: { ...prod.video, locked: false, lockedAt: null },
    },
    { spaces: 2 },
  );
}

// ---------------------------------------------------------------------------
// givemotion CLI process helpers
// ---------------------------------------------------------------------------

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut?: boolean;
  spawnError?: string;
}

function killTree(child: ChildProcess) {
  try {
    if (process.platform === "win32" && child.pid) {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
    } else {
      child.kill("SIGKILL");
    }
  } catch {
    try {
      child.kill();
    } catch {
      /* ignore */
    }
  }
}

function runGivemotion(
  args: string[],
  opts: { timeoutMs?: number; onStderrLine?: (line: string) => void } = {},
): Promise<RunResult> {
  const uiRoot = getUiRoot();
  const cli = path.join(uiRoot, CLI_REL);
  return new Promise((resolve) => {
    if (!fs.existsSync(cli)) {
      resolve({
        code: -1,
        stdout: "",
        stderr: "",
        spawnError: `givemotion CLI not found at ${cli}. Run npm install in jollowframe-ui.`,
      });
      return;
    }
    let child: ChildProcess;
    try {
      child = spawn(process.execPath, [cli, ...args], {
        cwd: uiRoot,
        env: { ...process.env },
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      resolve({
        code: -1,
        stdout: "",
        stderr: "",
        spawnError:
          err instanceof Error ? err.message : "Failed to spawn givemotion.",
      });
      return;
    }

    let stdout = "";
    let stderr = "";
    let stderrRemainder = "";
    let timedOut = false;
    let settled = false;

    const timeout =
      opts.timeoutMs && opts.timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            killTree(child);
          }, opts.timeoutMs)
        : null;

    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
      if (opts.onStderrLine) {
        const combined = stderrRemainder + chunk;
        const lines = combined.split(/\r?\n/);
        stderrRemainder = lines.pop() ?? "";
        for (const line of lines) {
          if (line.trim()) opts.onStderrLine(line);
        }
      }
    });

    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      if (opts.onStderrLine && stderrRemainder.trim())
        opts.onStderrLine(stderrRemainder);
      resolve({ code, stdout, stderr, timedOut });
    };

    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      resolve({ code: -1, stdout, stderr, spawnError: err.message });
    });
    child.on("close", (code) => finish(code));
  });
}

function parseJsonLoose(raw: string): any | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    /* fall through */
  }
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      /* ignore */
    }
  }
  return null;
}

function stderrTail(raw: string, max = 500): string {
  const cleaned = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .filter((l) => {
      try {
        JSON.parse(l);
        return false;
      } catch {
        return true;
      }
    });
  return cleaned.slice(-6).join(" | ").slice(0, max);
}

// ---------------------------------------------------------------------------
// Check parsing
// ---------------------------------------------------------------------------

function mapIssue(raw: any): VideoIssue {
  return {
    severity: String(raw?.severity || "error"),
    code: raw?.code ? String(raw.code) : undefined,
    message: String(raw?.message || raw?.code || "Unknown issue"),
    time: typeof raw?.time === "number" ? raw.time : null,
    until: typeof raw?.until === "number" ? raw.until : null,
    ranges: Array.isArray(raw?.ranges) ? raw.ranges : undefined,
    selector: raw?.selector ? String(raw.selector) : null,
    fix: raw?.fix ? String(raw.fix) : null,
  };
}

function normalizeCheck(raw: any): VideoCheckSummary {
  const issues: VideoIssue[] = Array.isArray(raw?.issues)
    ? raw.issues.map(mapIssue)
    : [];
  const errors =
    typeof raw?.errors === "number"
      ? raw.errors
      : issues.filter((i) => i.severity === "error").length;
  const warnings =
    typeof raw?.warnings === "number"
      ? raw.warnings
      : issues.filter((i) => i.severity === "warning").length;
  const notes =
    typeof raw?.notes === "number"
      ? raw.notes
      : issues.filter((i) => i.severity === "info").length;
  return {
    ok: errors === 0,
    errors,
    warnings,
    notes,
    issues,
  };
}

async function runCheck(compositionHtml: string): Promise<VideoCheckSummary> {
  const res = await runGivemotion(["check", compositionHtml, "--json"], {
    timeoutMs: 9 * 60 * 1000,
  });
  const parsed = parseJsonLoose(res.stdout);
  if (!parsed || typeof parsed !== "object") {
    const reason = res.spawnError
      ? res.spawnError
      : res.timedOut
        ? "givemotion check timed out."
        : `givemotion check did not return a report (exit ${res.code}): ${stderrTail(res.stderr) || res.stdout.slice(-400)}`;
    return {
      ok: false,
      errors: 1,
      warnings: 0,
      notes: 0,
      issues: [
        { severity: "error", code: "check-failed", message: reason, fix: null },
      ],
    };
  }
  return normalizeCheck(parsed);
}

// ---------------------------------------------------------------------------
// Timeline + scene timing helpers
// ---------------------------------------------------------------------------

function deriveOutputFileName(projectId: string, manifest: any): string {
  const existing =
    typeof manifest?.technical?.output_file === "string"
      ? manifest.technical.output_file
      : "";
  if (existing && /^[A-Za-z0-9._-]+\.mp4$/i.test(existing)) return existing;
  const slug = projectId
    .replace(/^\d+[-_]?/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return `${slug || "video"}.mp4`;
}

interface SceneSpan {
  sceneId: number;
  title: string;
  startSec: number;
  endSec: number;
  stillTimeSec: number;
}

function computeSceneSpans(
  doc: ProductionDocument | null,
  timeline: TimelineManifest | null,
): SceneSpan[] {
  const scenes = [...(doc?.avBlueprint?.visual?.scenes || [])].sort(
    (a, b) => a.sceneId - b.sceneId,
  );
  if (scenes.length === 0) return [];
  const totalDuration =
    Number(timeline?.totalDurationSec) > 0
      ? Number(timeline!.totalDurationSec)
      : Math.max(
          1,
          ...(timeline?.clips || []).map((c) => Number(c.endSec) || 0),
          1,
        );

  const cuts = timeline?.sceneCuts || {};
  const cutStarts = new Map<number, number>();
  for (const scene of scenes) {
    const v = Number(cuts[String(scene.sceneId)] ?? cuts[scene.sceneId as any]);
    if (Number.isFinite(v)) cutStarts.set(scene.sceneId, Math.max(0, v));
  }

  // Fallback: derive starts from clips bound to each scene.
  if (cutStarts.size === 0 && timeline?.clips?.length) {
    for (const scene of scenes) {
      const clip = timeline.clips.find((c) => c.sceneId === scene.sceneId);
      if (clip)
        cutStarts.set(scene.sceneId, Math.max(0, Number(clip.startSec) || 0));
    }
  }
  if (cutStarts.size === 0) {
    scenes.forEach((scene, i) => {
      cutStarts.set(scene.sceneId, (totalDuration * i) / scenes.length);
    });
  }

  const starts = scenes.map((scene) => cutStarts.get(scene.sceneId) ?? 0);
  return scenes.map((scene, i) => {
    const startSec = Math.max(
      0,
      Math.min(totalDuration, Number(starts[i]) || 0),
    );
    const nextStart =
      i + 1 < scenes.length ? Number(starts[i + 1]) : totalDuration;
    const endSec = Math.max(
      startSec,
      Math.min(totalDuration, Number(nextStart) || totalDuration),
    );
    const len = Math.max(0, endSec - startSec);
    let stillTimeSec = startSec + len * 0.55;
    if (len > 0.8) {
      stillTimeSec = Math.min(
        endSec - 0.25,
        Math.max(startSec + 0.45, stillTimeSec),
      );
    } else if (len > 0) {
      stillTimeSec = startSec + len * 0.5;
    }
    stillTimeSec =
      Math.round(Math.min(totalDuration, Math.max(0, stillTimeSec)) * 1000) /
      1000;
    return {
      sceneId: scene.sceneId,
      title: scene.title || `Scene ${scene.sceneId}`,
      startSec: Math.round(startSec * 1000) / 1000,
      endSec: Math.round(endSec * 1000) / 1000,
      stillTimeSec,
    };
  });
}

// ---------------------------------------------------------------------------
// Transition vocabulary: map AV Blueprint names to givemotion names
// ---------------------------------------------------------------------------

const GIVEMOTION_TRANSITIONS = new Set([
  "fade",
  "crossfade",
  "slide-left",
  "slide-right",
  "slide-up",
  "slide-down",
  "push-left",
  "push-right",
  "push-up",
  "push-down",
  "cover-left",
  "cover-right",
  "cover-up",
  "cover-down",
  "whip-left",
  "whip-right",
  "whip-up",
  "whip-down",
  "wipe-left",
  "wipe-right",
  "wipe-up",
  "wipe-down",
  "diagonal",
  "clock",
  "zoom",
  "zoom-through",
  "flip",
  "dip",
  "blur",
  "iris",
  "fade-up",
  "morph",
  "band",
  "band-right",
  "band-left",
  "band-up",
  "band-down",
]);

const TRANSITION_ALIASES: Record<string, string> = {
  "fade-in": "fade",
  "fade-out": "fade",
  fadein: "fade",
  fadeout: "fade",
  "cross-fade": "crossfade",
  "crossfade-in": "crossfade",
  "zoom-in": "zoom",
  "zoom-out": "zoom-through",
  zoomthrough: "zoom-through",
  "dip-in": "dip",
  "dip-out": "dip",
  "dip-to-black": "dip",
  "dip-to-white": "dip",
  "blur-in": "blur",
  "blur-out": "blur",
  "iris-in": "iris",
  "iris-out": "iris",
  "flip-in": "flip",
  "flip-out": "flip",
  "clock-in": "clock",
  "clock-out": "clock",
  "band-in": "band-left",
  "band-out": "band-left",
};
for (const dir of ["slide", "push", "cover", "whip", "wipe"]) {
  TRANSITION_ALIASES[`${dir}-in`] = `${dir}-left`;
  TRANSITION_ALIASES[`${dir}-out`] = `${dir}-left`;
}

/** Normalize a blueprint/givemotion transition value, keeping any duration/easing tail. */
function normalizeTransition(raw: string | null | undefined): string {
  const value = String(raw ?? "").trim();
  if (!value || /^(cut|none|hard-cut)$/i.test(value)) return "fade 0.01";
  const m = /^([A-Za-z][A-Za-z0-9_-]*)([\s\S]*)$/.exec(value);
  if (!m) return "fade 0.3";
  const name = m[1].toLowerCase();
  const tail = m[2] || "";
  const mapped = GIVEMOTION_TRANSITIONS.has(name)
    ? name
    : (TRANSITION_ALIASES[name] ?? (name.startsWith("fade") ? "fade" : "fade"));
  return `${mapped}${tail}`.trim();
}

/** Rewrite every data-transition attribute to a valid givemotion transition. */
function sanitizeTransitions(html: string): string {
  return html.replace(
    /(data-transition\s*=\s*)(["'])([^"']*)\2/gi,
    (_full, prefix: string, quote: string, value: string) =>
      `${prefix}${quote}${normalizeTransition(value)}${quote}`,
  );
}

async function sanitizeCompositionFile(paths: ProjectPaths): Promise<boolean> {
  const raw = await fs
    .readFile(paths.compositionHtml, "utf8")
    .catch(() => null);
  if (raw == null) return false;
  const clean = sanitizeTransitions(raw);
  if (clean === raw) return false;
  await fs.writeFile(paths.compositionHtml, clean, "utf8");
  return true;
}

function normalizeStructureAttributes(
  html: string,
  exp: StructureExpectation,
): string {
  let out = String(html || '');

  out = out.replace(/<html\b([^>]*)>/i, (_match, attrs: string) => {
    let clean = attrs;
    for (const [name, value] of [
      ['data-width', String(exp.width)],
      ['data-height', String(exp.height)],
      ['data-fps', String(exp.fps)],
      ['data-duration', String(exp.durationSec)],
      ['data-words', exp.captionsEnabled ? 'assets/words.json' : null],
    ] as Array<[string, string | null]>) {
      if (value == null) continue;
      if (new RegExp(`\\b${name}\\s*=\\s*["'][^"']*["']`, 'i').test(clean)) {
        clean = clean.replace(new RegExp(`\\b${name}\\s*=\\s*["'][^"']*["']`, 'i'), `${name}="${value}"`);
      } else {
        clean += ` ${name}="${value}"`;
      }
    }
    return `<html${clean}>`;
  });

  const cuts = exp.sceneCuts.join(' ');
  out = out.replace(/<(main)\b([^>]*)>/i, (_match, tag: string, attrs: string) => {
    let clean = attrs;
    if (/\bdata-sequence\b/i.test(clean)) {
      if (/\bdata-cuts\s*=\s*["'][^"']*["']/i.test(clean)) {
        clean = clean.replace(/\bdata-cuts\s*=\s*["'][^"']*["']/i, `data-cuts="${cuts}"`);
      } else {
        clean += ` data-cuts="${cuts}"`;
      }
    }
    return `<${tag}${clean}>`;
  });

  return out;
}

function sanitizeSceneVisibility(
  html: string,
  durationSec: number,
  sceneCuts: number[],
): string {
  let out = String(html || "");

  // Some models hide every .scene with initial opacity/visibility CSS and forget
  // to restore it. Remove only those scene-level declarations; keep all other
  // element opacity/visibility animation intact.
  out = out.replace(
    /(\.scene(?:\.active)?)(\s*\{)([^{}]*)(\})/gi,
    (_match, selector: string, open: string, body: string, close: string) => {
      const cleanBody = body
        .replace(/(^|;)\s*(?:opacity|visibility)\s*:[^;}]*(;|$)/gi, "$1")
        .replace(/\s*;\s*;/g, ";");
      return `${selector}${open}${cleanBody}${close}`;
    },
  );

  const cutsJson = JSON.stringify(sceneCuts);
  const duration = Number.isFinite(durationSec) ? durationSec : 0;
  const safetyStyle = `<style id="jollowframe-sequence-safety">
.scene { opacity: 1; }
.scene[data-jollowframe-hidden="true"] { visibility: hidden; }
.scene:not([data-jollowframe-hidden="true"]){ visibility: visible; }
</style>`;
  const safetyScript = `<script id="jollowframe-sequence-safety">
(() => {
  const main = document.querySelector('main[data-sequence]');
  if (!main) return;
  const scenes = Array.from(main.querySelectorAll('.scene'));
  if (!scenes.length) return;
  const cuts = ${cutsJson};
  const duration = ${duration};
  const activate = (t) => {
    let active = 0;
    for (let i = cuts.length - 1; i >= 0; i--) {
      if (t >= cuts[i]) { active = i; break; }
    }
    if (active >= scenes.length) active = scenes.length - 1;
    scenes.forEach((scene, i) => {
      const on = i === active;
      scene.dataset.jollowframeHidden = on ? 'false' : 'true';
      scene.style.visibility = on ? 'visible' : 'hidden';
      scene.style.pointerEvents = on ? 'auto' : 'none';
      scene.style.zIndex = on ? '10' : '1';
    });
  };
  activate(0);
  if (window.gm && typeof window.gm.onFrame === 'function') {
    gm.onFrame((t) => activate(Math.max(0, Math.min(duration, Number(t) || 0))));
  } else {
    let started = performance.now();
    const tick = () => {
      activate(Math.min(duration, (performance.now() - started) / 1000));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
})();
</script>`;

  out = out.replace(/<\/head>/i, `${safetyStyle}\n</head>`);
  out = out.replace(/<\/body>/i, `${safetyScript}\n</body>`);
  if (!/<\/body>/i.test(out)) out += safetyScript;
  return out;
}

// ---------------------------------------------------------------------------
// Composition authoring (LLM + check repair loop)
// ---------------------------------------------------------------------------

function buildCompositionSystemPrompt(skillsBlock: string): string {
  return `You are the senior motion designer and creative technologist at Jollowframe Studio.
You author one complete givemotion composition: a single self-contained HTML file for a vertical short-form video, built from the studio's AV Blueprint, narration timeline and word-timed transcript.

Return ONLY the complete HTML document starting with <!doctype html> and ending with </html>. No markdown fences, no commentary, no JSON wrapper.
Keep the file compact enough for one model response: aim for roughly 450–800 lines (under ~26,000 characters) by reusing CSS classes and helper functions instead of repeating blocks. Never sacrifice the required scenes, captions, audio or polish.
CRITICAL: The video's subject, scene count, titles, narration, on-screen copy and cut times MUST come from the CONTEXT in the user message. The givemotion skill below may contain demo/example code (such as sleep or coffee samples) — never reuse its demo topic, text or timings. If the context and a demo disagree, the context always wins.

HARD CONTRACT (every item must hold):
1. One HTML file at the project root. Reference assets exactly as \`assets/<file>\` (e.g. \`assets/narration.mp3\`, \`assets/music.mp3\`, \`assets/sfx-*.wav\`, \`assets/words.json\`). Use only files listed in the context; never invent or hotlink assets.
2. Root element: \`<html data-width="<resolution[0]>" data-height="<resolution[1]>" data-fps="<fps>" data-duration="<timeline.totalDurationSec>" data-safe-zone="shorts" data-words="assets/words.json">\`.
3. Scenes: one \`<main id="scenes" data-sequence data-cuts="<exact sceneCuts values joined by spaces, in sceneId order>" data-transition="<default transition, e.g. push-left 0.35">\` containing exactly one \`<section class="scene" id="s<sceneId>">\` per blueprint scene in sceneId order (e.g. id="s1" … id="s6"; use these ids as timeline scopes). Per-scene transitions come from each scene's \`transitionInGivemotion\` field (already normalized to valid givemotion names: push-left/right/up/down, cover-*, whip-*, wipe-*, slide-*, fade, fade-up, dip, zoom, zoom-through, blur, iris, flip, clock, crossfade, morph; syntax \`"push-left 0.35"\`). Never write a transition name that is not in that list. Scene content must clearly dramatize that scene's \`title\`, \`heroVisual\`, \`layoutAction\`, \`cameraMove\`, \`focalWord\` and \`motionEnergy\`, with a strong visual hero (custom CSS/SVG/HTML illustration or typographic set piece - never a plain text slide) plus supporting labels/numbers. Each scene must contain a custom illustration built from at least 6-10 SVG/CSS shapes (tree, ring, gauge, chart, arrows, particles, cross-section, etc.) AND at least two supporting annotations (label, number, unit, arrow, callout). A scene that is only a headline, a single line/bar, or just captions is a failure. Each scene should have a dominant focal point, big readable type, a readable hold, and a deliberate exit/hand-over. Avoid static slideshows, tiny text, clipped/overlapping text, and long motionless holds.
4. Audio: \`<audio src="assets/narration.mp3" data-start="0"></audio>\`; \`<audio id="music" src="assets/music.mp3" data-volume="<~music.baseVolume>" data-fade-in="<music.fadeInSec>" data-fade-out="<music.fadeOutSec>" data-duck="<music.duckRatio>" loop></audio>\`; and one \`<audio src="assets/<sfx.fileName>" data-start="<sfx.timeSec>" data-duration="<sfx.durationSec>" data-volume="<sfx.volume>"></audio>\` per timeline SFX cue. If timeline.silenceDrop exists, shape the music bed so it ducks hard around [startSec, endSec] and recovers right after (e.g. a \`data-volume\` time curve on the music element).
5. Captions: implement word-by-word captions from \`assets/words.json\` (array of \`{ word, start, end, lineId, sceneId, speaker }\`) when blueprint.visual.captions.enabled is true. Place a dedicated caption layer near the bottom: \`left:64px; right:64px; bottom:<captions.bottomOffsetPx>px; text-align:center; font-size >= 64px; font-weight: 800; line-height: 1.1; data-check="pace-ignore"\`. Show at most \`captions.wordsPerLine\` words at a time, grouped within a narration line (words share \`lineId\`); highlight the currently spoken word with \`captions.accentHex\` and full opacity while other visible words stay quieter. Build the chunks once after \`fetch('assets/words.json')\` resolves inside \`gm.wait(...)\`, then update the layer inside \`gm.onFrame((t) => ...)\` using video time t. Never show sentence-long captions or let captions overlap scene text.
6. Safe area and layout zones (1080x1920): keep all scene text/graphics inside roughly x 64–1016 and y 170–1200, clear of the top 160px and the bottom caption band (~bottom 360px+). Use explicit, non-overlapping vertical bands:
   - Headline block (eyebrow + title + sub): y 190–560.
   - Hero illustration: y 560–1060, left 64–1016. The hero owns this band — never absolutely position annotation cards on top of the artwork.
   - Supporting annotations (tag / metric / note callouts): either inside the hero SVG as labelled callouts with an opaque backing rect, or in a dedicated row BELOW the hero at y 1060–1200. Do not leave the bottom 35% of the frame empty while cramming the illustration into the top.
   Nothing may be cut by the frame edge or overlap another readable label or the hero's focal subject.
6b. SVG labels: never let an SVG stroke, axis, grid line or shape edge run through SVG <text>. Put an opaque <rect> backing (surface color, opacity 0.95+) directly beneath each SVG text label, or use HTML labels outside the SVG. Only use glyphs the bundled fonts contain — no Unicode arrows/symbols such as → ↑ ↓ (use ASCII "->", "+", "x" or draw an SVG arrow). All on-screen copy must be in English with plain Latin characters — never insert non-English/CJK characters. Avoid pure black fills; use the blueprint surface color with ink strokes.
7. Fonts: only givemotion's bundled fonts — Space Grotesk, Inter, JetBrains Mono, Bebas Neue, Playfair Display, Caveat, Nunito — mapped to blueprint typography (displayFont / bodyFont / monoFont). No Google Fonts, no CDN scripts, no external URLs or network requests.
8. Palette: strictly use the blueprint palette (bg, surface, ink, accent, secondary, danger) and \`captions.accentHex\`. Accent is for emphasis only, not every element.
9. Motion: deterministic and frame-exact (\`gm.timeline\`, \`gm.to\`, \`gm.fromTo\`, \`gm.onFrame\`, CSS animations, \`data-enter\`/\`data-exit\`, \`gm.wait\`, \`gm.random\`, \`gm.burst\` etc. — \`gm\` is injected automatically; write no \`<script src>\` imports). Use explicit time-based choreography with varied easing (fast decelerating entrances, ease-in exits, sine in-out ambient drift) and layered detail (hero move + secondary detail + ambient motion). LIVENESS RULE: every scene must contain continuous looping motion across its whole hold — e.g. \`repeat:-1, yoyo:true\` or \`gm.onFrame\`-driven bubbles rising, droplets falling, a scanning line sweeping the chart, breathing rings, swaying branches, or a sliding highlight — big enough to cover ~1% of the frame. A slow camera scale/float alone does NOT satisfy \`check\` and will be reported as \`still\`. Keep fast exits moderate (move 60–90px over ~0.45s, or add blur) to avoid \`fast-no-blur\`. Animate \`transform\`/\`translate\`/\`scale\`/\`rotate\`/\`opacity\`/\`filter\`/\`clip-path\`, not layout properties.
9b. Timing rule: \`gm.timeline(scope)\`, \`gm.to\` and \`gm.fromTo\` times count from the clip/scene that contains the scope or each target — NOT from the start of the video. Keep every tween time strictly inside that scene's local duration (\`endSec - startSec\` from the context), or author in master video seconds with \`gm.timeline(scope, { global: true })\` (and \`gm.timing('#sN').start/end\` when needed). Never pass master video timestamps into an unscoped timeline on a scene element: \`check\` will report \`timeline-after-clip\` and the tween will never play. PREFERRED PATTERN: give each scene \`<section class="scene" id="s1">…\` an id and write ONE timeline per scene with LOCAL times starting at 0:
\`\`\`js
gm.timeline('#s1').from('#s1 .hero', { opacity: 0, y: 90, duration: 0.8, ease: 'expo.out' }, 0.1).to('#s1 .glow', { scale: 1.2, duration: 2.2, ease: 'sine.inOut' }, 0.4);
gm.timeline('#s2').from('#s2 .hero', { opacity: 0, x: -80, duration: 0.8, ease: 'expo.out' }, 0.1); // 0.1 = local to s2, NOT 2.925
\`\`\`
Use \`gm.timeline('#sN', { global: true })\` only if you deliberately pass master video times. Never use one \`gm.timeline('.scene')\` with master times for all scenes.
10. Mark purely decorative/ghost elements \`aria-hidden="true"\` or \`data-check="ignore"\`; mark intentional overlap/crop \`data-check="overlap-ok"\` / \`crop-ok\` sparingly. Every readable text must stay on screen long enough to read (~1s + 0.25s per word) with no \`short-hold\`, \`text-overlap\`, \`text-clipped\`, \`unsafe-zone\` or \`still\` problems.

When given a check report, fix EVERY error and keep the design strong, then return the complete corrected HTML file (never a diff).

GIVEMOTION SKILL REFERENCE:
${skillsBlock}`;
}

function captionPatternSnippet(doc: ProductionDocument): string {
  const cap = doc.avBlueprint?.visual?.captions;
  const words = Math.max(1, Math.min(6, Number(cap?.wordsPerLine) || 4));
  return `<!-- Proven caption pattern (adapt colors/fonts to the blueprint): -->
<style>
  #captions { position:absolute; left:64px; right:64px; bottom:${Number(cap?.bottomOffsetPx) || 410}px; text-align:center;
    font-family: Inter, system-ui, sans-serif; font-size:78px; font-weight:800; line-height:1.08; letter-spacing:-.02em;
    color:#f0f0f0; z-index:50; pointer-events:none; }
  #captions .cw { display:inline-block; margin:0 .12em; opacity:.55; transition:none; }
  #captions .cw.on { opacity:1; color:${cap?.accentHex || "#f59e0b"}; scale:1.08; }
</style>
<div id="captions" data-check="pace-ignore"></div>
<script>
  const CAP_MAX = ${words};
  let capWords = [];
  let capChunks = [];
  gm.wait(fetch('assets/words.json').then((r) => r.json()).then((words) => {
    capWords = Array.isArray(words) ? words : [];
    // chunk consecutive words of the same lineId into <= CAP_MAX words
    let cur = [];
    for (const w of capWords) {
      const prev = cur[cur.length - 1];
      if (cur.length && (cur.length >= CAP_MAX || (prev && prev.lineId !== w.lineId))) { capChunks.push(cur); cur = []; }
      cur.push(w);
    }
    if (cur.length) capChunks.push(cur);
  }));
  gm.onFrame((t) => {
    const el = document.getElementById('captions');
    // choose the chunk active at time t (small 60ms lead-in, 0.15s tail)
    let active = null;
    for (const chunk of capChunks) {
      const s = chunk[0].start, e = chunk[chunk.length - 1].end;
      if (t >= s - 0.06 && t < e + 0.15) { active = chunk; break; }
    }
    if (!active) { el.innerHTML = ''; return; }
    el.innerHTML = active.map((w) => {
      const on = t >= w.start - 0.06 && t < w.end + 0.04;
      return '<span class="cw' + (on ? ' on' : '') + '">' + String(w.word).replace(/[&<>]/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;' }[c])) + '</span>';
    }).join(' ');
  });
</script>`;
}

function buildCompositionUserPrompt(
  doc: ProductionDocument,
  timeline: TimelineManifest,
  spans: SceneSpan[],
  extraPrompt?: string,
): string {
  const visual = doc.avBlueprint.visual;
  const music = doc.avBlueprint.music;
  const palette = visual.palette;
  const look = getVideoLook(visual.lookId);
  const lookMotion = visual.motion || look?.motion || "";
  const lookName = look?.name || visual.paletteName || visual.lookId || "";
  const lookBestFor = look?.bestFor || "";
  const cutList = spans.map((s) => s.startSec).join(" ");
  const assetNames = [
    "assets/narration.mp3",
    timeline.musicFile || "assets/music.mp3",
    ...timeline.sfx.map((s) => `assets/${s.fileName}`),
    "assets/words.json",
  ];

  const context = {
    project: {
      title: doc.brief.title,
      subject: doc.brief.subject,
      angle: doc.brief.angle,
      format: doc.brief.format,
      hasHumor: doc.brief.hasHumor,
      style: visual.style,
      lookId: visual.lookId || "",
      lookMotion,
      paletteName: visual.paletteName,
      lightingNote: visual.lightingNote || "",
      thumbnailConcept: visual.thumbnailConcept || "",
    },
    technical: {
      width: (visual.resolution && visual.resolution[0]) || 1080,
      height: (visual.resolution && visual.resolution[1]) || 1920,
      fps: Number(visual.fps) || 30,
      totalDurationSec: timeline.totalDurationSec,
      aspect: "9:16 vertical short",
      sceneCutsAttribute: cutList,
      outputFile: "index.html",
      assetFiles: assetNames,
    },
    palette,
    typography: visual.typography,
    captions: visual.captions,
    music: {
      mode: music?.mode,
      mood: music?.mood,
      bpm: music?.bpm,
      musicalKey: music?.musicalKey,
      baseVolume: music?.baseVolume,
      duckRatio: music?.duckRatio,
      fadeInSec: music?.fadeInSec,
      fadeOutSec: music?.fadeOutSec,
      pauseCue: music?.pauseCue?.enabled ? music.pauseCue : null,
      file: timeline.musicFile || "assets/music.mp3",
    },
    silenceDrop: timeline.silenceDrop || null,
    scenes: spans.map((span) => {
      const bp = visual.scenes.find((s) => s.sceneId === span.sceneId);
      const line = doc.narration.lines.find((l) => l.sceneId === span.sceneId);
      const clip = timeline.clips.find((c) => c.sceneId === span.sceneId);
      return {
        sceneId: span.sceneId,
        startSec: span.startSec,
        endSec: span.endSec,
        durationSec: Math.round((span.endSec - span.startSec) * 1000) / 1000,
        title: bp?.title || span.title,
        heroVisual: bp?.heroVisual || "",
        layoutAction: bp?.layoutAction || "",
        cameraMove: bp?.cameraMove || "push",
        transitionInFromBlueprint: bp?.transitionIn || "push-left 0.35",
        transitionInGivemotion: normalizeTransition(
          bp?.transitionIn || "push-left 0.35",
        ),
        motionEnergy: bp?.motionEnergy || "brisk",
        focalWord: bp?.focalWord || "",
        notes: bp?.notes || "",
        narrationLine: line?.text || clip?.text || "",
        narrationOnScreenText: line?.onScreenText || "",
        speechStartSec: clip?.startSec ?? null,
        speechEndSec: clip?.endSec ?? null,
      };
    }),
    sfx: timeline.sfx.map((s) => ({
      fileName: s.fileName,
      assetPath: `assets/${s.fileName}`,
      timeSec: s.timeSec,
      durationSec: s.durationSec,
      volume: s.volume,
      category: s.category,
      lineId: s.lineId || null,
      triggerWord: s.triggerWord,
    })),
    narrationLines: doc.narration.lines.map((l) => ({
      id: l.id,
      sceneId: l.sceneId,
      role: l.role,
      speaker: l.speaker,
      text: l.text,
      onScreenText: l.onScreenText || "",
    })),
  };

  return `Author the givemotion composition HTML for this video.

CONTEXT (JSON):
${JSON.stringify(context, null, 2)}

REQUIREMENTS FOR THIS RENDER:
- Exactly ${spans.length} scenes, one per sceneId above, using data-sequence and data-cuts="${cutList}" (cut times in seconds).
- Total duration exactly ${timeline.totalDurationSec}s at ${context.technical.fps}fps, ${context.technical.width}x${context.technical.height}.
- Every asset path is relative to the project root: ${assetNames.join(", ")}.
- Narration is one master track (assets/narration.mp3); sync scene beats and on-screen motion to the speech start/end and SFX cue times above.
- Music bed: assets/music.mp3 around volume ${music?.baseVolume ?? 0.28}, duck ${music?.duckRatio ?? 0.25}, fade in ${music?.fadeInSec ?? 0.2}s / out ${music?.fadeOutSec ?? 1}s.${timeline.silenceDrop ? ` Silence drop: duck the music hard from ${timeline.silenceDrop.startSec}s to ${timeline.silenceDrop.endSec}s (to about ${timeline.silenceDrop.duckToVolume}) and back.` : ""}
- Captions: ${visual.captions?.enabled === false ? "disabled by the blueprint (do not add captions)." : `enabled — max ${context.captions.wordsPerLine} words per line, position bottom, bottom offset ${context.captions.bottomOffsetPx}px, accent ${context.captions.accentHex}.`}
- Use the bundled fonts: display "${visual.typography.displayFont}", body "${visual.typography.bodyFont}", mono "${visual.typography.monoFont}".
- Palette: bg ${palette.bg}, surface ${palette.surface}, ink ${palette.ink}, accent ${palette.accent}, secondary ${palette.secondary}, danger ${palette.danger}.
${lookName ? `- Look: ${lookName}${lookBestFor ? ` (${lookBestFor})` : ""}. Motion personality: ${lookMotion || "match the scene energy"}.` : ""}
${extraPrompt?.trim() ? `\nEXTRA DIRECTION FROM THE EDITOR:\n${extraPrompt.trim()}\n` : ""}
DESIGN BAR:
- Think like a top motion-design studio: custom vector/shape illustrations built in HTML/SVG/CSS (not emoji, not stock icons), cohesive art direction, one clear hero per scene, intentional choreography, smooth scene-to-scene transitions, and ambient life so the frame never freezes.
- Choreograph by hand with gm.timeline / gm.onFrame: explicit times, staggered entrances, holds that breathe, decisive exits, contrast between fast and slow.
- Every scene must visually explain its narration beat; avoid generic layouts and avoid repeating the same template without variation.
- No text may be cut off, overlap other text or the hero artwork, fall into the unsafe top/bottom zones, or compete with the caption band. Keep the three vertical bands (headline / hero / annotations) strictly separated as specified in the HARD CONTRACT.
- Make every scene feel alive for its full duration with a continuous looping motion (bubbles, droplets, scan line, rings, sway, particles) — not just an intro animation followed by a slow zoom.
- Before returning, self-audit the HTML: scene count and data-cuts match the timeline; each scene id is unique and used as its timeline scope; no SVG line crosses SVG text; no missing glyphs; no label overlaps the artwork.

${visual.captions?.enabled === false ? "" : captionPatternSnippet(doc)}

Return the complete \`<!doctype html>\` HTML document only.`;
}

function buildRepairPrompt(
  previousHtml: string,
  check: VideoCheckSummary,
  attempt: number,
  warningsOnly = false,
): string {
  const errors = check.issues
    .filter((i) => i.severity === "error")
    .slice(0, 25);
  const warnings = check.issues
    .filter((i) => i.severity === "warning")
    .slice(0, 16);
  const issueList = [...errors, ...warnings].map((i) => ({
    severity: i.severity,
    code: i.code,
    time: i.time ?? null,
    until: i.until ?? null,
    selector: i.selector ?? null,
    message: i.message,
    fix: i.fix ?? null,
  }));
  const headline = warningsOnly
    ? `The givemotion check passed with 0 errors, but it still reports ${check.warnings} warning(s). This is polish pass ${attempt}. Fix as many warnings as you can WITHOUT introducing errors, breaking the structure/timings or weakening the design. Keep the palette, fonts, audio, captions, scene content and working animation intact. Pay special attention to timeline-after-clip warnings: every gm.timeline/gm.to/gm.fromTo tween must use times relative to its scene/scope (or pass { global: true } to use video time).`
    : `The givemotion check report for your composition found ${check.errors} error(s) and ${check.warnings} warning(s). This is repair pass ${attempt}. Fix EVERY error (and every warning you can without weakening the design). Keep all original art direction, palette, fonts, timings, audio, captions and scene content intact. Never change the scene subjects, scene order, data-cuts, data-duration or the captions contract to work around an issue.`;
  return `${headline}

Return the complete corrected HTML document only (no commentary, no markdown fences), starting with <!doctype html> and ending with </html>.

CHECK ISSUES (JSON):
${JSON.stringify(issueList, null, 2)}

CURRENT HTML:
${previousHtml}`;
}

function extractHtmlDocument(raw: string): string | null {
  let s = String(raw || "")
    .replace(/<think[\s\S]*?<\/think>/gi, "")
    .trim();
  if (!s) return null;

  // Prefer the largest fenced HTML block if the answer arrived in a code fence.
  const fenceRe = /```(?:html|HTML)?\s*([\s\S]*?)```/g;
  let bestFence = "";
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(s))) {
    const block = m[1].trim();
    if (/<html[\s>]/i.test(block) && block.length > bestFence.length)
      bestFence = block;
  }
  if (bestFence) s = bestFence;

  const lower = s.toLowerCase();
  const startIdxMatch = /<!doctype\s+html/i.exec(s) || /<html[\s>]/i.exec(s);
  if (!startIdxMatch) return null;
  const start = startIdxMatch.index;
  const end = lower.lastIndexOf("</html>");
  if (end > start) s = s.slice(start, end + "</html>".length);
  else s = s.slice(start);
  if (!/<html[\s>]/i.test(s) || !/<\/html>/i.test(s)) return null;
  return `${s.trim()}\n`;
}

// ---------------------------------------------------------------------------
// Structural contract validation (blueprint/timeline sync that check cannot see)
// ---------------------------------------------------------------------------

interface StructureExpectation {
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  sceneCuts: number[];
  captionsEnabled: boolean;
}

function structureExpectation(
  doc: ProductionDocument,
  timeline: TimelineManifest,
  spans: SceneSpan[],
): StructureExpectation {
  const visual = doc.avBlueprint?.visual;
  return {
    width: Number(visual?.resolution?.[0]) || 1080,
    height: Number(visual?.resolution?.[1]) || 1920,
    fps: Number(visual?.fps) || 30,
    durationSec: Math.round(Number(timeline.totalDurationSec) * 1000) / 1000,
    sceneCuts: spans.map((s) => Math.round(s.startSec * 1000) / 1000),
    captionsEnabled: visual?.captions?.enabled !== false,
  };
}

function validateCompositionStructure(
  html: string,
  exp: StructureExpectation,
): VideoIssue[] {
  const issues: VideoIssue[] = [];
  const push = (code: string, message: string, fix: string) =>
    issues.push({
      severity: "error",
      code,
      message,
      fix,
      time: null,
      until: null,
      selector: "<html>",
    });

  const htmlTag = /<html\b[^>]*>/i.exec(html)?.[0] || "";
  const mainTag = /<main\b[^>]*>/i.exec(html)?.[0] || "";
  const attr = (tag: string, name: string) => {
    const m = new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag);
    return m ? m[1].trim() : null;
  };

  const sceneSections =
    html.match(
      /<section\b[^>]*class\s*=\s*["'][^"']*\bscene\b[^"']*["'][^>]*>/gi,
    ) || [];
  if (sceneSections.length !== exp.sceneCuts.length) {
    push(
      "wrong-scene-count",
      `Composition has ${sceneSections.length} <section class="scene"> element(s); the AV Blueprint has ${exp.sceneCuts.length} scenes.`,
      `Author exactly ${exp.sceneCuts.length} scene sections, one per blueprint scene in sceneId order.`,
    );
  }

  const cutsRaw = attr(mainTag, "data-cuts") || attr(htmlTag, "data-cuts");
  if (!cutsRaw) {
    push(
      "missing-cuts",
      "<main data-sequence> is missing data-cuts.",
      `Set data-cuts="${exp.sceneCuts.join(" ")}" on the <main data-sequence> element.`,
    );
  } else {
    const cuts = cutsRaw
      .split(/[\s,]+/)
      .map(Number)
      .filter((n) => Number.isFinite(n));
    const mismatch =
      cuts.length !== exp.sceneCuts.length ||
      cuts.some((c, i) => Math.abs(c - exp.sceneCuts[i]) > 0.05);
    if (mismatch) {
      push(
        "wrong-cuts",
        `data-cuts is "${cutsRaw}" but the narration timeline cuts are "${exp.sceneCuts.join(" ")}".`,
        `Set data-cuts="${exp.sceneCuts.join(" ")}" — ${exp.sceneCuts.length} cut time(s) in seconds, matching the timeline scene cuts.`,
      );
    }
  }

  const dur = attr(htmlTag, "data-duration");
  if (!dur || Math.abs(Number(dur) - exp.durationSec) > 0.12) {
    push(
      "wrong-duration",
      `<html data-duration> is ${dur ?? "missing"}; the master timeline is ${exp.durationSec}s.`,
      `Set data-duration="${exp.durationSec}" on <html>.`,
    );
  }
  const width = Number(attr(htmlTag, "data-width"));
  const height = Number(attr(htmlTag, "data-height"));
  if (width !== exp.width || height !== exp.height) {
    push(
      "wrong-size",
      `<html data-width/data-height> is ${attr(htmlTag, "data-width") ?? "missing"}x${attr(htmlTag, "data-height") ?? "missing"}; expected ${exp.width}x${exp.height}.`,
      `Set data-width="${exp.width}" data-height="${exp.height}" on <html>.`,
    );
  }
  const fps = Number(attr(htmlTag, "data-fps"));
  if (fps !== exp.fps) {
    push(
      "wrong-fps",
      `<html data-fps> is ${attr(htmlTag, "data-fps") ?? "missing"}; expected ${exp.fps}.`,
      `Set data-fps="${exp.fps}" on <html>.`,
    );
  }
  if (exp.captionsEnabled) {
    const wordsAttr = attr(htmlTag, "data-words");
    if (wordsAttr !== "assets/words.json") {
      push(
        "missing-words-attr",
        `<html data-words> is ${wordsAttr ? `"${wordsAttr}"` : "missing"}; captions are enabled.`,
        'Set data-words="assets/words.json" on <html> and render word-timed captions from it.',
      );
    }
  }
  return issues;
}

const BLOCKING_WARNING_CODES = new Set([
  "timeline-after-clip",
  "timeline-no-target",
  "css-scale-vs-tween",
  "script-error",
  "console-error",
]);

async function evaluateComposition(
  paths: ProjectPaths,
  html: string,
  exp: StructureExpectation,
): Promise<VideoCheckSummary> {
  const base = await runCheck(paths.compositionHtml);
  // Broken choreography (tweens that never play / missing targets / script errors) must be
  // repaired before stills are captured, even when givemotion reports them as warnings.
  const issues: VideoIssue[] = base.issues.map((issue) =>
    issue.severity !== "error" &&
    issue.code &&
    BLOCKING_WARNING_CODES.has(issue.code)
      ? { ...issue, severity: "error" }
      : issue,
  );
  const structural = validateCompositionStructure(html, exp);
  const allIssues = [...structural, ...issues];
  const errors = allIssues.filter((i) => i.severity === "error").length;
  const warnings = allIssues.filter((i) => i.severity === "warning").length;
  const notes = allIssues.filter(
    (i) => i.severity !== "error" && i.severity !== "warning",
  ).length;
  return {
    ...base,
    ok: errors === 0,
    errors,
    warnings,
    notes,
    issues: allIssues,
  };
}

async function writeCompositionHtml(paths: ProjectPaths, html: string) {
  await fs.writeFile(paths.compositionHtml, html, "utf8");
}

async function resetReviewArtifacts(
  paths: ProjectPaths,
  opts: { keepPreview?: boolean } = {},
) {
  await fs.remove(paths.approvalsJson);
  await fs.remove(paths.checkJson);
  await fs.remove(paths.renderJson);
  if (!opts.keepPreview) await fs.remove(paths.previewDir);
  const entries = await fs.readdir(paths.reviewDir).catch(() => [] as string[]);
  for (const name of entries) {
    if (/^scene-\d+\.png$/i.test(name) || /^sheet\.png$/i.test(name)) {
      await fs.remove(path.join(paths.reviewDir, name)).catch(() => {});
    }
  }
}

async function bumpManifestStatus(paths: ProjectPaths, minStatus: string) {
  const manifest = await fs.readJson(paths.manifestJson).catch(() => null);
  if (!manifest) return null;
  const current = String(manifest.status || "concept");
  if ((STATUS_RANK[current] ?? 0) < (STATUS_RANK[minStatus] ?? 0)) {
    const next = { ...manifest, status: minStatus };
    await fs.writeJson(paths.manifestJson, next, { spaces: 2 });
    return next;
  }
  return manifest;
}

export interface ComposeVideoResult {
  ok: boolean;
  composed: boolean;
  error?: string;
  message?: string;
  modelUsed?: string | null;
  repairAttempts?: number;
  check?: VideoCheckSummary | null;
  stillsError?: string | null;
  previewError?: string | null;
  usage?: AiCallRecord | null;
}

export async function composeVideo(
  channelId: string,
  projectId: string,
  options: {
    doc?: ProductionDocument | null;
    model?: string;
    extraPrompt?: string;
    maxRepairAttempts?: number;
  } = {},
): Promise<ComposeVideoResult> {
  const paths = getProjectPaths(channelId, projectId);
  if (!paths)
    return {
      ok: false,
      composed: false,
      error: "Invalid channel or project ID.",
    };

  const [timeline, diskDoc, audioExists, wordsExists] = await Promise.all([
    fs
      .readJson(paths.timelineJson)
      .catch(() => null as TimelineManifest | null),
    fs
      .readJson(paths.productionJson)
      .catch(() => null as ProductionDocument | null),
    fs.pathExists(path.join(paths.assetsDir, "narration.mp3")),
    fs.pathExists(path.join(paths.assetsDir, "words.json")),
  ]);
  const doc = options.doc || diskDoc;
  if (!doc)
    return {
      ok: false,
      composed: false,
      error: "Production document not found.",
    };
  if (!timeline || !(Number(timeline.totalDurationSec) > 0)) {
    return {
      ok: false,
      composed: false,
      error:
        "Audio timeline not found. Assemble narration in the Audio tab before authoring the composition.",
    };
  }
  if (!audioExists) {
    return {
      ok: false,
      composed: false,
      error:
        "assets/narration.mp3 is missing. Run the Audio tab assembly first.",
    };
  }
  if (!wordsExists) {
    return {
      ok: false,
      composed: false,
      error: "assets/words.json is missing. Run the Audio tab assembly first.",
    };
  }
  const spans = computeSceneSpans(doc, timeline);
  if (spans.length === 0) {
    return {
      ok: false,
      composed: false,
      error: "No scenes in the AV Blueprint. Generate the AV Blueprint first.",
    };
  }

  const skills = await loadSkillsForStage(
    "video",
    channelId,
    (doc.brief.format as
      | "facts_explainer"
      | "serialized_interactive"
      | "general_shorts") || "facts_explainer",
  ).catch(() => []);
  const skillIds = skills.map((s) => s.id);
  const system = buildCompositionSystemPrompt(
    formatSkillsPromptBlock(skills) || "(skill file unavailable)",
  );
  const baseUser = buildCompositionUserPrompt(
    doc,
    timeline,
    spans,
    options.extraPrompt,
  );
  const expect = structureExpectation(doc, timeline, spans);
  const maxRepairs = Math.max(0, Math.min(3, options.maxRepairAttempts ?? 3));

  let html = "";
  let modelUsed: string | null = null;
  let repairAttempts = 0;
  let check: VideoCheckSummary | null = null;
  const usage = createUsageAccumulator();
  const callOpts = {
    model: options.model,
    stage: "video" as const,
    temperature: 0.55,
    maxTokens: 16000,
    timeoutMs: 8 * 60 * 1000,
  };

  // Initial authoring call
  const first = await callGatewayContent(system, baseUser, callOpts);
  usage.add(first);
  if (!first.ok || !first.content) {
    return {
      ok: false,
      composed: false,
      error: first.error || "The model returned an empty composition.",
      usage: usage.count() ? usage.record("video.compose", skillIds) : null,
    };
  }
  modelUsed = first.modelUsed || null;
  let raw = first.content;
  await fs.ensureDir(paths.reviewDir);
  await fs.writeFile(
    path.join(paths.reviewDir, "llm-response-1.txt"),
    raw,
    "utf8",
  );
  await fs.writeJson(
    path.join(paths.reviewDir, "llm-response-1.json"),
    {
      modelUsed: first.modelUsed || null,
      finishReason: first.finishReason || null,
      usage: first.usage || null,
      capturedAt: new Date().toISOString(),
    },
    { spaces: 2 },
  );
  // If the model hit its output-token limit mid-document, ask it to continue where it stopped.
  for (let cont = 0; cont < 3 && !extractHtmlDocument(raw); cont++) {
    const looksLikeHtml = /<html[\s>]/i.test(raw);
    const cutOff =
      (cont === 0 ? first.finishReason : undefined) === "length" ||
      (looksLikeHtml && !/<\/html>/i.test(raw));
    if (!looksLikeHtml || !cutOff) break;
    const more = await callGatewayContent(
      system,
      "Your previous answer was cut off because of the output length limit. Continue the SAME HTML document from the exact character where you stopped. Output ONLY the remaining characters through the closing </html> tag — no repetition, no commentary, no markdown fences.",
      { ...callOpts, assistantPrefix: raw },
    );
    usage.add(more);
    if (!more.ok || !more.content) break;
    raw += more.content;
    await fs.writeFile(
      path.join(paths.reviewDir, `llm-response-cont-${cont + 1}.txt`),
      more.content,
      "utf8",
    );
    modelUsed = more.modelUsed || modelUsed;
  }
  if (raw.length > 90000)
    raw = raw.slice(0, raw.lastIndexOf("</html>") + "</html>".length);
  const extracted = extractHtmlDocument(raw);
  if (!extracted) {
    const snippet = String(raw || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 280);
    return {
      ok: false,
      composed: false,
      error:
        `The model (${modelUsed || "auto"}) did not return a complete HTML document — it answered with: “${snippet}${snippet.length >= 280 ? "…" : ""}”. ` +
        "Pick a stronger model with a larger output budget and try again.",
      modelUsed,
      usage: usage.count() ? usage.record("video.compose", skillIds) : null,
    };
  }
  html = sanitizeSceneVisibility(
    sanitizeTransitions(normalizeStructureAttributes(extracted, expect)),
    timeline.totalDurationSec,
    spans.map((s) => s.startSec),
  );
  await fs.ensureDir(paths.reviewDir);
  await resetReviewArtifacts(paths);
  await clearVideoReadyLock(paths);
  await writeCompositionHtml(paths, html);

  // Check + repair loop (structural sync + givemotion check)
  check = await evaluateComposition(paths, html, expect);
  let lastRepairError: string | null = null;
  for (let attempt = 1; !check.ok && attempt <= maxRepairs; attempt++) {
    repairAttempts = attempt;
    const repair = await callGatewayContent(
      system,
      buildRepairPrompt(html, check, attempt),
      callOpts,
    );
    usage.add(repair);
    if (!repair.ok || !repair.content) {
      lastRepairError = repair.error || "empty response";
      break;
    }
    const fixed = extractHtmlDocument(repair.content);
    if (!fixed) continue;
    await fs.writeFile(
      path.join(paths.reviewDir, `llm-repair-${attempt}.txt`),
      repair.content,
      "utf8",
    );
    html = sanitizeSceneVisibility(
      sanitizeTransitions(normalizeStructureAttributes(fixed, expect)),
      timeline.totalDurationSec,
      spans.map((s) => s.startSec),
    );
    modelUsed = repair.modelUsed || modelUsed;
    await writeCompositionHtml(paths, html);
    check = await evaluateComposition(paths, html, expect);
  }
  if (lastRepairError) {
    check = {
      ...check,
      issues: [
        ...check.issues,
        {
          severity: "warning",
          code: "repair-call-failed",
          message: `Repair pass ${repairAttempts} failed: ${lastRepairError}`,
        },
      ],
    };
  }

  // One warning-polish pass when check passes with warnings; keep it only if strictly better.
  if (check.ok && check.warnings > 0 && repairAttempts < maxRepairs) {
    const attempt = repairAttempts + 1;
    const prevHtml = html;
    const prevCheck = check;
    const polish = await callGatewayContent(
      system,
      buildRepairPrompt(html, check, attempt, true),
      callOpts,
    );
    usage.add(polish);
    const fixed =
      polish.ok && polish.content ? extractHtmlDocument(polish.content) : null;
    if (fixed) {
      repairAttempts = attempt;
      const clean = sanitizeTransitions(fixed);
      await writeCompositionHtml(paths, clean);
      const next = await evaluateComposition(paths, clean, expect);
      if (next.ok && next.warnings < prevCheck.warnings) {
        html = clean;
        modelUsed = polish.modelUsed || modelUsed;
        check = next;
      } else {
        await writeCompositionHtml(paths, prevHtml);
        check = prevCheck;
      }
    }
  }

  const composeUsage = usage.count()
    ? usage.record("video.compose", skillIds)
    : null;
  const composedStat = await fs.stat(paths.compositionHtml).catch(() => null);
  const checkRecord: VideoCheckSummary = {
    ...check,
    ranAt: new Date().toISOString(),
    compositionMtimeMs: composedStat ? Math.round(composedStat.mtimeMs) : null,
    attempts: repairAttempts + 1,
    modelUsed,
    usage: composeUsage,
  };
  await fs.writeJson(paths.checkJson, checkRecord, { spaces: 2 });
  await bumpManifestStatus(paths, "code_built");

  let stillsError: string | null = null;
  let previewError: string | null = null;
  if (check.ok) {
    try {
      const stills = await generateSceneStills(channelId, projectId);
      if (!stills.ok)
        stillsError = stills.error || "Could not generate scene stills.";
    } catch (err) {
      stillsError =
        err instanceof Error ? err.message : "Could not generate scene stills.";
    }
    try {
      const preview = await buildPlayablePreview(channelId, projectId);
      if (!preview.ok) previewError = preview.error || null;
    } catch (err) {
      previewError =
        err instanceof Error
          ? err.message
          : "Could not bundle playable preview.";
    }
  }

  if (!check.ok) {
    return {
      ok: false,
      composed: true,
      error: `Composition authored, but givemotion check still reports ${check.errors} error(s) and ${check.warnings} warning(s). Review the issues and repair.`,
      message: `Authored index.html via ${modelUsed || options.model || "auto"} (check found ${check.errors} error(s)).`,
      modelUsed,
      repairAttempts,
      check: checkRecord,
      stillsError,
      previewError,
      usage: composeUsage,
    };
  }

  return {
    ok: true,
    composed: true,
    message: `Authored index.html via ${modelUsed || options.model || "auto"} - check passed (${check.warnings} warning(s)), ${spans.length} scene stills ready for review.`,
    modelUsed,
    repairAttempts,
    check: checkRecord,
    stillsError,
    previewError,
    usage: composeUsage,
  };
}

export async function recheckComposition(
  channelId: string,
  projectId: string,
): Promise<{
  ok: boolean;
  error?: string;
  check?: VideoCheckSummary;
  previewError?: string | null;
}> {
  const paths = getProjectPaths(channelId, projectId);
  if (!paths) return { ok: false, error: "Invalid channel or project ID." };
  if (!(await fs.pathExists(paths.compositionHtml))) {
    return {
      ok: false,
      error: "No composition HTML found. Author a composition first.",
    };
  }
  await sanitizeCompositionFile(paths);
  const [html, doc, timeline] = await Promise.all([
    fs.readFile(paths.compositionHtml, "utf8").catch(() => ""),
    fs
      .readJson(paths.productionJson)
      .catch(() => null as ProductionDocument | null),
    fs
      .readJson(paths.timelineJson)
      .catch(() => null as TimelineManifest | null),
  ]);
  const spans = computeSceneSpans(doc, timeline);
  const check =
    doc && timeline && spans.length > 0
      ? await evaluateComposition(
          paths,
          html,
          structureExpectation(doc, timeline, spans),
        )
      : await runCheck(paths.compositionHtml);
  const previous = await fs.readJson(paths.checkJson).catch(() => null);
  const checkedStat = await fs.stat(paths.compositionHtml).catch(() => null);
  const record: VideoCheckSummary = {
    ...check,
    ranAt: new Date().toISOString(),
    compositionMtimeMs: checkedStat ? Math.round(checkedStat.mtimeMs) : null,
    attempts: previous?.attempts ?? 1,
    modelUsed: previous?.modelUsed ?? null,
    usage: previous?.usage ?? null,
  };
  await fs.ensureDir(paths.reviewDir);
  await fs.writeJson(paths.checkJson, record, { spaces: 2 });
  // Keep the playable preview bundle in sync with the checked composition (e.g. after a manual edit).
  let previewError: string | null = null;
  if (check.ok) {
    try {
      const preview = await buildPlayablePreview(channelId, projectId);
      if (!preview.ok) previewError = preview.error || null;
    } catch (err) {
      previewError =
        err instanceof Error
          ? err.message
          : "Could not bundle playable preview.";
    }
  }
  return { ok: true, check: record, previewError };
}

// ---------------------------------------------------------------------------
// Scene stills + approval workflow
// ---------------------------------------------------------------------------

export async function generateSceneStills(
  channelId: string,
  projectId: string,
  options: { sceneId?: number } = {},
): Promise<{
  ok: boolean;
  error?: string;
  sheetUrl?: string | null;
  stills?: Array<{ sceneId: number; timeSec: number; url: string }>;
}> {
  const paths = getProjectPaths(channelId, projectId);
  if (!paths) return { ok: false, error: "Invalid channel or project ID." };
  if (!(await fs.pathExists(paths.compositionHtml))) {
    return {
      ok: false,
      error: "No composition HTML found. Author a composition first.",
    };
  }
  const [doc, timeline] = await Promise.all([
    fs
      .readJson(paths.productionJson)
      .catch(() => null as ProductionDocument | null),
    fs
      .readJson(paths.timelineJson)
      .catch(() => null as TimelineManifest | null),
  ]);
  const spans = computeSceneSpans(doc, timeline);
  if (spans.length === 0) return { ok: false, error: "No scenes to snapshot." };

  const single = options.sceneId != null;
  const targets = single
    ? spans.filter((s) => s.sceneId === options.sceneId)
    : spans;
  if (targets.length === 0)
    return { ok: false, error: `Scene ${options.sceneId} not found.` };

  await fs.ensureDir(paths.reviewDir);
  const base = staticBase(channelId, projectId);
  const written: Array<{ sceneId: number; timeSec: number; url: string }> = [];

  if (single) {
    const scene = targets[0];
    const outAbs = path.join(paths.reviewDir, `scene-${scene.sceneId}.png`);
    await fs.remove(outAbs);
    const res = await runGivemotion(
      [
        "still",
        paths.compositionHtml,
        "-t",
        String(scene.stillTimeSec),
        "-o",
        outAbs,
        "--json",
      ],
      { timeoutMs: 180000 },
    );
    const parsed = parseJsonLoose(res.stdout);
    const exists = await fs.pathExists(outAbs);
    if ((res.code !== 0 && !exists) || !exists) {
      const detail =
        parsed?.problems
          ?.map((p: any) => p.message)
          .filter(Boolean)
          .join("; ") ||
        stderrTail(res.stderr) ||
        `exit ${res.code}`;
      return {
        ok: false,
        error: `Could not render scene ${scene.sceneId} still: ${detail}`,
      };
    }
    const stat = await fs.stat(outAbs);
    written.push({
      sceneId: scene.sceneId,
      timeSec: scene.stillTimeSec,
      url: `${base}/review/scene-${scene.sceneId}.png?v=${Math.round(stat.mtimeMs)}`,
    });
    return { ok: true, stills: written, sheetUrl: null };
  }

  // All scenes in one browser session via snapshot.
  const times = targets.map((t) => t.stillTimeSec);
  const before = new Set(
    await fs.readdir(paths.reviewDir).catch(() => [] as string[]),
  );
  const res = await runGivemotion(
    [
      "snapshot",
      paths.compositionHtml,
      "--times",
      times.join(","),
      "-o",
      paths.reviewDir,
      "--json",
    ],
    { timeoutMs: 6 * 60 * 1000 },
  );
  const parsed = parseJsonLoose(res.stdout);
  const files: string[] = Array.isArray(parsed?.files)
    ? parsed.files.map(String)
    : [];
  if (res.code !== 0 || files.length < targets.length) {
    const detail = stderrTail(res.stderr) || `exit ${res.code}`;
    return {
      ok: false,
      error: `Could not snapshot scenes: ${detail}`,
    };
  }
  for (let i = 0; i < targets.length; i++) {
    const scene = targets[i];
    const src = files[i];
    const dest = path.join(paths.reviewDir, `scene-${scene.sceneId}.png`);
    if (src && (await fs.pathExists(src))) {
      await fs.remove(dest);
      await fs.move(src, dest, { overwrite: true });
    }
    if (!(await fs.pathExists(dest))) continue;
    const stat = await fs.stat(dest);
    written.push({
      sceneId: scene.sceneId,
      timeSec: scene.stillTimeSec,
      url: `${base}/review/scene-${scene.sceneId}.png?v=${Math.round(stat.mtimeMs)}`,
    });
  }
  // Remove any time-named leftovers from this snapshot run.
  const after = await fs.readdir(paths.reviewDir).catch(() => [] as string[]);
  for (const f of after) {
    if (!before.has(f) && /^t[0-9_.]+s\.png$/i.test(f)) {
      await fs.remove(path.join(paths.reviewDir, f)).catch(() => {});
    }
  }
  if (written.length < targets.length) {
    return {
      ok: false,
      error: `Only ${written.length} of ${targets.length} scene stills were written.`,
      stills: written,
    };
  }
  const sheetAbs = path.join(paths.reviewDir, "sheet.png");
  const sheetStat = await fs.stat(sheetAbs).catch(() => null);
  return {
    ok: true,
    stills: written,
    sheetUrl: sheetStat
      ? `${base}/review/sheet.png?v=${Math.round(sheetStat.mtimeMs)}`
      : null,
  };
}

export async function buildPlayablePreview(
  channelId: string,
  projectId: string,
): Promise<{ ok: boolean; error?: string; previewUrl?: string }> {
  const paths = getProjectPaths(channelId, projectId);
  if (!paths) return { ok: false, error: "Invalid channel or project ID." };
  if (!(await fs.pathExists(paths.compositionHtml))) {
    return { ok: false, error: "No composition HTML found." };
  }
  await fs.remove(paths.previewDir);
  const res = await runGivemotion(
    ["bundle", paths.compositionHtml, "-o", paths.previewDir, "--json"],
    { timeoutMs: 120000 },
  );
  if (res.code !== 0 || !(await fs.pathExists(paths.previewHtml))) {
    return {
      ok: false,
      error:
        stderrTail(res.stderr) ||
        `givemotion bundle failed (exit ${res.code}).`,
    };
  }
  const stat = await fs.stat(paths.previewHtml);
  return {
    ok: true,
    previewUrl: `${staticBase(channelId, projectId)}/review/preview/index.html?v=${Math.round(stat.mtimeMs)}`,
  };
}

interface ApprovalsFile {
  approvals: Record<
    string,
    { approved: boolean; stillMtimeMs: number; at: string; note?: string }
  >;
}

export async function setSceneApproval(
  channelId: string,
  projectId: string,
  sceneId: number,
  approved: boolean,
  note?: string,
): Promise<{ ok: boolean; error?: string }> {
  const paths = getProjectPaths(channelId, projectId);
  if (!paths) return { ok: false, error: "Invalid channel or project ID." };
  if (!Number.isFinite(sceneId))
    return { ok: false, error: "Invalid sceneId." };
  const data = (await fs
    .readJson(paths.approvalsJson)
    .catch(() => null)) as ApprovalsFile | null;
  const approvals: ApprovalsFile["approvals"] = { ...(data?.approvals || {}) };
  if (!approved) {
    delete approvals[String(sceneId)];
  } else {
    const stillAbs = path.join(paths.reviewDir, `scene-${sceneId}.png`);
    const stat = await fs.stat(stillAbs).catch(() => null);
    if (!stat) {
      return {
        ok: false,
        error: `Scene ${sceneId} has no still yet. Refresh stills first.`,
      };
    }
    approvals[String(sceneId)] = {
      approved: true,
      stillMtimeMs: Math.round(stat.mtimeMs),
      at: new Date().toISOString(),
      ...(note ? { note } : {}),
    };
  }
  await fs.ensureDir(paths.reviewDir);
  await fs.writeJson(paths.approvalsJson, { approvals }, { spaces: 2 });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

interface RenderJobInternal {
  key: string;
  channelId: string;
  projectId: string;
  quality: string;
  outputFile: string;
  state: "running" | "done" | "error";
  phase: string;
  done: number;
  total: number;
  fps?: number;
  etaSec?: number | null;
  startedAt: string;
  finishedAt?: string | null;
  error?: string | null;
  warnings: string[];
  log: string[];
  summary?: any;
}

function renderJobMap(): Map<string, RenderJobInternal> {
  const g = globalThis as unknown as {
    __jfVideoRenderJobs?: Map<string, RenderJobInternal>;
  };
  if (!g.__jfVideoRenderJobs) g.__jfVideoRenderJobs = new Map();
  return g.__jfVideoRenderJobs;
}

function publicRenderJob(job: RenderJobInternal): VideoRenderProgress {
  return {
    state: job.state,
    phase: job.phase,
    done: Math.max(0, Number(job.done) || 0),
    total: Math.max(0, Number(job.total) || 0),
    ...(typeof job.fps === "number" ? { fps: job.fps } : {}),
    etaSec: typeof job.etaSec === "number" ? job.etaSec : null,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt || null,
    error: job.error || null,
    warnings: job.warnings.slice(0, 12),
    message: job.summary?.output
      ? `Rendered ${job.outputFile}`
      : job.state === "error"
        ? job.error || "Render failed"
        : job.phase
          ? `Render phase: ${job.phase}`
          : "Rendering",
    log: job.log.slice(-MAX_RENDER_LOG),
  };
}

export function getRenderJob(
  channelId: string,
  projectId: string,
): VideoRenderProgress | null {
  const job = renderJobMap().get(`${channelId}/${projectId}`);
  return job ? publicRenderJob(job) : null;
}

export async function getVideoStatus(
  channelId: string,
  projectId: string,
): Promise<VideoStatusPayload> {
  const paths = getProjectPaths(channelId, projectId);
  if (!paths) return emptyStatus("Invalid channel or project ID.");

  const [
    manifest,
    timeline,
    doc,
    compStat,
    timelineStat,
    checkRaw,
    approvalsRaw,
    renderRaw,
    previewStat,
  ] = await Promise.all([
    fs.readJson(paths.manifestJson).catch(() => null),
    fs
      .readJson(paths.timelineJson)
      .catch(() => null as TimelineManifest | null),
    fs
      .readJson(paths.productionJson)
      .catch(() => null as ProductionDocument | null),
    fs.stat(paths.compositionHtml).catch(() => null),
    fs.stat(paths.timelineJson).catch(() => null),
    fs.readJson(paths.checkJson).catch(() => null),
    fs.readJson(paths.approvalsJson).catch(() => null as ApprovalsFile | null),
    fs.readJson(paths.renderJson).catch(() => null),
    fs.stat(paths.previewHtml).catch(() => null),
  ]);

  const outputFile = deriveOutputFileName(projectId, manifest);
  const outStat = await fs
    .stat(path.join(paths.projectDir, outputFile))
    .catch(() => null);
  const base = staticBase(channelId, projectId);
  // The automated visual pipeline writes its own deliverable under
  // visual-pipeline/<projectId>-ttrh.mp4. When present, it is the real output
  // (the legacy root MP4 is often a stale placeholder from an earlier compose).
  const pipelineStatus = await getVisualPipelineStatus(channelId, projectId).catch(
    () => null,
  );
  const pipelineOutput = pipelineStatus?.finalOutput?.exists
    ? pipelineStatus.finalOutput
    : null;
  const hasComposition = Boolean(compStat?.isFile());
  const compVersion = compStat ? Math.round(compStat.mtimeMs) : 0;

  const spans = computeSceneSpans(doc, timeline);
  const sceneReviews: VideoSceneReview[] = [];
  for (const span of spans) {
    const stillAbs = path.join(paths.reviewDir, `scene-${span.sceneId}.png`);
    const stillStat = await fs.stat(stillAbs).catch(() => null);
    const stillStale = Boolean(
      stillStat &&
      compStat &&
      Math.round(stillStat.mtimeMs) + 5 < Math.round(compStat.mtimeMs),
    );
    const approval = approvalsRaw?.approvals?.[String(span.sceneId)];
    const approved = Boolean(
      stillStat &&
      !stillStale &&
      approval?.approved &&
      Math.round(stillStat.mtimeMs) ===
        Math.round(Number(approval.stillMtimeMs)),
    );
    sceneReviews.push({
      sceneId: span.sceneId,
      title: span.title,
      startSec: span.startSec,
      endSec: span.endSec,
      stillTimeSec: span.stillTimeSec,
      stillUrl: stillStat
        ? `${base}/review/scene-${span.sceneId}.png?v=${Math.round(stillStat.mtimeMs)}`
        : null,
      stillUpdatedAt: stillStat
        ? new Date(stillStat.mtimeMs).toISOString()
        : null,
      stillStale,
      approved,
      approvedAt: approved && approval ? approval.at : null,
    });
  }
  const allApproved =
    sceneReviews.length > 0 && sceneReviews.every((s) => s.approved);

  let render: VideoRenderProgress | null = null;
  const liveJob = renderJobMap().get(`${channelId}/${projectId}`);
  if (liveJob) {
    render = publicRenderJob(liveJob);
  } else if (renderRaw && typeof renderRaw === "object") {
    const ok = Boolean(renderRaw.ok);
    render = {
      state: ok ? "done" : "error",
      phase: ok ? "done" : "error",
      done: Number(renderRaw.summary?.frames) || 0,
      total: Number(renderRaw.summary?.frames) || 0,
      startedAt: renderRaw.startedAt || null,
      finishedAt: renderRaw.finishedAt || null,
      error: ok ? null : String(renderRaw.error || "Render failed"),
      warnings: Array.isArray(renderRaw.warnings)
        ? renderRaw.warnings.slice(0, 12)
        : [],
      message: ok
        ? `Rendered ${renderRaw.outputFile || outputFile}`
        : String(renderRaw.error || "Render failed."),
    };
  }

  let check: VideoCheckSummary | null = null;
  if (checkRaw && typeof checkRaw === "object") {
    check = {
      ok: Boolean(checkRaw.ok),
      errors: Number(checkRaw.errors) || 0,
      warnings: Number(checkRaw.warnings) || 0,
      notes: Number(checkRaw.notes) || 0,
      issues: Array.isArray(checkRaw.issues)
        ? checkRaw.issues.map(mapIssue)
        : [],
      ranAt: checkRaw.ranAt || null,
      compositionMtimeMs:
        typeof checkRaw.compositionMtimeMs === "number"
          ? checkRaw.compositionMtimeMs
          : null,
      attempts: checkRaw.attempts,
      modelUsed: checkRaw.modelUsed || null,
      usage: checkRaw.usage || null,
    };
  }
  const checkVsComposition = Boolean(
    check &&
    compStat &&
    (check.compositionMtimeMs != null
      ? Math.round(compStat.mtimeMs) > Math.round(check.compositionMtimeMs) + 5
      : check.ranAt
        ? compStat.mtimeMs > Date.parse(check.ranAt) + 1000
        : false),
  );
  const stillsVsComposition = Boolean(
    hasComposition &&
    sceneReviews.length > 0 &&
    sceneReviews.some((s) => !s.stillUrl || s.stillStale),
  );

  const timelineSummary = timeline
    ? {
        totalDurationSec: Number(timeline.totalDurationSec) || 0,
        sceneCount: spans.length,
        clipCount: timeline.clips?.length || 0,
        sfxCount: timeline.sfx?.length || 0,
        sceneCuts: timeline.sceneCuts || null,
        silenceDrop: timeline.silenceDrop || null,
      }
    : null;

  let output: VideoStatusPayload["output"];
  let outputSource: VideoStatusPayload["outputSource"] = null;
  if (pipelineOutput?.url) {
    output = {
      exists: true,
      fileName: pipelineOutput.fileName || outputFile,
      url: pipelineOutput.url,
      bytes: pipelineOutput.bytes,
      updatedAt: pipelineOutput.updatedAt,
    };
    outputSource = "visual-pipeline";
  } else if (outStat) {
    output = {
      exists: true,
      fileName: outputFile,
      url: `${base}/${outputFile}?v=${Math.round(outStat.mtimeMs)}`,
      bytes: outStat.size,
      updatedAt: new Date(outStat.mtimeMs).toISOString(),
    };
    outputSource = "legacy-render";
  } else {
    output = {
      exists: false,
      fileName: outputFile,
      url: null,
      bytes: 0,
      updatedAt: null,
    };
  }

  return {
    ok: true,
    projectId,
    channelId,
    status: String(manifest?.status || "concept"),
    hasAudio: Boolean(timeline && timeline.totalDurationSec > 0),
    hasComposition,
    compositionUrl: hasComposition
      ? `${base}/index.html?v=${compVersion}`
      : null,
    compositionUpdatedAt: compStat
      ? new Date(compStat.mtimeMs).toISOString()
      : null,
    compositionBytes: compStat ? compStat.size : 0,
    previewUrl: previewStat
      ? `${base}/review/preview/index.html?v=${Math.round(previewStat.mtimeMs)}`
      : null,
    timeline: timelineSummary,
    scenes: sceneReviews,
    check,
    render,
    output,
    outputSource,
    visualPipeline: pipelineStatus
      ? {
          hasPipeline: pipelineStatus.hasPipeline,
          sceneCount: pipelineStatus.summary.sceneCount,
          realMediaActualPct: pipelineStatus.summary.realMediaActualPct,
          tokensUsed: pipelineStatus.summary.tokensUsed,
          tokenBudget: pipelineStatus.summary.tokenBudget,
          directorModel: pipelineStatus.summary.directorModel,
          finalOutputUrl: pipelineStatus.finalOutputUrl,
          finalOutputValid: pipelineStatus.finalOutput.valid,
        }
      : null,
    technical: manifest?.technical || null,
    allApproved,
    videoLocked: Boolean(doc?.video?.locked),
    stale: {
      compositionVsTimeline: Boolean(
        compStat &&
        timelineStat &&
        Math.round(compStat.mtimeMs) + 5 < Math.round(timelineStat.mtimeMs),
      ),
      renderVsComposition:
        outputSource === "visual-pipeline"
          ? false
          : Boolean(
              outStat &&
              compStat &&
              Math.round(outStat.mtimeMs) + 50 < Math.round(compStat.mtimeMs),
            ),
      checkVsComposition,
      stillsVsComposition,
    },
  };
}

// ---------------------------------------------------------------------------
// Render job
// ---------------------------------------------------------------------------

export async function startVideoRender(
  channelId: string,
  projectId: string,
  options: { quality?: string; force?: boolean; motionBlur?: string } = {},
): Promise<{ ok: boolean; error?: string; job?: VideoRenderProgress }> {
  const paths = getProjectPaths(channelId, projectId);
  if (!paths) return { ok: false, error: "Invalid channel or project ID." };
  const key = `${channelId}/${projectId}`;
  const existing = renderJobMap().get(key);
  if (existing?.state === "running") {
    return { ok: true, job: publicRenderJob(existing) };
  }

  const status = await getVideoStatus(channelId, projectId);
  if (!status.hasComposition) {
    return {
      ok: false,
      error: "No composition HTML found. Author a composition first.",
    };
  }
  if (!status.scenes.length) {
    return { ok: false, error: "No scenes in the AV Blueprint." };
  }
  if (status.stale.compositionVsTimeline) {
    return {
      ok: false,
      error:
        "The audio timeline changed after this composition was authored. Re-author the composition (or re-check it) before rendering.",
    };
  }
  if (!status.check) {
    return {
      ok: false,
      error: "Run givemotion check before rendering the final MP4.",
    };
  }
  if (!status.check.ok) {
    return {
      ok: false,
      error: `givemotion check still reports ${status.check.errors} error(s). Fix them before rendering.`,
    };
  }
  if (status.stale.checkVsComposition) {
    return {
      ok: false,
      error:
        "The composition changed after the last givemotion check. Re-run Check before rendering.",
    };
  }
  if (!options.force && status.stale.stillsVsComposition) {
    return {
      ok: false,
      error:
        "Scene stills are older than the current composition. Refresh all stills and re-approve scenes before rendering.",
    };
  }
  if (!options.force) {
    const pending = status.scenes
      .filter((s) => !s.approved)
      .map((s) => s.sceneId);
    if (pending.length > 0) {
      return {
        ok: false,
        error: `Approve all scenes before the final render (pending: ${pending.join(", ")}). Refresh stills if needed, then approve each scene.`,
      };
    }
    const missingStills = status.scenes
      .filter((s) => !s.stillUrl)
      .map((s) => s.sceneId);
    if (missingStills.length > 0) {
      return {
        ok: false,
        error: `Generate scene stills before rendering (missing: ${missingStills.join(", ")}).`,
      };
    }
  }

  // Guarantee valid transition names before spawning the renderer.
  await sanitizeCompositionFile(paths);
  // A new render must be reviewed and re-locked before Publish unlocks.
  await clearVideoReadyLock(paths);

  const manifest = await fs.readJson(paths.manifestJson).catch(() => null);
  const outputFile = deriveOutputFileName(projectId, manifest);
  const outputAbs = path.join(paths.projectDir, outputFile);
  const quality = RENDER_QUALITIES.has(String(options.quality))
    ? String(options.quality)
    : "standard";
  // Default to automatic motion blur: the blueprint's fast push transitions otherwise strobe (fast-no-blur).
  const motionBlur = options.motionBlur === "off" ? "off" : "auto";

  const job: RenderJobInternal = {
    key,
    channelId,
    projectId,
    quality,
    outputFile,
    state: "running",
    phase: "starting",
    done: 0,
    total: 0,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
    warnings: [],
    log: [],
  };
  renderJobMap().set(key, job);

  // Run asynchronously; the client polls GET /video for progress.
  void runRenderJob(paths, job, {
    outputFile,
    outputAbs,
    quality,
    force: Boolean(options.force),
    motionBlur,
  }).catch((err) => {
    job.state = "error";
    job.phase = "error";
    job.finishedAt = new Date().toISOString();
    job.error =
      err instanceof Error ? err.message : "Render failed unexpectedly.";
  });

  return { ok: true, job: publicRenderJob(job) };
}

async function runRenderJob(
  paths: ProjectPaths,
  job: RenderJobInternal,
  opts: {
    outputFile: string;
    outputAbs: string;
    quality: string;
    force: boolean;
    motionBlur?: string;
  },
) {
  const args = [
    "render",
    paths.compositionHtml,
    "-o",
    opts.outputAbs,
    "--json",
    "--progress",
    "json",
    "--quality",
    opts.quality,
    "--cache-dir",
    path.join(paths.reviewDir, ".gm-parts"),
  ];
  if (opts.motionBlur === "auto") args.push("--motion-blur", "auto");
  if (opts.force) args.push("--force");

  const startedMs = Date.now();
  const res = await runGivemotion(args, {
    timeoutMs: 45 * 60 * 1000,
    onStderrLine: (line) => {
      let evt: any = null;
      try {
        evt = JSON.parse(line);
      } catch {
        const text = line.trim();
        if (text) {
          job.log.push(text.slice(0, 240));
          if (job.log.length > MAX_RENDER_LOG)
            job.log.splice(0, job.log.length - MAX_RENDER_LOG);
        }
        return;
      }
      if (!evt || typeof evt !== "object") return;
      const type = String(evt.event || "");
      if (type === "progress") {
        if (typeof evt.phase === "string") job.phase = evt.phase;
        if (typeof evt.done === "number") job.done = evt.done;
        if (typeof evt.total === "number" && evt.total > 0)
          job.total = evt.total;
        if (typeof evt.fps === "number") job.fps = evt.fps;
        if (typeof evt.eta === "number") job.etaSec = evt.eta;
      } else if (type === "warning") {
        const msg = String(evt.message || evt.text || "").trim();
        if (msg && !job.warnings.includes(msg))
          job.warnings.push(msg.slice(0, 300));
      } else if (type === "error") {
        const msg = String(evt.message || evt.text || "").trim();
        if (msg) job.error = msg.slice(0, 500);
      } else if (type === "log") {
        const msg = String(evt.message || evt.text || "").trim();
        if (msg) {
          job.log.push(msg.slice(0, 240));
          if (job.log.length > MAX_RENDER_LOG)
            job.log.splice(0, job.log.length - MAX_RENDER_LOG);
        }
      }
    },
  });

  const parsed = parseJsonLoose(res.stdout);
  await fs.ensureDir(paths.reviewDir);
  if (res.code === 0 && parsed && typeof parsed === "object") {
    const summary = parsed;
    const outStat = await fs.stat(opts.outputAbs).catch(() => null);
    const width = Number(summary.width) || 1080;
    const height = Number(summary.height) || 1920;
    const fps = Number(summary.fps) || 30;
    const frames = Number(summary.frames) || 0;
    const duration = Number(summary.duration) || Number(summary.seconds) || 0;
    job.state = "done";
    job.phase = "done";
    job.done = frames || job.done;
    job.total = frames || job.total || job.done;
    job.etaSec = 0;
    job.finishedAt = new Date().toISOString();
    job.summary = summary;
    job.error = null;
    if (Array.isArray(summary.warnings)) {
      for (const w of summary.warnings) {
        const msg = (
          typeof w === "string" ? w : String((w as any)?.message || "")
        ).trim();
        if (msg && !job.warnings.includes(msg))
          job.warnings.push(msg.slice(0, 300));
      }
    }

    const manifest = await fs.readJson(paths.manifestJson).catch(() => null);
    if (manifest) {
      const current = String(manifest.status || "concept");
      const nextStatus =
        (STATUS_RANK[current] ?? 0) < STATUS_RANK.rendered
          ? "rendered"
          : current;
      const nextManifest = {
        ...manifest,
        status: nextStatus,
        technical: {
          ...(manifest.technical || {}),
          engine: "givemotion",
          resolution: [width, height],
          fps,
          duration_frames: frames,
          duration_sec: duration,
          output_file: opts.outputFile,
          rendered_at: job.finishedAt,
          quality: opts.quality,
          ...(outStat ? { size_bytes: outStat.size } : {}),
        },
      };
      await fs.writeJson(paths.manifestJson, nextManifest, { spaces: 2 });
    }
    await fs.writeJson(
      paths.renderJson,
      {
        ok: true,
        startedAt: job.startedAt,
        finishedAt: job.finishedAt,
        outputFile: opts.outputFile,
        quality: opts.quality,
        elapsedSec: Math.round((Date.now() - startedMs) / 100) / 10,
        warnings: job.warnings,
        summary,
      },
      { spaces: 2 },
    );
    return;
  }

  // Failure path
  job.state = "error";
  job.phase = "error";
  job.finishedAt = new Date().toISOString();
  const parsedError =
    parsed && typeof parsed === "object"
      ? String(parsed.error || parsed.message || "").trim()
      : "";
  const fallback = res.timedOut
    ? "Render timed out after 45 minutes."
    : res.spawnError
      ? res.spawnError
      : job.error ||
        stderrTail(res.stderr) ||
        parsedError ||
        `givemotion render failed (exit ${res.code}).`;
  job.error = fallback;
  await fs.writeJson(
    paths.renderJson,
    {
      ok: false,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      outputFile: opts.outputFile,
      error: job.error,
      stderrTail: stderrTail(res.stderr, 1200),
      warnings: job.warnings,
    },
    { spaces: 2 },
  );
}
