import type {
  AssetAttributionEntry,
  AssetAttributionManifest,
  AssetCandidate,
  AssetProviderId,
  ImageVerificationVerdict,
  LicensePolicy,
  VisualBlueprint,
  VisualShot,
} from "../types";
import { AssetCache } from "./cache.ts";
import { DEFAULT_LICENSE_POLICY } from "./licensing.ts";
import { rankAndFilterCandidates } from "./ranking.ts";
import {
  WikimediaCommonsProvider,
  type AssetProvider,
} from "./providers/wikimedia.ts";
import { NasaLibraryProvider } from "./providers/nasa.ts";
import { InternetArchiveProvider } from "./providers/internet-archive.ts";
import { PexelsProvider } from "./providers/pexels.ts";
import { OpenverseProvider } from "./providers/openverse.ts";

export function createDefaultProviders(pexelsApiKey?: string): AssetProvider[] {
  return [
    new WikimediaCommonsProvider(),
    new NasaLibraryProvider(),
    new InternetArchiveProvider(),
    new OpenverseProvider(),
    new PexelsProvider(pexelsApiKey),
  ];
}

export interface AssetResearchOptions {
  providers?: AssetProvider[];
  cache: AssetCache;
  policy?: LicensePolicy;
  minRelevanceScore?: number;
  maxCandidatesPerQuery?: number;
  download?: boolean;
  log?: (msg: string) => void;
  /** When provided, every downloaded candidate is verified by a vision model before selection. */
  verify?: (candidate: AssetCandidate) => Promise<ImageVerificationVerdict>;
  /** Asset IDs already used by other shots (never reuse the same photo twice). */
  excludeAssetIds?: Set<string>;
  /** Use only the director's queries (do not inject the legacy hardcoded place queries). */
  useDirectedQueriesOnly?: boolean;
  maxVerifyCandidates?: number;
}

/**
 * Search multiple queries across prioritized asset providers, rank candidates
 * deterministically, download the best verified match into the disk cache, and
 * gracefully fall back to the shot's illustrative template if nothing suitable is found.
 */
