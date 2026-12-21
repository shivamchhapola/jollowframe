import crypto from "node:crypto";
import path from "node:path";
import fs from "fs-extra";
import type {
  DirectorShotPlan,
  ImageVerificationVerdict,
  TokenUsageLog,
} from "../types";
import { callGatewayVisionJson, usageLogFromGateway } from "../llm.ts";

export type VisionStrictness = "topical" | "exact";

const BASE_SYSTEM = `You are a photo editor for a documentary short-form video. You will see ONE candidate image plus the visual brief and video topic it is meant to satisfy. Decide whether the image is a legitimate, high-quality, honest visual for that brief.

REJECT the image if:
- it is actually a satellite, aerial, false-color, radar, map, diagram or illustration when the brief asks for a real photograph;
- it has an OVERLAID watermark, caption, meme text, stock-photo stamp, timestamp, logo bug, or is mostly text;
- it is blurry, very low quality, heavily compressed, or visually confusing;
- it is a generic/unrelated image that could be of anywhere and has no clear connection to the brief or topic.

ACCEPT ordinary real-world street details: shop signs, street signs, building names, license plates and storefront lettering are a NORMAL part of real town photographs and are NOT a reason to reject. Only set "hasOverlayTextOrWatermark" when text was added ON TOP of the photo or is clearly a watermark/stamp.

TWO LEVELS OF RELEVANCE
- "matchesSubject" = the image literally shows the named place/person/object in the brief.
- "matchesTopic" = the image is a clear, specific, representative depiction of the video's broader topic even if it is not the exact named subject. Example: for a video about towns inside meteor craters, a sharp ground-level photo of a different impact crater or crater town is a topical match; a generic mountain wallpaper is not.

STRICTNESS
{STRICTNESS}

Return ONLY valid JSON, no markdown, using these EXACT boolean fields (no numbers, no placeholders):
{
  "description": "what is literally visible, 1-2 plain sentences",
  "relevant": true | false,
  "goodQuality": true | false,
  "isSatelliteOrAerial": true | false,
  "isMapOrDiagram": true | false,
  "hasOverlayTextOrWatermark": true | false,
  "matchesSubject": true | false,
  "matchesTopic": true | false,
  "verdict": "accept" | "reject",
  "issues": ["short issue"],
  "reason": "one sentence"
}
"relevant" = does the image satisfy the brief at least at the allowed relevance level? "goodQuality" = is it sharp, well-exposed and usable on screen? "verdict" must agree with the flags: "accept" only if relevant and goodQuality are true, at least one of matchesSubject/matchesTopic is true (subject required in exact mode), and the reject flags are all false.`;

function buildVerifySystem(strictness: VisionStrictness): string {
  return BASE_SYSTEM.replace(
    "{STRICTNESS}",
    strictness === "exact"
      ? "This run requires the exact named subject. Set matchesSubject=false (and reject) when the image is only a topical or representative match."
      : "This run allows a clearly relevant topical/representative match when the exact named subject is unavailable. Set matchesSubject=false and matchesTopic=true for a strong topical match, and accept it. Do not accept a vague or unrelated image.",
  );
}

function toBool(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") return /^(true|yes|1)$/i.test(value.trim());
  return false;
}

