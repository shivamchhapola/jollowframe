import type {
	AssetAttributionEntry,
	AssetAttributionManifest,
	AssetCandidate,
	AssetProviderId,
	LicensePolicy,
	VisualBlueprint,
	VisualShot,
} from '../types';
import { AssetCache } from './cache';
import { DEFAULT_LICENSE_POLICY } from './licensing';
import { rankAndFilterCandidates } from './ranking';
import { WikimediaCommonsProvider, type AssetProvider } from './providers/wikimedia';
import { NasaLibraryProvider } from './providers/nasa';
import { InternetArchiveProvider } from './providers/internet-archive';
import { PexelsProvider } from './providers/pexels';
import { OpenverseProvider } from './providers/openverse';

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
	const minScore = opts.minRelevanceScore ?? 45;
	const limit = opts.maxCandidatesPerQuery ?? 8;
	const allProviders = opts.providers ?? createDefaultProviders();
	const preferred = shot.assetSourceRequirements.preferredProviders;

	// Order providers by shot preference, keeping only available ones
	const orderedProviders = [
		...preferred
			.map((id) => allProviders.find((p) => p.id === id))
			.filter((p): p is AssetProvider => Boolean(p && p.isAvailable())),
		...allProviders.filter((p) => p.isAvailable() && !preferred.includes(p.id)),
	];

	const queries = shot.assetSearchQueries.filter((q) => q.trim().length > 0);
	const queriesTried: string[] = [];
	const providersTried = new Set<AssetProviderId>();
	const seenIds = new Set<string>();
	const allCandidates: AssetCandidate[] = [];

	if (queries.length === 0 || (shot.visualType !== 'photo' && shot.visualType !== 'footage')) {
		return {
			selectedAssets: [],
			usesIllustrativeFallback: shot.visualType === 'photo' || shot.visualType === 'footage',
			isRealMedia: false,
			queriesTried,
			providersTried: [],
		};
	}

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
					log(`[assets] Provider ${provider.id} failed for "${query}": ${err instanceof Error ? err.message : String(err)}`);
					raw = [];
				}
			}

			for (const c of raw) {
				if (!seenIds.has(c.id)) {
					seenIds.add(c.id);
					allCandidates.push(c);
				}
			}

			// Early exit once we have a high-confidence verified match
			const rankedSoFar = rankAndFilterCandidates(allCandidates, shot.assetSourceRequirements, minScore);
			if (rankedSoFar.length > 0 && rankedSoFar[0].relevanceScore >= 75) {
				break;
			}
		}

		const rankedAfterProvider = rankAndFilterCandidates(allCandidates, shot.assetSourceRequirements, minScore);
		if (rankedAfterProvider.length > 0 && rankedAfterProvider[0].relevanceScore >= 75) {
			break;
		}
	}

	const ranked = rankAndFilterCandidates(allCandidates, shot.assetSourceRequirements, minScore);
	if (ranked.length === 0) {
		log(`[assets] Shot ${shot.shotId}: no verified real asset met relevance >= ${minScore}. Falling back to ${shot.fallbackStrategy.templateId}.`);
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
	for (const candidate of ranked.slice(0, 3)) {
		if (!shouldDownload) {
			selected.push(candidate);
			break;
		}
		const localPath = await opts.cache.downloadAndCache(candidate);
		if (localPath) {
			selected.push({ ...candidate, localCachedPath: localPath });
			log(`[assets] Shot ${shot.shotId}: selected "${candidate.title}" (${candidate.provider}, score ${candidate.relevanceScore}, ${candidate.license}).`);
			break;
		}
	}

	if (selected.length === 0) {
		log(`[assets] Shot ${shot.shotId}: download failed for top candidates. Falling back to ${shot.fallbackStrategy.templateId}.`);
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

export function buildAssetAttributionManifest(bp: VisualBlueprint): AssetAttributionManifest {
	const assets: AssetAttributionEntry[] = [];
	const illustrativeShotIds: string[] = [];
	let realMediaShots = 0;
	let realMediaScreenTimeSec = 0;

	for (const shot of bp.shots) {
		const dur = Math.max(0, shot.endTime - shot.startTime);
		if (shot.isRealMedia && !shot.usesIllustrativeFallback && shot.selectedAssets.length > 0) {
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
	const pct = bp.totalDurationSec > 0 ? Math.round((roundedRealSec / bp.totalDurationSec) * 1000) / 10 : 0;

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
