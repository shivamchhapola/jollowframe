import type { AssetCandidate, AssetMediaType, AssetProviderId, LicensePolicy } from '../../types';
import type { AssetProvider } from './wikimedia';
import { buildAttributionText, evaluateLicense } from '../licensing.ts';

const USER_AGENT = 'JollowframeVisualPipeline/1.0 (https://github.com/shivamchhapola/jollowframe)';

/**
 * Internet Archive public API adapter.
 *
 * IMPORTANT: Never silently assume Internet Archive items are public domain.
 * Every candidate's `licenseurl` / `rights` field is evaluated strictly by
 * evaluateLicense(); items without clear verified licensing are rejected.
 */
export class InternetArchiveProvider implements AssetProvider {
	readonly id: AssetProviderId = 'internet-archive';
	readonly label = 'Internet Archive';

	isAvailable(): boolean {
		return true;
	}

	async search(
		query: string,
		opts: { mediaTypes: AssetMediaType[]; limit: number; policy: LicensePolicy },
	): Promise<AssetCandidate[]> {
		const iaTypes: string[] = [];
		if (opts.mediaTypes.includes('image')) iaTypes.push('image');
		if (opts.mediaTypes.includes('video')) iaTypes.push('movies');
		if (iaTypes.length === 0) return [];

		const q = `(${query}) AND mediatype:(${iaTypes.join(' OR ')})`;
		const params = new URLSearchParams({
			q,
			output: 'json',
			rows: String(Math.min(15, Math.max(5, opts.limit))),
			'fl[]': 'identifier',
		});
		// Append fields explicitly since URLSearchParams supports repeated keys
		for (const field of ['title', 'creator', 'mediatype', 'description', 'licenseurl', 'rights']) {
			params.append('fl[]', field);
		}

		const url = `https://archive.org/advancedsearch.php?${params.toString()}`;
		const res = await fetch(url, {
			headers: { 'User-Agent': USER_AGENT },
			signal: AbortSignal.timeout(12_000),
		}).catch(() => null);
		if (!res || !res.ok) return [];

		const data = (await res.json().catch(() => null)) as any;
		const docs: any[] = Array.isArray(data?.response?.docs) ? data.response.docs : [];
		const results: AssetCandidate[] = [];

		for (const doc of docs) {
			if (!doc?.identifier) continue;
			const id = String(doc.identifier);
			const rawMedia = String(doc.mediatype || '').toLowerCase();
			const mediaType: AssetMediaType = rawMedia === 'movies' ? 'video' : 'image';
			if (!opts.mediaTypes.includes(mediaType)) continue;

			const title = String(doc.title || id).trim();
			const creator = Array.isArray(doc.creator)
				? String(doc.creator[0] || '').trim() || null
				: doc.creator
					? String(doc.creator).trim()
					: null;
			const rawLicense = String(doc.licenseurl || doc.rights || '').trim();
			const description = String(Array.isArray(doc.description) ? doc.description[0] : doc.description || '').slice(0, 600);
			const originalUrl = `https://archive.org/details/${encodeURIComponent(id)}`;
			let downloadUrl =
				mediaType === 'image'
					? `https://archive.org/services/img/${encodeURIComponent(id)}`
					: '';
			if (mediaType === 'video') {
				try {
					const metadataRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(id)}`, {
						headers: { 'User-Agent': USER_AGENT },
						signal: AbortSignal.timeout(12_000),
					}).catch(() => null);
					if (metadataRes?.ok) {
						const metadata = await metadataRes.json().catch(() => null) as any;
						const files = Array.isArray(metadata?.files) ? metadata.files : [];
						const playable = files.find((f: any) => {
							const name = String(f?.name || '').toLowerCase();
							return /\.(mp4|webm)$/i.test(name) && !/\.ogv\.mp4$/i.test(name);
						});
						if (playable?.name) downloadUrl = `https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(String(playable.name))}`;
					}
				} catch { /* candidate rejected by missing download URL */ }
			}
			if (!downloadUrl) continue;

			const licenseEvaluation = evaluateLicense(rawLicense, 'internet-archive', creator, opts.policy);

			results.push({
				id: `internet-archive:${id}`,
				provider: 'internet-archive',
				title,
				sourceWebsite: 'https://archive.org',
				originalUrl,
				downloadUrl,
				creator,
				license: licenseEvaluation.normalizedLicense,
				licenseUrl: rawLicense.startsWith('http') ? rawLicense : null,
				attributionRequired: licenseEvaluation.requiresAttribution,
				attributionText: buildAttributionText(title, 'internet-archive', creator, licenseEvaluation.normalizedLicense),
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