function sha256(input: Buffer | string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

export interface VisionVerifierOptions {
  cachePath?: string;
  log?: (msg: string) => void;
  timeoutMs?: number;
  /** "topical" accepts clear representative matches; "exact" requires the named subject. */
  strictness?: VisionStrictness;
}

export class VisionVerifier {
  private cache = new Map<string, ImageVerificationVerdict>();
  private loaded = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private cachePath?: string;
  private log: (msg: string) => void;
  private timeoutMs: number;
  private strictness: VisionStrictness;
  private usage: TokenUsageLog[] = [];

  constructor(opts: VisionVerifierOptions = {}) {
    this.cachePath = opts.cachePath;
    this.log = opts.log || (() => {});
    this.timeoutMs = opts.timeoutMs ?? 120_000;
    const envStrictness = String(
      process.env.JOLLOW_PHOTO_STRICTNESS || "",
    ).toLowerCase();
    this.strictness =
      opts.strictness ||
      (envStrictness === "exact" ? "exact" : "topical");
  }

  getTokenUsage(): TokenUsageLog[] {
    return [...this.usage];
  }

  private async ensureLoaded() {
    if (this.loaded) return;
    this.loaded = true;
    if (!this.cachePath) return;
    const data = (await fs
      .readJson(this.cachePath)
      .catch(() => null)) as Record<string, ImageVerificationVerdict> | null;
    if (data && typeof data === "object") {
      for (const [k, v] of Object.entries(data)) {
        if (v && typeof v === "object") this.cache.set(k, v);
      }
    }
  }

  private scheduleSave() {
    if (!this.cachePath) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(async () => {
      try {
        await fs.ensureDir(path.dirname(this.cachePath!));
        await fs.writeJson(this.cachePath!, Object.fromEntries(this.cache), {
          spaces: 2,
        });
      } catch {
        /* non-fatal */
      }
    }, 250);
  }

  private briefKey(
    plan: DirectorShotPlan,
    narration: string,
    topic: string,
  ): string {
    return sha256(
      JSON.stringify({
        strictness: this.strictness,
        kind: plan.kind,
        subject: plan.subject,
        mustShow: plan.mustShow,
        mustAvoid: plan.mustAvoid,
        topic: String(topic || "").slice(0, 300),
        narration: String(narration || "").slice(0, 400),
      }),
    ).slice(0, 20);
  }

  async verify(
    imagePath: string,
    plan: DirectorShotPlan,
    ctx: {
      narration: string;
      title?: string;
      description?: string;
      /** Video-level topic context (title + subject/angle) for topical matching. */
      topic?: string;
    },
  ): Promise<ImageVerificationVerdict> {
    await this.ensureLoaded();
    if (!(await fs.pathExists(imagePath))) {
      return {
        accepted: false,
        score: 0,
        description: "",
        issues: ["file missing"],
        reason: "Image file does not exist.",
        error: "file missing",
      };
    }

    const bytes = await fs.readFile(imagePath).catch(() => Buffer.alloc(0));
    if (bytes.length < 1024) {
      return {
        accepted: false,
        score: 0,
        description: "",
        issues: ["empty or tiny file"],
        reason: "Image file is empty or too small.",
      };
    }
    const key = `v3:${sha256(bytes).slice(0, 24)}:${this.briefKey(plan, ctx.narration, ctx.topic || "")}`;
    const cached = this.cache.get(key);
    if (cached) return { ...cached, cached: true };

    const brief = {
      kind: plan.kind,
      subject: plan.subject,
      mustShow: plan.mustShow,
      mustAvoid: plan.mustAvoid,
      onScreenHeadline: plan.headline,
      narration: ctx.narration,
    };
    const topic = String(ctx.topic || "").trim();

    const res = await callGatewayVisionJson(
      [imagePath],
      buildVerifySystem(this.strictness),
      `Video topic (for topical relevance):\n${topic || "(not provided)"}\n\nVisual brief:\n${JSON.stringify(brief, null, 2)}\n\nCandidate metadata (may be wrong; judge the pixels):\n${JSON.stringify(
        {
          title: ctx.title || "",
          description: (ctx.description || "").slice(0, 400),
        },
        null,
        2,
      )}\n\nReturn the JSON verdict now.`,
      {
        stage: "visual_director.verify_image",
        temperature: 0.05,
        maxTokens: 700,
        timeoutMs: this.timeoutMs,
      },
    );

    if (res.usageLog) {
      this.usage.push(res.usageLog);
    } else if (res.usage) {
      this.usage.push(
        usageLogFromGateway("visual_director.verify_image", {
          usage: res.usage,
          modelUsed: res.modelUsed,
        }),
      );
    }

    if (!res.ok || !res.data) {
      return {
        accepted: false,
        score: 0,
        description: "",
        issues: ["vision model unavailable"],
        reason: `Verification failed: ${res.error || "no response"}`,
        error: res.error || "no response",
      };
    }

    const d = res.data;
    // Models are reliable with booleans but inconsistent with 0-100 scales (some
    // return 1/0 as yes/no). Accept either representation, preferring booleans.
    const numericScore = (v: unknown): number | null => {
      const n = Number(v);
      return Number.isFinite(n) && n > 1 ? Math.max(0, Math.min(100, Math.round(n))) : null;
    };
    const relNum = numericScore(d.relevance);
    const qualNum = numericScore(d.quality);
    const hasRelevantKey =
      d.relevant !== undefined || d.relevance !== undefined;
    const hasQualityKey =
      d.goodQuality !== undefined || d.quality !== undefined;
    const relevant =
      d.relevant !== undefined
        ? toBool(d.relevant)
        : relNum != null
          ? relNum >= 62
          : undefined;
    const goodQuality =
      d.goodQuality !== undefined
        ? toBool(d.goodQuality)
        : qualNum != null
          ? qualNum >= 45
          : undefined;
    const issues = Array.isArray(d.issues)
      ? d.issues.map((x: any) => String(x)).slice(0, 5)
      : [];
    const isSatelliteOrAerial = toBool(d.isSatelliteOrAerial);
    const isMapOrDiagram = toBool(d.isMapOrDiagram);
    const hasOverlayText = toBool(d.hasOverlayTextOrWatermark);
    const matchesSubject = toBool(d.matchesSubject);
    const matchesTopic = toBool(d.matchesTopic);
    const verdictRaw = String(d.verdict || "").trim().toLowerCase();

    const avoidSatellite = plan.mustAvoid.some((m) =>
      /satellite|aerial|false.?color/i.test(m),
    );

    let accepted = verdictRaw === "accept" || verdictRaw === "yes" || verdictRaw === "pass";
    if (!accepted) issues.push(`model verdict: ${verdictRaw || "missing"}`);
    if (hasRelevantKey && relevant === false) {
      accepted = false;
      issues.push("not relevant to the brief");
    }
    if (hasQualityKey && goodQuality === false) {
      accepted = false;
      issues.push("quality too low");
    }
    if (isMapOrDiagram) {
      accepted = false;
      issues.push("map/diagram, not a real photo");
    }
    if (hasOverlayText) {
      accepted = false;
      issues.push("visible overlay text/watermark");
    }
    // Topical mode accepts a clear representative match for photo briefs; exact
    // mode (or non-photo briefs) still requires the literal subject.
    const subjectOk =
      this.strictness === "topical"
        ? matchesSubject || matchesTopic
        : matchesSubject;
    if (plan.kind === "photo" && !subjectOk) {
      accepted = false;
      issues.push(
        this.strictness === "topical"
          ? "neither exact subject nor a clear topical match"
          : "subject does not match",
      );
    }
    if (avoidSatellite && isSatelliteOrAerial) {
      accepted = false;
      issues.push("satellite/aerial view rejected by brief");
    }

    const relForScore = relNum ?? (relevant === false ? 5 : relevant === true ? 85 : 50);
    const qualForScore = qualNum ?? (goodQuality === false ? 10 : goodQuality === true ? 85 : 50);
    // Topical matches rank below literal subject matches so an exact/stronger
    // candidate still wins when several pass verification.
    const topicalPenalty = matchesSubject ? 0 : matchesTopic ? 12 : 0;
    const result: ImageVerificationVerdict = {
      accepted,
      score: Math.max(0, Math.round(relForScore * 0.65 + qualForScore * 0.35) - topicalPenalty),
      description: String(d.description || "").slice(0, 400),
      issues: Array.from(new Set(issues)),
      reason: String(d.reason || "").slice(0, 300),
      matchLevel: matchesSubject ? "exact" : matchesTopic ? "topical" : undefined,
      modelUsed: res.modelUsed,
    };

    this.cache.set(key, result);
    this.scheduleSave();
    this.log(
      `[verify] ${accepted ? "ACCEPT" : "REJECT"} score=${result.score} (${result.reason || result.issues.join("; ")})`,
    );
    return result;
  }

  async flush() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.cachePath) return;
    // Never clobber an existing cache when no verification ran this session.
    await this.ensureLoaded();
    await fs.ensureDir(path.dirname(this.cachePath));
    await fs.writeJson(this.cachePath, Object.fromEntries(this.cache), {
      spaces: 2,
    });
  }
}
