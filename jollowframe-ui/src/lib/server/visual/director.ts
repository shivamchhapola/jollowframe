import type {
  NarrationLine,
  ProductionDocument,
  SceneShotPlan,
  TimelineManifest,
} from "../../types/production";
import type {
  DirectorMetric,
  DirectorMotif,
  DirectorPlace,
  DirectorPlan,
  DirectorShotKind,
  DirectorShotPlan,
  TokenUsageLog,
} from "./types";
import { hashTimeline } from "./blueprint-generator.ts";
import { callGatewayJson, usageLogFromGateway } from "./llm.ts";

const VALID_KINDS: DirectorShotKind[] = ["photo", "diagram", "illustration"];
const VALID_MOTIFS: DirectorMotif[] = [
  "map-route",
  "crater-cross-section",
  "erosion-layers",
  "impact-speed",
  "stat-cards",
  "split-comparison",
  "timeline",
  "title-card",
];

function cleanText(value: unknown, maxLen = 90): string {
  return String(value ?? "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2190-\u21FF\u27F0-\u27FF]/g, "->")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function textContains(haystack: string, needle: string): boolean {
  const norm = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  return norm(haystack).includes(norm(needle).trim());
}

function clampWordCount(text: string, maxWords: number): string {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return text;
  return words.slice(0, maxWords).join(" ");
}

function asStringList(value: unknown, maxItems: number, maxLen = 42): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => cleanText(v, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function normalizeKind(raw: unknown): DirectorShotKind {
  const v = String(raw ?? "").toLowerCase();
  if (/photo|photograph|footage|real|archive/.test(v)) return "photo";
  if (/diagram|data|chart|map|infographic|cross|stat/.test(v)) return "diagram";
  return "illustration";
}

function normalizeMotif(raw: unknown, kind: DirectorShotKind): DirectorMotif {
  const v = String(raw ?? "").toLowerCase();
  const direct = VALID_MOTIFS.find((m) => m === v);
  if (direct) return direct;
  if (/route|map|location|across/.test(v)) return "map-route";
  if (/cross|crater/.test(v)) return "crater-cross-section";
  if (/erosion|layer|hidden|sediment/.test(v)) return "erosion-layers";
  if (/speed|impact|velocity/.test(v)) return "impact-speed";
  if (/stat|metric|number|count|data/.test(v)) return "stat-cards";
  if (/split|compare|versus|two/.test(v)) return "split-comparison";
  if (/timeline|history|years/.test(v)) return "timeline";
  if (/title|cta|end|hook/.test(v)) return "title-card";
  return kind === "photo"
    ? "title-card"
    : kind === "diagram"
      ? "stat-cards"
      : "title-card";
}

export interface SceneContext {
  sceneId: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  narration: string;
  lineTexts: string[];
  onScreenHints: string[];
}

export function buildSceneContexts(
  doc: ProductionDocument,
  timeline: TimelineManifest,
): SceneContext[] {
  const sceneIds = Array.from(
    new Set<number>([
      ...timeline.clips.map((c) => c.sceneId),
      ...(doc.narration?.lines || []).map((l) => l.sceneId),
    ]),
  ).sort((a, b) => a - b);
  const cuts = timeline.sceneCuts || {};
  const duration = Number(timeline.totalDurationSec) || 0;

  const starts = sceneIds.map((id, i) => {
    const raw = Number(
      (cuts as Record<string, number>)[String(id)] ??
        (cuts as Record<number, number>)[id],
    );
    if (Number.isFinite(raw)) return Math.max(0, Math.min(duration, raw));
    const clip = timeline.clips.find((c) => c.sceneId === id);
    if (clip) return Math.max(0, Math.min(duration, clip.startSec));
    return (duration * i) / Math.max(1, sceneIds.length);
  });
  if (starts.length) starts[0] = 0;

  return sceneIds.map((sceneId, i) => {
    const startSec = Math.round(starts[i] * 1000) / 1000;
    const next = i + 1 < starts.length ? starts[i + 1] : duration;
    const endSec = Math.round(Math.max(startSec + 0.1, next) * 1000) / 1000;
    const lines = (doc.narration?.lines || []).filter(
      (l) => l.sceneId === sceneId,
    );
    const clipTexts = timeline.clips
      .filter((c) => c.sceneId === sceneId)
      .map((c) => c.text);
    const narration =
      lines.map((l) => l.text).join(" ").trim() || clipTexts.join(" ").trim();
    return {
      sceneId,
      startSec,
      endSec,
      durationSec: Math.round((endSec - startSec) * 1000) / 1000,
      narration,
      lineTexts: lines.length ? lines.map((l) => l.text) : clipTexts,
      onScreenHints: lines
        .map((l) => l.onScreenText)
        .filter((t): t is string => Boolean(t && t.trim())),
    };
  });
}

function scenePlanFor(
  doc: ProductionDocument,
  sceneId: number,
): SceneShotPlan | undefined {
  return (doc.avBlueprint?.visual?.scenes || []).find(
    (s) => s.sceneId === sceneId,
  );
}

const DIRECTOR_SYSTEM = `You are the Visual Director for "Teeny Tiny Rabbit Holes", a vertical short-form documentary channel (1080x1920, 30fps, editorial 2D-vector style). You plan the visuals for ONE video, scene by scene, from the locked narration and its exact cut times.

For each timeline scene choose ONE visual approach:
- "photo": a real, licensable, high-quality ground-level photograph that genuinely shows the subject (a named place, building, landscape, object, person). Use for concrete, photogenic real-world subjects. Search queries must target Wikimedia Commons (short, specific, e.g. "Nördlingen Marktplatz", "Nördlingen St. Georg Kirche", "Middlesboro Kentucky downtown"). NEVER ask for a satellite, aerial, false-color, ASTER, Sentinel, Landsat, map, logo, diagram or stock-wallpaper image. Research photos must be ground-level, human-scale, documentary photographs. If the exact named place may lack free photos, the editor may use a clearly relevant representative/topical ground-level photo (e.g. a different sharp crater-town photo for a meteor-crater topic), so include 1 broad topical fallback query in addition to exact-place queries (e.g. "impact crater landscape", "Ries crater town").
- "diagram": an animated explanatory motion graphic (SVG/cartoon/stat/data/cross-section/route map). Use for scale, speed, numbers, processes, geology, comparisons across places, or anything invisible to a camera.
- "illustration": a stylized editorial vector illustration / typographic set piece. Use for hooks, metaphors, recaps, split comparisons, and call-to-action endings.

HARD RULES
1. Never produce a slideshow of satellite/aerial imagery. At most 40% of the scenes may be "photo"; the rest must be purpose-built motion graphics (diagram/illustration).
2. Every scene must have a distinct visual concept. Never reuse the same subject/photo in two scenes.
3. Every word of on-screen copy must come from the narration or be a direct visual label - no invented facts, numbers, or claims. No emoji, no unicode arrows (use "->").
4. "headline": 2-7 punchy words, specific to this scene, may include one number from the narration. "eyebrow": 1-4 uppercase words. "focalWord": one word that appears verbatim in the headline.
5. "chips": 2-3 short supporting labels (max 4 words each) with facts taken verbatim from the narration.
6. For "diagram"/"illustration": set "motif" to one of "map-route" | "crater-cross-section" | "erosion-layers" | "impact-speed" | "stat-cards" | "split-comparison" | "timeline" | "title-card". Set "metrics" ONLY with numbers that appear in the narration: [{ "value": "25 km", "label": "wide crater" }] (max 3). Set "annotations": 2-4 short labels to annotate the graphic. For "map-route", set "places" to the places named in THIS scene's narration only (one or two), with accurate coordinates, e.g. [{"name":"Nördlingen","lat":48.85,"lon":10.49}] or [{"name":"Nördlingen","lat":48.85,"lon":10.49},{"name":"Middlesboro","lat":36.61,"lon":-83.72}]. Set "artNote" and "illustrationBrief" (2-3 sentences describing composition and motion).
7. For "photo": set "searchQueries" (2-4 Wikimedia-friendly queries naming the exact place and a ground-level subject, e.g. "Middlesboro Kentucky downtown", "Middlesboro Kentucky main street", plus at most one broader topical fallback query for the theme), "mustShow" (what must be literally visible in the photograph; for a topical fallback describe the representative subject class, e.g. "ground-level view of a town or landscape inside a meteor crater"), "mustAvoid" (an array of SHORT separate strings, e.g. ["satellite view", "aerial view", "false-color", "map", "diagram", "logo", "old postcard", "text overlay"]), "subject" (1 sentence) and "artNote" (1 sentence about the treatment).
8. Write for a real editor: make the sequence varied (photo -> data -> map -> cross-section -> split/CTA), never repeat the same motif twice in a row unless the story demands it.

Return ONLY a valid JSON object, no markdown fences, no commentary, matching this shape:
{
  "overallDirection": "1-2 sentences on the visual through-line and motion feel",
  "shots": [
    {
      "sceneId": 1,
      "kind": "photo" | "diagram" | "illustration",
      "motif": "...",
      "headline": "...",
      "eyebrow": "...",
      "subline": "...",
      "focalWord": "...",
      "chips": ["...", "..."],
      "metrics": [{ "value": "...", "label": "..." }],
      "annotations": ["..."],
      "places": [{ "name": "...", "lat": 0, "lon": 0 }],
      "subject": "...",
      "artNote": "...",
      "searchQueries": ["..."],
      "mustShow": "...",
      "mustAvoid": ["..."],
      "illustrationBrief": "..."
    }
  ]
}`;

function fallbackGoalFor(ctx: SceneContext): {
  kind: DirectorShotKind;
  motif: DirectorMotif;
  headline: string;
  eyebrow: string;
  chips: string[];
  metrics: DirectorMetric[];
  annotations: string[];
  places: DirectorPlace[];
  searchQueries: string[];
  mustShow: string;
} {
  const text = ctx.narration;
  const lower = text.toLowerCase();
  const hasNumbers = /\d/.test(text);
  const isErosion = /erosion|plants|hid|hidden|geolog/.test(lower);
  const isAcross = /across|atlantic/.test(lower);
  const isSpeed = /kilometers per hour|km\/h|speed|dropped/.test(lower);
  const isEnd = /follow for more|crash site/.test(lower);
  const named = text.match(/Nördlingen|Nordlingen/i)
    ? "Nördlingen"
    : text.match(/Middlesboro/i)
      ? "Middlesboro"
      : "";

  if (isErosion) {
    return {
      kind: "diagram",
      motif: "erosion-layers",
      headline: "Erosion hid the crater",
      eyebrow: "HIDDEN EVIDENCE",
      chips: ["Erosion", "Plants", "Hidden signs"],
      metrics: [],
      annotations: ["Eroded rim", "Soil layer", "Plants"],
      places: [],
      searchQueries: [],
      mustShow: "",
    };
  }
  if (isAcross && named) {
    return {
      kind: "diagram",
      motif: "map-route",
      headline: "Across the Atlantic",
      eyebrow: "MIDDLESBORO, KENTUCKY",
      chips: ["Middlesboro", "Kentucky", "Verified crater"],
      metrics: [],
      annotations: ["Nördlingen", "Middlesboro"],
      places: [
        { name: "Nördlingen", lat: 48.85, lon: 10.49 },
        { name: "Middlesboro", lat: 36.61, lon: -83.72 },
      ],
      searchQueries: [],
      mustShow: "",
    };
  }
  if (isSpeed || hasNumbers) {
    const metrics: DirectorMetric[] = [];
    if (/25[\s-]?kilometer/i.test(text))
      metrics.push({ value: "25 km", label: "wide crater" });
    if (/15 million/i.test(text))
      metrics.push({ value: "15M yrs", label: "ago" });
    if (/70,?000/i.test(text))
      metrics.push({ value: "70,000 km/h", label: "impact speed" });
    return {
      kind: "diagram",
      motif: isSpeed ? "impact-speed" : "stat-cards",
      headline: "25 km wide. 15M years old.",
      eyebrow: "THE RIES CRATER",
      chips: ["25 km wide", "15 million years", "70,000 km/h"],
      metrics,
      annotations: ["Diameter", "Age", "Speed"],
      places: [],
      searchQueries: [],
      mustShow: "",
    };
  }
  if (isEnd) {
    return {
      kind: "illustration",
      motif: "split-comparison",
      headline: "You live on a crash site",
      eyebrow: "TINY RABBIT HOLES",
      chips: ["Nördlingen", "Middlesboro", "Follow for more"],
      metrics: [],
      annotations: ["Germany", "Kentucky"],
      places: [],
      searchQueries: [],
      mustShow: "",
    };
  }
  if (named) {
    return {
      kind: "photo",
      motif: "title-card",
      headline: named === "Nördlingen" ? "A town inside the Ries" : "Middlesboro, Kentucky",
      eyebrow: named === "Nördlingen" ? "NÖRDLINGEN, GERMANY" : "MIDDLESBORO, KENTUCKY",
      chips: ["Built in a crater", "Real town"],
      metrics: [],
      annotations: [],
      places: [{ name: named, lat: named === "Nördlingen" ? 48.85 : 36.61, lon: named === "Nördlingen" ? 10.49 : -83.72 }],
      searchQueries:
        named === "Nördlingen"
          ? ["Nördlingen Marktplatz", "Nördlingen Altstadt", "Nördlingen St. Georg Kirche"]
          : ["Middlesboro Kentucky downtown", "Middlesboro Kentucky aerial"],
      mustShow:
        named === "Nördlingen"
          ? "A ground-level view of the historic town of Nördlingen, showing its old town buildings, church or market square."
          : "A ground-level or elevated view of Middlesboro, Kentucky showing the town.",
    };
  }
  return {
    kind: "illustration",
    motif: "title-card",
    headline: clampWordCount(ctx.narration.replace(/[.,!?]/g, ""), 6) || "Tiny rabbit holes",
    eyebrow: "TEENY TINY RABBIT HOLES",
    chips: [],
    metrics: [],
    annotations: [],
    places: [],
    searchQueries: [],
    mustShow: "",
  };
}

export function buildFallbackDirectorPlan(
  doc: ProductionDocument,
  timeline: TimelineManifest,
): DirectorPlan {
  const contexts = buildSceneContexts(doc, timeline);
  const shots: DirectorShotPlan[] = contexts.map((ctx) => {
    const g = fallbackGoalFor(ctx);
    return {
      sceneId: ctx.sceneId,
      kind: g.kind,
      motif: g.motif,
      headline: g.headline,
      eyebrow: g.eyebrow,
      subline: undefined,
      focalWord: g.headline.split(/\s+/).sort((a, b) => b.length - a.length)[0],
      chips: g.chips,
      metrics: g.metrics,
      annotations: g.annotations,
      places: g.places,
      subject: g.headline,
      artNote: "",
      searchQueries: g.searchQueries,
      mustShow: g.mustShow,
      mustAvoid: [
        "satellite view",
        "aerial view",
        "false-color",
        "map",
        "diagram",
        "logo",
        "text overlay",
      ],
      illustrationBrief: g.headline,
    };
  });
  return {
    version: 1,
    projectId: doc.projectId,
    channelId: doc.channelId,
    generatedAt: new Date().toISOString(),
    basedOnTimelineHash: hashTimeline(timeline),
    overallDirection: "Deterministic fallback direction (LLM director unavailable).",
    shots,
    tokenUsage: [
      {
        stage: "visual_director.deterministic",
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        model: "deterministic-director-v1",
        cached: false,
        at: new Date().toISOString(),
      },
    ],
    model: "deterministic-director-v1",
    usedFallback: true,
  };
}

function normalizeShot(
  raw: any,
  ctx: SceneContext,
  fallback: DirectorShotPlan,
): DirectorShotPlan {
  const kind = normalizeKind(raw?.kind ?? raw?.visualType);
  const motif = normalizeMotif(raw?.motif, kind);
  const headline =
    clampWordCount(cleanText(raw?.headline, 80), 8) || fallback.headline;
  const eyebrow = cleanText(raw?.eyebrow, 36).toUpperCase() || fallback.eyebrow;
  const focalWordRaw = cleanText(raw?.focalWord, 40);
  const focalWord = textContains(headline, focalWordRaw)
    ? focalWordRaw
    : headline
        .split(/\s+/)
        .map((w) => w.replace(/[^A-Za-z0-9À-ÿ]/g, ""))
        .filter(Boolean)
        .sort((a, b) => b.length - a.length)[0] || "";

  const metrics: DirectorMetric[] = Array.isArray(raw?.metrics)
    ? raw.metrics
        .map((m: any) => ({
          value: cleanText(m?.value, 24),
          label: cleanText(m?.label, 40),
        }))
        .filter((m: DirectorMetric) => m.value && m.label)
        .slice(0, 3)
    : [];

  const places: DirectorPlace[] = Array.isArray(raw?.places)
    ? raw.places
        .map((p: any) => ({
          name: cleanText(p?.name, 40),
          lat: Number.isFinite(Number(p?.lat)) ? Number(p.lat) : null,
          lon: Number.isFinite(Number(p?.lon)) ? Number(p.lon) : null,
        }))
        .filter((p: DirectorPlace) => p.name)
        .slice(0, 4)
    : [];

  const searchQueries = asStringList(raw?.searchQueries, 4, 60);
  const mustAvoid: string[] = Array.from(
    new Set<string>(
      (Array.isArray(raw?.mustAvoid) ? (raw.mustAvoid as unknown[]) : [])
        .flatMap((m: unknown) => String(m ?? "").split(/\s*,\s*/))
        .map((m: string) => cleanText(m, 40))
        .filter((m: string) => m.length > 0),
    ),
  ).slice(0, 10);
  for (const required of ["satellite view", "aerial view", "false-color", "map", "logo", "text overlay"]) {
    if (!mustAvoid.some((m) => m.toLowerCase() === required)) mustAvoid.push(required);
  }

  return {
    sceneId: ctx.sceneId,
    kind,
    motif,
    headline,
    eyebrow,
    subline: cleanText(raw?.subline, 100) || undefined,
    focalWord,
    chips: asStringList(raw?.chips, 3, 36),
    metrics: metrics.length ? metrics : fallback.metrics,
    annotations: asStringList(raw?.annotations, 4, 36),
    places: places.length ? places : fallback.places,
    subject: cleanText(raw?.subject, 160) || fallback.subject,
    artNote: cleanText(raw?.artNote, 220) || fallback.artNote,
    searchQueries:
      searchQueries.length > 0
        ? searchQueries
        : kind === "photo"
          ? fallback.searchQueries
          : [],
    mustShow: cleanText(raw?.mustShow, 200) || fallback.mustShow,
    mustAvoid,
    illustrationBrief:
      cleanText(raw?.illustrationBrief, 320) || fallback.illustrationBrief,
  };
}

export interface GenerateDirectorPlanOptions {
  log?: (msg: string) => void;
  timeoutMs?: number;
  temperature?: number;
}

/**
 * Use the configured LLM as a Visual Director: it reads the locked narration and
 * timeline, then chooses per-scene approach (verified photo, diagram, or vector
 * illustration) plus exact on-screen copy and art direction.
 *
 * Falls back to a deterministic plan if the gateway is unavailable so the
 * pipeline never dies silently.
 */
export async function generateDirectorPlan(
  doc: ProductionDocument,
  timeline: TimelineManifest,
  opts: GenerateDirectorPlanOptions = {},
): Promise<DirectorPlan> {
  const log = opts.log ?? (() => {});
  const contexts = buildSceneContexts(doc, timeline);
  const fallback = buildFallbackDirectorPlan(doc, timeline);
  const fallbackByScene = new Map(
    fallback.shots.map((s) => [s.sceneId, s] as const),
  );

  const visual = doc.avBlueprint?.visual;
  const context = {
    project: {
      title: doc.brief?.title || "",
      subject: doc.brief?.subject || "",
      angle: doc.brief?.angle || "",
      format: doc.brief?.format || "short",
      hasHumor: doc.brief?.hasHumor ?? false,
      style: visual?.style || "2d-vector",
      lookId: visual?.lookId || "editorial",
      palette: visual?.palette,
      typography: visual?.typography,
      resolution: visual?.resolution || [1080, 1920],
      fps: visual?.fps || 30,
    },
    totalDurationSec: timeline.totalDurationSec,
    scenes: contexts.map((ctx) => ({
      sceneId: ctx.sceneId,
      startSec: ctx.startSec,
      endSec: ctx.endSec,
      durationSec: ctx.durationSec,
      narration: ctx.narration,
      lineTexts: ctx.lineTexts,
      onScreenTextHints: ctx.onScreenHints,
      // Scene plans from the AV blueprint can be misaligned with the audio
      // timeline. We pass them only as a weak hint and the narration wins.
      blueprintHint: {
        title: scenePlanFor(doc, ctx.sceneId)?.title || "",
        heroVisual: scenePlanFor(doc, ctx.sceneId)?.heroVisual || "",
        focalWord: scenePlanFor(doc, ctx.sceneId)?.focalWord || "",
      },
    })),
  };

  log(
    `[director] Planning ${contexts.length} scenes with LLM (${contexts.map((c) => c.durationSec + "s").join(", ")})...`,
  );

  const res = await callGatewayJson(
    DIRECTOR_SYSTEM,
    `Plan the visuals for this video. Context JSON:\n${JSON.stringify(context, null, 2)}\n\nReturn the JSON plan now. Include exactly one shot per sceneId in order.`,
    {
      stage: "visual_director.plan",
      temperature: opts.temperature ?? 0.35,
      // Five scenes with copy + art direction needs room; a truncated response
      // fails JSON parsing, so give the director a generous completion budget.
      maxTokens: 7000,
      timeoutMs: opts.timeoutMs ?? 150_000,
    },
  );

  if (!res.ok || !res.data) {
    log(
      `[director] LLM planning failed (${res.error || "no data"}). Using deterministic fallback plan.`,
    );
    return fallback;
  }

  const rawShots: any[] = Array.isArray(res.data.shots)
    ? res.data.shots
    : [];
  const rawByScene = new Map<number, any>();
  rawShots.forEach((s, i) => {
    const id = Number(s?.sceneId);
    if (Number.isFinite(id)) rawByScene.set(id, s);
    else if (contexts[i]) rawByScene.set(contexts[i].sceneId, s);
  });

  const shots: DirectorShotPlan[] = contexts.map((ctx, i) => {
    const fb = fallbackByScene.get(ctx.sceneId) || fallback.shots[Math.min(i, fallback.shots.length - 1)];
    return normalizeShot(rawByScene.get(ctx.sceneId), ctx, fb);
  });

  // Enforce the "no satellite slideshow" rule: at most 40% photo scenes.
  const maxPhotos = Math.max(1, Math.floor(contexts.length * 0.4 + 0.0001));
  let photoCount = 0;
  for (const shot of shots) {
    if (shot.kind !== "photo") continue;
    photoCount++;
    if (photoCount > maxPhotos) {
      shot.kind = "illustration";
      if (!["split-comparison", "title-card", "map-route"].includes(shot.motif)) {
        shot.motif = "title-card";
      }
      shot.searchQueries = [];
      shot.mustShow = "";
      log(
        `[director] Scene ${shot.sceneId}: photo cap (${maxPhotos}) reached - downgraded to illustration.`,
      );
    }
  }

  const usage: TokenUsageLog[] =
    res.usageLog && res.usageLog.totalTokens > 0 ? [res.usageLog] : [];

  log(
    `[director] Plan ready via ${res.modelUsed || "LLM"}: ${shots
      .map((s) => `s${s.sceneId}=${s.kind}/${s.motif}`)
      .join(", ")}`,
  );

  return {
    version: 1,
    projectId: doc.projectId,
    channelId: doc.channelId,
    generatedAt: new Date().toISOString(),
    basedOnTimelineHash: hashTimeline(timeline),
    overallDirection: cleanText(res.data.overallDirection, 320),
    shots,
    tokenUsage: usage,
    model: res.modelUsed || "unknown",
    usedFallback: false,
  };
}

/**
 * Apply a director shot plan onto a deterministic VisualShot, overriding the
 * visual intent, copy, palette/layout hints and search queries while keeping
 * the locked timing and narration metadata from the blueprint.
 */
export function applyDirectorShotToVisualShot(
  shot: import("./types").VisualShot,
  plan: DirectorShotPlan,
): import("./types").VisualShot {
  const kind = plan.kind;
  const visualType: import("./types").VisualType =
    kind === "photo"
      ? "photo"
      : kind === "diagram"
        ? plan.motif === "map-route"
          ? "map"
          : "diagram"
        : "illustration";

  const templateId: import("./types").ShotTemplateId =
    kind === "photo"
      ? "photo_ken_burns_editorial"
      : plan.motif === "map-route"
        ? "map_location_markers"
        : plan.motif === "split-comparison"
          ? "split_screen_comparison"
          : plan.motif === "stat-cards" || plan.motif === "impact-speed"
            ? "animated_stats_data"
            : plan.motif === "erosion-layers" || plan.motif === "crater-cross-section"
              ? "scientific_cross_section"
              : plan.motif === "timeline"
                ? "timeline_sequence"
                : "editorial_title_hook";

  // Every non-photo scene is built as a purpose-made GiveMotion vector scene.
  const renderer: import("./types").VisualRenderer = "givemotion";

  return {
    ...shot,
    visualType,
    templateId,
    renderer,
    visualDescription: plan.illustrationBrief || plan.subject || shot.visualDescription,
    assetSearchQueries: kind === "photo" ? plan.searchQueries : [],
    assetSourceRequirements: {
      ...shot.assetSourceRequirements,
      mediaTypes: ["image"],
      subjectKeywords: [
        ...plan.subject.toLowerCase().split(/\W+/).filter((w) => w.length > 3),
        ...plan.mustShow.toLowerCase().split(/\W+/).filter((w) => w.length > 3),
      ].slice(0, 10),
      geographicTerms: plan.places.length
        ? plan.places.map((p) => p.name)
        : [],
      preferredProviders: ["wikimedia", "nasa", "openverse", "internet-archive"],
    },
    textOverlay: {
      eyebrow: plan.eyebrow,
      headline: plan.headline,
      subline: plan.subline,
      label: plan.chips[0],
      isIllustrativeBadge: kind !== "photo",
      position: "top",
    },
    animationInstructions: {
      ...shot.animationInstructions,
      templateParams: {
        ...shot.animationInstructions.templateParams,
        ...plan,
        isIllustrative: kind !== "photo",
      },
    },
    fallbackStrategy: {
      type: "givemotion_template",
      templateId,
      reason: `Director fallback for shot ${shot.shotId} (${kind}/${plan.motif}).`,
      markIllustrative: true,
    },
    director: plan,
  };
}

/**
 * Build a complete blueprint from the deterministic generator, then overlay the
 * LLM director's per-scene visual concepts, copy and search briefs on top.
 */
export function applyDirectorPlanToBlueprint(
  blueprint: import("./types").VisualBlueprint,
  plan: DirectorPlan,
): import("./types").VisualBlueprint {
  const byScene = new Map(plan.shots.map((s) => [s.sceneId, s] as const));
  const shots = blueprint.shots.map((shot, i) => {
    const p =
      byScene.get(shot.sceneId) ||
      plan.shots.find((s) => s.sceneId === shot.sceneId) ||
      plan.shots[Math.min(i, plan.shots.length - 1)];
    return p ? applyDirectorShotToVisualShot(shot, p) : shot;
  });
  return {
    ...blueprint,
    shots,
    tokenUsage: [...(blueprint.tokenUsage || []), ...(plan.tokenUsage || [])],
    generatedAt: new Date().toISOString(),
  };
}