export async function resolveAssetsForShot(
  shot: VisualShot,
  opts: AssetResearchOptions,
): Promise<{
  selectedAssets: AssetCandidate[];
  usesIllustrativeFallback: boolean;
  isRealMedia: boolean;
  queriesTried: string[];
  providersTried: AssetProviderId[];
}> {
  const log = opts.log ?? (() => {});
  const policy = opts.policy ?? DEFAULT_LICENSE_POLICY;
  const minScore = opts.minRelevanceScore ?? (opts.verify ? 30 : 48);
  const limit = opts.maxCandidatesPerQuery ?? 8;
  const allProviders = opts.providers ?? createDefaultProviders();
  const preferred = shot.assetSourceRequirements.preferredProviders;
  const exclude = opts.excludeAssetIds ?? new Set<string>();
  const useVerify = Boolean(opts.verify);

  // Order providers by shot preference, keeping only available ones
  const orderedProviders = [
    ...preferred
      .map((id) => allProviders.find((p) => p.id === id))
      .filter((p): p is AssetProvider => Boolean(p && p.isAvailable())),
    ...allProviders.filter((p) => p.isAvailable() && !preferred.includes(p.id)),
  ];

  const namedPlaceQueries: string[] = [];
  if (!opts.useDirectedQueriesOnly) {
    for (const place of shot.assetSourceRequirements.geographicTerms) {
      const normalizedPlace = place
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
      if (/nordlingen/i.test(normalizedPlace))
        namedPlaceQueries.push(
          "Nördlingen Germany aerial photograph",
          "Nördlingen town aerial view",
          "Nördlinger Ries satellite image",
          "Nördlinger Ries aerial",
          "Nördlingen town photograph",
        );
      if (/middlesboro/i.test(normalizedPlace))
        namedPlaceQueries.push(
          "Middlesboro Kentucky aerial photograph",
          "Middlesboro Kentucky map aerial",
          "Middlesboro meteor crater satellite image",
        );
    }
  }
  const queries = Array.from(
    new Set([
      ...namedPlaceQueries,
      ...shot.assetSearchQueries.filter((q) => q.trim().length > 0),
    ]),
  ).filter((q) => q.trim().length > 0);
  const queriesTried: string[] = [];
  const providersTried = new Set<AssetProviderId>();
  const seenIds = new Set<string>();
  const allCandidates: AssetCandidate[] = [];

  if (
    queries.length === 0 ||
    !["photo", "footage", "map"].includes(shot.visualType)
  ) {
    return {
      selectedAssets: [],
      usesIllustrativeFallback: true,
      isRealMedia: false,
      queriesTried,
      providersTried: [],
    };
  }

  const eligible = (c: AssetCandidate) => !exclude.has(c.id);

  for (const provider of orderedProviders) {
    providersTried.add(provider.id);
    for (const query of queries) {
      queriesTried.push(`${provider.id}:${query}`);
      let raw = await opts.cache.getCachedSearch(provider.id, query);
      if (!raw) {
        try {
          raw = await provider.search(query, {
            mediaTypes: shot.assetSourceRequirements.mediaTypes,
            limit,
            policy,
          });
          await opts.cache.setCachedSearch(provider.id, query, raw);
        } catch (err) {
          log(
            `[assets] Provider ${provider.id} failed for "${query}": ${err instanceof Error ? err.message : String(err)}`,
          );
          raw = [];
        }
      }

      for (const c of raw) {
        if (!seenIds.has(c.id) && eligible(c)) {
          seenIds.add(c.id);
          allCandidates.push(c);
        }
      }

      if (!useVerify) {
        // Legacy behavior: early exit once we have a high-confidence deterministic match
        const rankedSoFar = rankAndFilterCandidates(
          allCandidates,
          shot.assetSourceRequirements,
          minScore,
        );
        if (rankedSoFar.length > 0 && rankedSoFar[0].relevanceScore >= 75) {
          break;
        }
      }
    }

    const rankedAfterProvider = rankAndFilterCandidates(
      allCandidates,
      shot.assetSourceRequirements,
      minScore,
    );
    if (useVerify) {
      // Collect enough candidates to verify without hammering every provider.
      if (rankedAfterProvider.length >= 8) break;
    } else if (
      rankedAfterProvider.length > 0 &&
      rankedAfterProvider[0].relevanceScore >= 75
    ) {
      break;
    }
  }

  const ranked = rankAndFilterCandidates(
    allCandidates,
    shot.assetSourceRequirements,
    minScore,
  ).filter(eligible);
  if (ranked.length === 0) {
    log(
      `[assets] Shot ${shot.shotId}: no verified real asset met relevance >= ${minScore}. Falling back to ${shot.fallbackStrategy.templateId}.`,
    );
    return {
      selectedAssets: [],
      usesIllustrativeFallback: true,
      isRealMedia: false,
      queriesTried,
      providersTried: Array.from(providersTried),
    };
  }

  const selected: AssetCandidate[] = [];
  const shouldDownload = opts.download !== false;

  if (useVerify && shouldDownload) {
    const maxToVerify = opts.maxVerifyCandidates ?? 5;
    let verifiedAttempts = 0;
    for (const candidate of ranked) {
      if (verifiedAttempts >= maxToVerify) break;
      verifiedAttempts++;
      const localPath = await opts.cache.downloadAndCache(candidate);
      if (!localPath) {
        log(
          `[assets] Shot ${shot.shotId}: download failed for "${candidate.title}" (${candidate.provider}).`,
        );
        continue;
      }
      const withPath: AssetCandidate = { ...candidate, localCachedPath: localPath };
      let verdict: ImageVerificationVerdict;
      try {
        verdict = await opts.verify!(withPath);
      } catch (err) {
        verdict = {
          accepted: false,
          score: 0,
          description: "",
          issues: ["verifier threw"],
          reason: err instanceof Error ? err.message : String(err),
          error: err instanceof Error ? err.message : String(err),
        };
      }
      if (verdict.accepted) {
        selected.push({ ...withPath, verification: verdict });
        log(
          `[assets] Shot ${shot.shotId}: ACCEPTED "${candidate.title}" (${candidate.provider}, vision score ${verdict.score}, det ${candidate.relevanceScore}, ${candidate.license}) - ${verdict.reason}`,
        );
        break;
      }
      log(
        `[assets] Shot ${shot.shotId}: rejected "${candidate.title}" (${candidate.provider}, vision ${verdict.score}): ${verdict.reason || verdict.issues.join("; ")}`,
      );
    }
  } else {
    for (const candidate of ranked.slice(0, 3)) {
      if (!shouldDownload) {
        selected.push(candidate);
        break;
      }
      const localPath = await opts.cache.downloadAndCache(candidate);
      if (localPath) {
        selected.push({ ...candidate, localCachedPath: localPath });
        log(
          `[assets] Shot ${shot.shotId}: selected "${candidate.title}" (${candidate.provider}, score ${candidate.relevanceScore}, ${candidate.license}).`,
        );
        break;
      }
    }
  }

  if (selected.length === 0) {
    log(
      `[assets] Shot ${shot.shotId}: no candidate passed ${
        useVerify ? "vision verification" : "download"
      }. Falling back to ${shot.fallbackStrategy.templateId}.`,
    );
    return {
      selectedAssets: [],
      usesIllustrativeFallback: true,
      isRealMedia: false,
      queriesTried,
      providersTried: Array.from(providersTried),
    };
  }

  return {
    selectedAssets: selected,
    usesIllustrativeFallback: false,
    isRealMedia: true,
    queriesTried,
    providersTried: Array.from(providersTried),
  };
}

