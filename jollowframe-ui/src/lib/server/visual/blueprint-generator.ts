import crypto from "node:crypto";
import type {
  NarrationLine,
  ProductionDocument,
  SceneShotPlan,
  TimelineManifest,
} from "../../types/production";
import type {
  AssetProviderId,
  CameraMovementSpec,
  ShotTemplateId,
  TokenUsageLog,
  VisualBlueprint,
  VisualRenderer,
  VisualShot,
  VisualType,
} from "./types";
import { computeRealMediaPct, validateVisualBlueprint } from "./schema.ts";

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "into",
  "your",
  "you",
  "are",
  "was",
  "were",
  "been",
  "have",
  "has",
  "had",
  "not",
  "but",
  "what",
  "when",
  "where",
  "which",
  "who",
  "how",
  "why",
  "its",
  "their",
  "they",
  "them",
  "then",
  "than",
  "only",
  "just",
  "like",
  "about",
  "over",
  "under",
  "inside",
  "acts",
  "acting",
  "even",
  "also",
  "here",
  "there",
  "would",
  "could",
  "should",
  "feels",
  "staying",
  "living",
  "more",
  "most",
  "some",
  "such",
  "each",
  "very",
]);

export function hashTimeline(timeline: TimelineManifest): string {
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        totalDurationSec: timeline.totalDurationSec,
        sceneCuts: timeline.sceneCuts,
        clips: timeline.clips.map((c) => ({
          id: c.lineId,
          s: c.startSec,
          e: c.endSec,
          t: c.text,
        })),
      }),
    )
    .digest("hex")
    .slice(0, 12);
}

/**
 * Extract likely proper nouns / geographic place names from narration and brief text.
 * Deterministic and fast (0 LLM tokens).
 */
