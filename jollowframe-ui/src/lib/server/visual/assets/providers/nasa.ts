import type { AssetCandidate, AssetMediaType, AssetProviderId, LicensePolicy } from '../../types';
import type { AssetProvider } from './wikimedia';
import { buildAttributionText, evaluateLicense } from '../licensing.ts';

const USER_AGENT = 'JollowframeVisualPipeline/1.0 (https://github.com/shivamchhapola/jollowframe)';

export class NasaLibraryProvider implements AssetProvider {
	readonly id: AssetProviderId = 'nasa';
	readonly label = 'NASA Image and Video Library';

	isAvailable(): boolean {
		return true;
	}

	async search(
		query: string,
		opts: { mediaTypes: AssetMediaType[]; limit: number; policy: LicensePolicy },
	): Promise<AssetCandidate[]> {
		const mediaTypeParam = opts.mediaTypes.join(',');
		const params = new URLSearchParams({
			q: query,
			media_type: mediaTypeParam || 'image',
			page_size: String(Math.min(20, Math.max(5, opts.limit))),
		});

		const url = `https://images-api.nasa.gov/search?${params.toString()}`;
		const res = await fetch(url, {
			headers: { 'User-Agent': USER_AGENT },
			signal: AbortSignal.timeout(12_000),
		}).catch(() => null);
		if (!res || !res.ok) return [];

		const data = (await res.json().catch(() => null)) as any;
		const items = Array.isArray(data?.collection?.items) ? data.collection.items : [];
		const results: AssetCandidate[] = [];

		for (const item of items) {
			const meta = item?.data?.[0];
			if (!meta?.nasa_id) continue;
			const rawMediaType = String(meta.media_type || '').toLowerCase();
			const mediaType: AssetMediaType = rawMediaType === 'video' ? 'video' : 'image';
			if (!opts.mediaTypes.includes(mediaType)) continue;

			const links: any[] = Array.isArray(item.links) ? item.links : [];
			const previewLink = links.find((l) => l.rel === 'preview' && l.render === 'image') || links[0];
			let downloadUrl = mediaType === 'image' ? String(previewLink?.href || '') : '';
			if (mediaType === 'video') {
				try {
					const assetRes = await fetch(`https://images-assets.nasa.gov/video/${encodeURIComponent(meta.nasa_id)}/${encodeURIComponent(meta.nasa_id)}~orig.mp4`, {
						headers: { 'User-Agent': USER_AGENT },
						signal: AbortSignal.timeout(12_000),
					});
					if (assetRes.ok) downloadUrl = assetRes.url;
				} catch { /* fall through to details page */ }
			}
			if (!downloadUrl) continue;

			const title = String(meta.title || meta.nasa_id).trim();
			const creator = String(meta.photographer || meta.center || 'NASA').trim();
			const description = String(meta.description || '').slice(0, 600);
			const originalUrl = `https://images.nasa.gov/details/${encodeURIComponent(meta.nasa_id)}`;
			const licenseEvaluation = evaluateLicense('NASA Public Domain', 'nasa', creator, opts.policy);

			results.push({
				id: `nasa:${meta.nasa_id}`,
				provider: 'nasa',
				title,
				sourceWebsite: 'https://images.nasa.gov',
				originalUrl,
				downloadUrl: downloadUrl || originalUrl,
				creator,
				license: licenseEvaluation.normalizedLicense,
				licenseUrl: 'https://www.nasa.gov/nasa-brand-center/images-and-media/',
				attributionRequired: true,
				attributionText: buildAttributionText(title, 'nasa', creator, licenseEvaluation.normalizedLicense),
				mediaType,
				width: null,
				height: null,
				durationSec: null,
				searchQuery: query,
				description,
				relevanceScore: 0,
				licenseEvaluation,
				localCachedPath: null,
			});
		}

		return results;
	}
}