export function buildAssetAttributionManifest(
  bp: VisualBlueprint,
): AssetAttributionManifest {
  const assets: AssetAttributionEntry[] = [];
  const illustrativeShotIds: string[] = [];
  let realMediaShots = 0;
  let realMediaScreenTimeSec = 0;

  for (const shot of bp.shots) {
    const dur = Math.max(0, shot.endTime - shot.startTime);
    if (
      shot.isRealMedia &&
      !shot.usesIllustrativeFallback &&
      shot.selectedAssets.length > 0
    ) {
      realMediaShots++;
      realMediaScreenTimeSec += dur;
      for (const a of shot.selectedAssets) {
        assets.push({
          shotId: shot.shotId,
          provider: a.provider,
          title: a.title,
          sourceWebsite: a.sourceWebsite,
          originalUrl: a.originalUrl,
          downloadUrl: a.downloadUrl,
          creator: a.creator,
          license: a.license,
          attributionRequired: a.attributionRequired,
          attributionText: a.attributionText,
          mediaType: a.mediaType,
          width: a.width,
          height: a.height,
          durationSec: a.durationSec,
          searchQuery: a.searchQuery,
          relevanceScore: a.relevanceScore,
          localCachedPath: a.localCachedPath,
        });
      }
    } else {
      illustrativeShotIds.push(shot.shotId);
    }
  }

  const roundedRealSec = Math.round(realMediaScreenTimeSec * 1000) / 1000;
  const pct =
    bp.totalDurationSec > 0
      ? Math.round((roundedRealSec / bp.totalDurationSec) * 1000) / 10
      : 0;

  return {
    version: 1,
    projectId: bp.projectId,
    channelId: bp.channelId,
    generatedAt: new Date().toISOString(),
    totalShots: bp.shots.length,
    realMediaShots,
    illustrativeShots: illustrativeShotIds.length,
    realMediaScreenTimeSec: roundedRealSec,
    totalDurationSec: bp.totalDurationSec,
    realMediaScreenTimePct: pct,
    assets,
    illustrativeShotIds,
  };
}
