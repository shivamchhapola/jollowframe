import type { AssetCandidate, AssetMediaType, AssetProviderId, LicensePolicy } from '../../types';
import type { AssetProvider } from './wikimedia';
import { buildAttributionText, evaluateLicense } from '../licensing';

export class OpenverseProvider implements AssetProvider {
	readonly id: AssetProviderId = 'openverse';
	readonly label = 'Openverse';

	isAvailable(): boolean { return true; }

	async search(
		query: string,
		opts: { mediaTypes: AssetMediaType[]; limit: number; policy: LicensePolicy },
	): Promise<AssetCandidate[]> {
		if (!opts.mediaTypes.includes('image')) return [];
		const params = new URLSearchParams({
			q: query,
			page_size: String(Math.min(20, Math.max(5, opts.limit))),
			license_type: 'commercial',
			mature: 'false',
			filter_dead: 'true',
		});
		const res = await fetch(`https://api.openverse.org/v1/images/?${params}`, {
			headers: { 'User-Agent': 'JollowframeVisualPipeline/1.0' },
			signal: AbortSignal.timeout(12_000),
		}).catch(() => null);
		if (!res?.ok) return [];
		const data = await res.json().catch(() => null) as any;
		const results: AssetCandidate[] = [];
		for (const item of Array.isArray(data?.results) ? data.results : []) {
			if (!item?.url) continue;
			const rawLicense = String(item.license || '').trim();
			const licenseVersion = String(item.license_version || '').trim();
			const creator = item.creator ? String(item.creator).trim() : null;
			const licenseText = `${rawLicense}${licenseVersion ? ` ${licenseVersion}` : ''}`.trim();
			const evaluation = evaluateLicense(licenseText, 'openverse' as any, creator, opts.policy);
			const title = String(item.title || 'Openverse image').trim();
			results.push({
				id: `openverse:${item.id || item.url}`,
				provider: 'openverse' as any,
				title,
				sourceWebsite: 'https://openverse.org',
				originalUrl: String(item.foreign_landing_url || item.detail_url || item.url),
				downloadUrl: String(item.url),
				creator,
				license: evaluation.normalizedLicense,
				licenseUrl: item.license_url || null,
				attributionRequired: evaluation.requiresAttribution,
				attributionText: item.attribution || buildAttributionText(title, 'openverse' as any, creator, evaluation.normalizedLicense),
				mediaType: 'image',
				width: Number(item.width) || null,
				height: Number(item.height) || null,
				durationSec: null,
				searchQuery: query,
				description: String(item.description || item.title || '').slice(0, 600),
				relevanceScore: 0,
				licenseEvaluation: evaluation,
				localCachedPath: null,
			});
		}
		return results;
	}
}
