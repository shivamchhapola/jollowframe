import type { AssetCandidate, AssetMediaType, AssetProviderId, LicensePolicy } from '../../types';
import type { AssetProvider } from './wikimedia';
import { buildAttributionText, evaluateLicense } from '../licensing.ts';

/**
 * Optional Pexels API adapter.
 * Gracefully skipped when PEXELS_API_KEY is not configured.
 */
export class PexelsProvider implements AssetProvider {
	readonly id: AssetProviderId = 'pexels';
	readonly label = 'Pexels';
	private readonly apiKey: string;

	constructor(apiKey?: string) {
		this.apiKey = (apiKey ?? process.env.PEXELS_API_KEY ?? '').trim();
	}

	isAvailable(): boolean {
		return this.apiKey.length > 0;
	}

	async search(
		query: string,
		opts: { mediaTypes: AssetMediaType[]; limit: number; policy: LicensePolicy },
	): Promise<AssetCandidate[]> {
		if (!this.isAvailable()) return [];
		const results: AssetCandidate[] = [];
		const perPage = Math.min(10, Math.max(3, opts.limit));

		if (opts.mediaTypes.includes('image')) {
			const res = await fetch(
				`https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=${perPage}&orientation=portrait`,
				{
					headers: { Authorization: this.apiKey },
					signal: AbortSignal.timeout(10_000),
				},
			).catch(() => null);
			if (res?.ok) {
				const data = (await res.json().catch(() => null)) as any;
				for (const photo of data?.photos || []) {
					const downloadUrl = photo?.src?.large2x || photo?.src?.original || photo?.src?.large;
					if (!downloadUrl) continue;
					const title = String(photo.alt || query).trim();
					const creator = String(photo.photographer || '').trim() || null;
					const licenseEvaluation = evaluateLicense('Pexels License', 'pexels', creator, opts.policy);
					results.push({
						id: `pexels:photo:${photo.id}`,
						provider: 'pexels',
						title,
						sourceWebsite: 'https://www.pexels.com',
						originalUrl: String(photo.url || 'https://www.pexels.com'),
						downloadUrl: String(downloadUrl),
						creator,
						license: licenseEvaluation.normalizedLicense,
						licenseUrl: 'https://www.pexels.com/license/',
						attributionRequired: false,
						attributionText: buildAttributionText(title, 'pexels', creator, licenseEvaluation.normalizedLicense),
						mediaType: 'image',
						width: Number(photo.width) || null,
						height: Number(photo.height) || null,
						durationSec: null,
						searchQuery: query,
						description: title,
						relevanceScore: 0,
						licenseEvaluation,
						localCachedPath: null,
					});
				}
			}
		}

		if (opts.mediaTypes.includes('video')) {
			const res = await fetch(
				`https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=${perPage}&orientation=portrait`,
				{
					headers: { Authorization: this.apiKey },
					signal: AbortSignal.timeout(10_000),
				},
			).catch(() => null);
			if (res?.ok) {
				const data = (await res.json().catch(() => null)) as any;
				for (const video of data?.videos || []) {
					const files: any[] = Array.isArray(video?.video_files) ? video.video_files : [];
					const best =
						files.find((f) => f.file_type === 'video/mp4' && (f.width ?? 0) >= 720) || files[0];
					if (!best?.link) continue;
					const title = String(video.url || query).split('/').filter(Boolean).pop() || query;
					const creator = String(video?.user?.name || '').trim() || null;
					const licenseEvaluation = evaluateLicense('Pexels License', 'pexels', creator, opts.policy);
					results.push({
						id: `pexels:video:${video.id}`,
						provider: 'pexels',
						title,
						sourceWebsite: 'https://www.pexels.com',
						originalUrl: String(video.url || 'https://www.pexels.com'),
						downloadUrl: String(best.link),
						creator,
						license: licenseEvaluation.normalizedLicense,
						licenseUrl: 'https://www.pexels.com/license/',
						attributionRequired: false,
						attributionText: buildAttributionText(title, 'pexels', creator, licenseEvaluation.normalizedLicense),
						mediaType: 'video',
						width: Number(best.width || video.width) || null,
						height: Number(best.height || video.height) || null,
						durationSec: Number(video.duration) || null,
						searchQuery: query,
						description: title,
						relevanceScore: 0,
						licenseEvaluation,
						localCachedPath: null,
					});
				}
			}
		}

		return results;
	}
}
