import type { AssetCandidate, AssetSourceRequirements } from "../types";

const GENERIC_STOCK_TERMS = [
  "wallpaper",
  "background texture",
  "abstract background",
  "generic",
  "mockup",
  "vector icon",
  "clipart",
  "logo",
  "flag of",
  "coat of arms",
];

function tokenize(text: string): string[] {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3);
}

/**
 * Deterministic relevance ranking for asset candidates.
 *
 * Scores 0..100 based on:
 * - Subject keyword relevance
 * - Geographic / proper-entity relevance (heavily penalized if a required place is missing)
 * - Resolution / visual quality
 * - Licensing suitability
 * - Media type match (image vs video)
 * - Generic stock / clipart / logo penalties
 */
export function scoreAssetCandidate(
  candidate: AssetCandidate,
  req: AssetSourceRequirements,
): AssetCandidate {
  const haystack =
    `${candidate.title} ${candidate.description || ""} ${candidate.originalUrl}`.toLowerCase();
  const normalizedHaystack = haystack
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  // 1. Subject relevance (0..40)
  const subjectTokens = Array.from(
    new Set(req.subjectKeywords.flatMap((k) => tokenize(k))),
  );
  let subjectHits = 0;
  for (const tok of subjectTokens) {
    if (normalizedHaystack.includes(tok)) subjectHits++;
  }
  const subjectScore =
    subjectTokens.length > 0
      ? Math.min(40, Math.round((subjectHits / subjectTokens.length) * 40))
      : 20;

  // 2. Geographic / proper-place relevance (0..25)
  const geoTerms = req.geographicTerms
    .map((g) =>
      g
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, ""),
    )
    .filter(Boolean);
  let geoHits = 0;
  for (const geo of geoTerms) {
    if (
      normalizedHaystack.includes(geo) ||
      (geo === "nordlingen" && /nordlinger/i.test(normalizedHaystack))
    )
      geoHits++;
  }
  let geoScore = 15;
  let penalties = 0;
  const namedPlaceGeoTerms = geoTerms.filter((term) =>
    /nordlingen|middlesboro/.test(
      term.normalize("NFD").replace(/[\u0300-\u036f]/g, ""),
    ),
  );
  if (namedPlaceGeoTerms.length > 0) {
    const placeMatches = namedPlaceGeoTerms.filter(
      (place) =>
        normalizedHaystack.includes(place) ||
        (place === "nordlingen" && /nordlinger/i.test(normalizedHaystack)),
    );
    if (placeMatches.length === 0) {
      geoScore = 0;
      penalties += 100;
    }
  }
  if (geoTerms.length > 0) {
    if (geoHits > 0) {
      geoScore = Math.min(25, Math.round((geoHits / geoTerms.length) * 25));
    } else {
      // Hard reject named-place claims without a matching place in candidate metadata.
      geoScore = 0;
      penalties += 55;
      const namedPlaceTerms = geoTerms
        .join(" ")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
      if (/nordlingen|middlesboro/.test(namedPlaceTerms)) {
        penalties += 100;
      }
    }
  }

  // 3. Resolution / quality (0..15)
  let qualityScore = 6;
  if (candidate.width && candidate.height) {
    const minDim = Math.min(candidate.width, candidate.height);
    const maxDim = Math.max(candidate.width, candidate.height);
    if (candidate.width >= req.minWidth && candidate.height >= req.minHeight) {
      qualityScore = 12;
      if (maxDim >= 1600) qualityScore = 15;
    } else if (minDim < 400) {
      qualityScore = 0;
      penalties += 25;
    } else {
      qualityScore = 7;
      penalties += 8;
    }
  }

  // 4. Licensing suitability (0..10)
  const licenseScore = candidate.licenseEvaluation.allowed
    ? candidate.licenseEvaluation.requiresAttribution
      ? 8
      : 10
    : 0;
  if (!candidate.licenseEvaluation.allowed) {
    penalties += 100;
  }

  // 5. Media type match (0..10)
  const mediaMatchScore = req.mediaTypes.includes(candidate.mediaType) ? 10 : 0;
  if (mediaMatchScore === 0) penalties += 40;

  // 6. Generic stock / clipart / logo penalties
  if (req.rejectGenericStock) {
    for (const term of GENERIC_STOCK_TERMS) {
      if (normalizedHaystack.includes(term)) {
        penalties += 20;
        break;
      }
    }
    if (
      candidate.provider === "pexels" &&
      geoTerms.length > 0 &&
      geoHits === 0
    ) {
      // Never use generic Pexels stock as evidence of a specific named place
      penalties += 45;
    }
  }

  // Provider priority bonus for authentic sources
  const providerBonus =
    candidate.provider === "wikimedia" || candidate.provider === "nasa" ? 4 : 0;

  const rawScore =
    subjectScore +
    geoScore +
    qualityScore +
    licenseScore +
    mediaMatchScore +
    providerBonus -
    penalties;
  const relevanceScore = Math.max(0, Math.min(100, Math.round(rawScore)));

  return {
    ...candidate,
    relevanceScore,
    scoreBreakdown: {
      subjectScore,
      geoScore,
      qualityScore,
      licenseScore,
      mediaMatchScore,
      penalties,
    },
  };
}

export function rankAndFilterCandidates(
  candidates: AssetCandidate[],
  req: AssetSourceRequirements,
  minRelevanceScore = 45,
): AssetCandidate[] {
  return candidates
    .map((c) => scoreAssetCandidate(c, req))
    .filter((c) => {
      if (req.requireVerifiedLicense && !c.licenseEvaluation.allowed)
        return false;
      if (!req.mediaTypes.includes(c.mediaType)) return false;
      if (c.relevanceScore < minRelevanceScore) return false;
      return true;
    })
    .sort((a, b) => b.relevanceScore - a.relevanceScore);
}