export function extractProperEntities(text: string): string[] {
  const cleaned = String(text || "").replace(/[“”"()]/g, " ");
  const matches =
    cleaned.match(
      /\b[A-Z\u00C0-\u024F][a-z\u00C0-\u024F]{2,}(?:\s+[A-Z\u00C0-\u024F][a-z\u00C0-\u024F]{2,})?\b/g,
    ) || [];
  const sentenceStarters = new Set([
    "The",
    "This",
    "That",
    "What",
    "When",
    "Where",
    "Only",
    "Living",
    "Would",
    "Could",
    "Look",
    "Researchers",
    "Scientists",
    "Temperature",
    "Inside",
    "Around",
    "However",
    "Today",
    "Every",
    "Many",
    "Some",
    "Most",
    "Here",
    "There",
    "After",
    "Before",
  ]);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of matches) {
    const token = m.trim();
    if (sentenceStarters.has(token.split(/\s+/)[0]) && !token.includes(" "))
      continue;
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(token);
  }
  return out.slice(0, 6);
}

export function extractSubjectKeywords(text: string, title = ""): string[] {
  const raw = `${title} ${text}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
  return Array.from(new Set(raw)).slice(0, 8);
}

/**
 * Build specific, documentary-grade search queries rather than generic single words.
 */
export function buildSpecificSearchQueries(
  narrationText: string,
  scenePlan: SceneShotPlan | undefined,
  briefTitle: string,
): string[] {
  const entities = extractProperEntities(
    `${narrationText} ${scenePlan?.heroVisual || ""}`,
  );
  const keywords = extractSubjectKeywords(
    narrationText,
    scenePlan?.title || "",
  );
  const queries: string[] = [];

  if (/nördlingen/i.test(narrationText)) {
    queries.push(
      "Nördlingen Germany aerial photograph",
      "Nördlingen town aerial view Ries crater",
      "Nördlinger Ries satellite image",
    );
  }
  if (/middlesboro/i.test(narrationText)) {
    queries.push(
      "Middlesboro Kentucky aerial photograph",
      "Middlesboro Kentucky crater aerial",
      "Middlesboro meteor crater satellite image",
    );
  }

  if (entities.length >= 2) {
    queries.push(`${entities[0]} ${entities[1]} photograph`);
    queries.push(`${entities[0]} aerial view`);
    queries.push(`${entities[1]} satellite image`);
  } else if (entities.length === 1) {
    const extra = keywords
      .filter((k) => !entities[0].toLowerCase().includes(k))
      .slice(0, 2)
      .join(" ");
    queries.push(`${entities[0]} ${extra || "photograph"}`.trim());
    queries.push(`${entities[0]} aerial view`);
    queries.push(`${entities[0]} archival photograph`);
  }

  if (keywords.length >= 2) {
    const top = keywords.slice(0, 4).join(" ");
    queries.push(`${top} documentary`);
  }
  if (scenePlan?.heroVisual) {
    const hv = extractSubjectKeywords(scenePlan.heroVisual)
      .slice(0, 4)
      .join(" ");
    if (hv.split(" ").length >= 2) queries.push(`${hv} photo`);
  }
  if (queries.length === 0 && briefTitle) {
    queries.push(`${briefTitle} photograph`);
  }

  return Array.from(
    new Set(queries.map((q) => q.trim()).filter(Boolean)),
  ).slice(0, 4);
}

function chooseShotPlanForScene(
  index: number,
  total: number,
  line: NarrationLine | undefined,
  scenePlan: SceneShotPlan | undefined,
  visualHintText: string,
): {
  visualType: VisualType;
  templateId: ShotTemplateId;
  renderer: VisualRenderer;
  preferredProviders: AssetProviderId[];
  isRealCandidate: boolean;
} {
  const lower = visualHintText.toLowerCase();

  if (/nördlingen|nordlingen|middlesboro|kentucky|germany/i.test(lower)) {
    return {
      visualType: "photo",
      templateId: "photo_ken_burns_editorial",
      renderer: "ffmpeg",
      preferredProviders: [
        "wikimedia",
        "nasa",
        "internet-archive",
        "openverse",
        "pexels",
      ],
      isRealCandidate: true,
    };
  }

  if (index === 0 || line?.role === "hook") {
    return {
      visualType: "typography",
      templateId: "editorial_title_hook",
      renderer: "givemotion",
      preferredProviders: ["wikimedia", "nasa", "openverse"],
      isRealCandidate: false,
    };
  }

  if (
    /\b(map|satellite|located|coordinates|continent|border|siberia|country|region)\b/.test(
      lower,
    )
  ) {
    return {
      visualType: "map",
      templateId: "map_location_markers",
      renderer: "manim",
      preferredProviders: ["nasa", "wikimedia"],
      isRealCandidate: false,
    };
  }

  if (
    /\b(compare|versus|vs\.?|split|difference|two towns|both|side by side)\b/.test(
      lower,
    )
  ) {
    return {
      visualType: "illustration",
      templateId: "split_screen_comparison",
      renderer: "givemotion",
      preferredProviders: ["wikimedia", "nasa"],
      isRealCandidate: false,
    };
  }

  if (
    /\b(timeline|century|1907|1960|million years|years ago|history|sequence|era|decade)\b/.test(
      lower,
    )
  ) {
    return {
      visualType: "diagram",
      templateId: "timeline_sequence",
      renderer: "manim",
      preferredProviders: ["wikimedia", "internet-archive"],
      isRealCandidate: false,
    };
  }

  if (
    /\b(percent|%|statistic|data|chart|temperature|degree|meter|km|diameter|depth|population|rate|number)\b/.test(
      lower,
    )
  ) {
    return {
      visualType: "diagram",
      templateId: "animated_stats_data",
      renderer: "manim",
      preferredProviders: ["wikimedia", "nasa"],
      isRealCandidate: false,
    };
  }

  if (
    /\b(cross[- ]section|diagram|layer|air sinks|warm air|reservoir|bowl traps|structure|mechanism|how it works|geolog|physics|process)\b/.test(
      lower,
    )
  ) {
    return {
      visualType: "diagram",
      templateId: "scientific_cross_section",
      renderer: "manim",
      preferredProviders: ["wikimedia", "nasa"],
      isRealCandidate: false,
    };
  }

  if (
    /\b(archive|archival|historical|old photo|vintage|19th|20th)\b/.test(lower)
  ) {
    return {
      visualType: "photo",
      templateId: "archival_photo_labels",
      renderer: "ffmpeg",
      preferredProviders: ["wikimedia", "internet-archive", "nasa"],
      isRealCandidate: true,
    };
  }

  if (
    /\b(aerial|footage|drone|sweep|city|town|street|view|landscape|photo|satellite|crater)\b/.test(
      lower,
    )
  ) {
    return {
      visualType: index % 2 === 0 ? "photo" : "footage",
      templateId:
        index % 2 === 0
          ? "photo_ken_burns_editorial"
          : "fullscreen_footage_captions",
      renderer: "ffmpeg",
      preferredProviders: [
        "wikimedia",
        "nasa",
        "internet-archive",
        "openverse",
        "pexels",
      ],
      isRealCandidate: true,
    };
  }

  // Default balanced mix targeting ~45% real photos/footage
  const targetRealEveryTwo = index % 2 === 1 && index < total - 1;
  if (targetRealEveryTwo) {
    return {
      visualType: "photo",
      templateId: "photo_ken_burns_editorial",
      renderer: "ffmpeg",
      preferredProviders: [
        "wikimedia",
        "nasa",
        "internet-archive",
        "openverse",
        "pexels",
      ],
      isRealCandidate: true,
    };
  }

  return {
    visualType: "diagram",
    templateId: scenePlan ? "scientific_cross_section" : "editorial_title_hook",
    renderer: scenePlan ? "manim" : "givemotion",
    preferredProviders: ["wikimedia", "nasa"],
    isRealCandidate: false,
  };
}

function mapCameraMove(raw: string | undefined): CameraMovementSpec {
  const v = String(raw || "").toLowerCase();
  if (v === "push") return { type: "zoom_in", intensity: 0.65 };
  if (v === "pull") return { type: "zoom_out", intensity: 0.6 };
  if (v === "pan") return { type: "pan_right", intensity: 0.55 };
  if (v === "static") return { type: "static", intensity: 0 };
  return { type: "ken_burns", intensity: 0.5 };
}

function fallbackTemplateFor(
  visualType: VisualType,
  current: ShotTemplateId,
): ShotTemplateId {
  if (visualType === "photo" || visualType === "footage") {
    return "editorial_title_hook";
  }
  if (current === "map_location_markers") return "editorial_title_hook";
  if (current === "scientific_cross_section") return "editorial_title_hook";
  return "editorial_title_hook";
}

export interface GenerateBlueprintOptions {
  width?: number;
  height?: number;
  fps?: number;
  realMediaTargetPct?: number;
  tokenUsage?: TokenUsageLog[];
}

/**
 * Generate a complete, schema-validated VisualBlueprint deterministically from
 * the locked project production.json and timeline.json.
 *
 * Uses 0 LLM tokens by default — all shot boundaries come directly from
 * timeline.json audio timing.
 */
export function generateVisualBlueprint(
  doc: ProductionDocument,
  timeline: TimelineManifest,
  opts: GenerateBlueprintOptions = {},
): VisualBlueprint {
  const width =
    opts.width ?? (doc.avBlueprint?.visual?.resolution?.[0] || 1080);
  const height =
    opts.height ?? (doc.avBlueprint?.visual?.resolution?.[1] || 1920);
  const fps = opts.fps ?? (doc.avBlueprint?.visual?.fps || 30);
  const realMediaTargetPct = opts.realMediaTargetPct ?? 45;
  const palette = doc.avBlueprint?.visual?.palette || {
    bg: "#0f172a",
    surface: "#1e293b",
    ink: "#f8fafc",
    accent: "#f59e0b",
    secondary: "#38bdf8",
    danger: "#ef4444",
  };

  const scenes = [...(doc.avBlueprint?.visual?.scenes || [])].sort(
    (a, b) => a.sceneId - b.sceneId,
  );
  const totalDurationSec = Number(timeline.totalDurationSec) || 0;
  const sceneIds =
    scenes.length > 0
      ? scenes.map((s) => s.sceneId)
      : Array.from(new Set(timeline.clips.map((c) => c.sceneId))).sort(
          (a, b) => a - b,
        );

  // Derive exact start times from timeline.sceneCuts (fallback to first clip startSec)
  const cuts = timeline.sceneCuts || {};
  const starts = sceneIds.map((id, i) => {
    const rawCut = Number(
      cuts[String(id)] ?? (cuts as Record<number, number>)[id],
    );
    if (Number.isFinite(rawCut))
      return Math.max(0, Math.min(totalDurationSec, rawCut));
    const clip = timeline.clips.find((c) => c.sceneId === id);
    if (clip) return Math.max(0, Math.min(totalDurationSec, clip.startSec));
    return (
      Math.round(
        ((totalDurationSec * i) / Math.max(1, sceneIds.length)) * 1000,
      ) / 1000
    );
  });
  if (starts.length > 0) starts[0] = 0;

  const factChecks = doc.narration?.factChecks || [];

  const shots: VisualShot[] = sceneIds.map((sceneId, i) => {
    const startTime = Math.round(starts[i] * 1000) / 1000;
    const nextStart = i + 1 < starts.length ? starts[i + 1] : totalDurationSec;
    const endTime =
      Math.round(Math.max(startTime + 0.1, nextStart) * 1000) / 1000;

    const scenePlan = scenes.find((s) => s.sceneId === sceneId);
    const sceneClips = timeline.clips.filter((c) => c.sceneId === sceneId);
    const sceneLines = doc.narration.lines.filter((l) => l.sceneId === sceneId);
    const primaryLine = sceneLines[0];
    const narrationText =
      sceneLines
        .map((l) => l.text)
        .join(" ")
        .trim() ||
      sceneClips
        .map((c) => c.text)
        .join(" ")
        .trim();

    const visualHint = [
      scenePlan?.title || "",
      scenePlan?.heroVisual || "",
      scenePlan?.layoutAction || "",
      narrationText,
    ].join(" ");

    const chosen = chooseShotPlanForScene(
      i,
      sceneIds.length,
      primaryLine,
      scenePlan,
      visualHint,
    );
    const queries = buildSpecificSearchQueries(
      narrationText,
      scenePlan,
      doc.brief?.title || "",
    );
    const placeContext = [
      narrationText,
      scenePlan?.title || "",
      scenePlan?.heroVisual || "",
      scenePlan?.layoutAction || "",
    ].join(" ");
    const namedPlaces = placeContext.match(/Nördlingen|Middlesboro/gi) || [];
    const genericGeoEntities = extractProperEntities(placeContext).filter(
      (entity) =>
        !/^(Nördlingen|Middlesboro|Erosion|Canyon|River|Australia|Colorado|Kentucky|Germany)$/i.test(
          entity,
        ),
    );
    const geoTerms = Array.from(
      new Set([...namedPlaces, ...genericGeoEntities]).values(),
    );
    const subjectKeywords = extractSubjectKeywords(
      narrationText,
      scenePlan?.title || doc.brief?.title || "",
    );

    const relatedFacts = factChecks
      .filter((fc) => {
        const fcWords = extractSubjectKeywords(fc.claim);
        const hit = fcWords.filter((w) =>
          narrationText.toLowerCase().includes(w),
        ).length;
        return hit >= 2;
      })
      .map((fc) => fc.claim);

    const isIllustrative = !chosen.isRealCandidate;
    const shotId = `shot-${String(i + 1).padStart(2, "0")}`;

    return {
      shotId,
      sceneId,
      startTime,
      endTime,
      narrationLineIds:
        sceneLines.length > 0
          ? sceneLines.map((l) => l.id)
          : sceneClips.map((c) => c.lineId),
      narrationText,
      visualType: chosen.visualType,
      templateId: chosen.templateId,
      visualDescription:
        scenePlan?.heroVisual ||
        primaryLine?.directionNote ||
        narrationText ||
        `Visual for scene ${sceneId}`,
      assetSearchQueries: queries,
      assetSourceRequirements: {
        mediaTypes:
          chosen.visualType === "footage" ? ["video", "image"] : ["image"],
        minWidth: 720,
        minHeight: 720,
        preferredProviders: chosen.preferredProviders,
        requireVerifiedLicense: true,
        subjectKeywords,
        geographicTerms: geoTerms,
        rejectGenericStock: true,
      },
      selectedAssets: [],
      composition: {
        layout:
          chosen.visualType === "footage"
            ? "full_bleed"
            : chosen.visualType === "diagram" || chosen.visualType === "map"
              ? "centered_diagram"
              : "framed_editorial",
        backgroundHex: palette.bg,
        surfaceHex: palette.surface,
        inkHex: palette.ink,
        accentHex: palette.accent,
        secondaryHex: palette.secondary,
        illustrativeDisclaimer: isIllustrative
          ? "Illustrative diagram"
          : undefined,
      },
      cameraMovement: mapCameraMove(scenePlan?.cameraMove),
      animationInstructions: {
        enterEffect: i === 0 ? "zoom_in" : "fade",
        exitEffect: "fade",
        energy: scenePlan?.motionEnergy || "brisk",
        templateParams: {
          title:
            scenePlan?.title ||
            primaryLine?.onScreenText ||
            doc.brief?.title ||
            "",
          focalWord: scenePlan?.focalWord || "",
          onScreenText: primaryLine?.onScreenText || "",
          narrationText,
          isIllustrative,
        },
      },
      textOverlay: {
        eyebrow: scenePlan?.title || `SCENE ${sceneId}`,
        headline:
          primaryLine?.onScreenText ||
          scenePlan?.title ||
          doc.brief?.title ||
          "",
        subline: isIllustrative ? "Illustrative visualization" : undefined,
        isIllustrativeBadge: isIllustrative,
        position: chosen.visualType === "footage" ? "lower_third" : "top",
      },
      renderer:
        isIllustrative && chosen.visualType !== "map"
          ? "givemotion"
          : chosen.renderer,
      fallbackStrategy: {
        type:
          chosen.renderer === "manim"
            ? "manim_template"
            : "givemotion_template",
        templateId: fallbackTemplateFor(chosen.visualType, chosen.templateId),
        reason: `Fallback if verified real media for ${shotId} is unavailable or renderer fails.`,
        markIllustrative: true,
      },
      usesIllustrativeFallback: isIllustrative,
      isRealMedia: false,
      factCheckRefs: relatedFacts,
    };
  });

  const bp: VisualBlueprint = {
    version: 1,
    projectId: doc.projectId,
    channelId: doc.channelId,
    generatedAt: new Date().toISOString(),
    totalDurationSec: Math.round(totalDurationSec * 1000) / 1000,
    resolution: [width, height],
    fps,
    realMediaTargetPct,
    realMediaActualPct: computeRealMediaPct(shots, totalDurationSec),
    shots,
    tokenUsage: opts.tokenUsage ?? [
      {
        stage: "visual_blueprint.deterministic",
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        model: "deterministic-v1",
        cached: false,
        at: new Date().toISOString(),
      },
    ],
    basedOnTimelineHash: hashTimeline(timeline),
  };

  const check = validateVisualBlueprint(bp, totalDurationSec);
  if (!check.valid) {
    throw new Error(
      `Generated VisualBlueprint failed validation: ${check.issues.map((i) => `${i.path}: ${i.message}`).join("; ")}`,
    );
  }

  return bp;
}

/**
 * Regenerate a single shot without rewriting the rest of the VisualBlueprint.
 */
export function regenerateSingleShot(
  bp: VisualBlueprint,
  shotId: string,
  patch: Partial<
    Pick<
      VisualShot,
      | "templateId"
      | "renderer"
      | "visualType"
      | "assetSearchQueries"
      | "textOverlay"
    >
  >,
): VisualBlueprint {
  const idx = bp.shots.findIndex((s) => s.shotId === shotId);
  if (idx === -1) {
    throw new Error(`Shot "${shotId}" not found in VisualBlueprint.`);
  }
  const updated = [...bp.shots];
  updated[idx] = {
    ...updated[idx],
    ...patch,
    selectedAssets: patch.assetSearchQueries ? [] : updated[idx].selectedAssets,
  };
  return {
    ...bp,
    generatedAt: new Date().toISOString(),
    shots: updated,
    realMediaActualPct: computeRealMediaPct(updated, bp.totalDurationSec),
  };
}
