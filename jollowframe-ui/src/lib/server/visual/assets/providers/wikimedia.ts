import type { AssetCandidate, AssetMediaType, AssetProviderId, LicensePolicy } from '../../types';
import { buildAttributionText, evaluateLicense } from '../licensing';

export interface AssetProvider {
	readonly id: AssetProviderId;
	readonly label: string;
	isAvailable(): boolean;
	search(
		query: string,
		opts: { mediaTypes: AssetMediaType[]; limit: number; policy: LicensePolicy },
	): Promise<AssetCandidate[]>;
}

const USER_AGENT = 'JollowframeVisualPipeline/1.0 (https://github.com/shivamchhapola/jollowframe)';

function stripHtml(raw: string | undefined): string {
	return String(raw || '')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&nbsp;/gi, ' ')
		.replace(/&amp;/gi, '&')
		.replace(/&quot;/gi, '"')
		.replace(/\s+/g, ' ')
		.trim();
}

export class WikimediaCommonsProvider implements AssetProvider {
	readonly id: AssetProviderId = 'wikimedia';
	readonly label = 'Wikimedia Commons';

	isAvailable(): boolean {
		return true;
	}

	async search(
		query: string,
		opts: { mediaTypes: AssetMediaType[]; limit: number; policy: LicensePolicy },
	): Promise<AssetCandidate[]> {
		const params = new URLSearchParams({
			action: 'query',
			format: 'json',
			generator: 'search',
			gsrnamespace: '6', // File namespace
			gsrsearch: `${query} filetype:bitmap`,
			gsrlimit: String(Math.min(20, Math.max(5, opts.limit))),
			prop: 'imageinfo',
			iiprop: 'url|size|mime|extmetadata',
			iiurlwidth: '1600',
			origin: '*',
		});

		const url = `https://commons.wikimedia.org/w/api.php?${params.toString()}`;
		const res = await fetch(url, {
			headers: { 'User-Agent': USER_AGENT },
			signal: AbortSignal.timeout(12_000),
		}).catch(() => null);
		if (!res || !res.ok) return [];

		const data = (await res.json().catch(() => null)) as any;
		const pages = data?.query?.pages;
		if (!pages || typeof pages !== 'object') return [];

		const results: AssetCandidate[] = [];
		for (const page of Object.values<any>(pages)) {
			const info = page?.imageinfo?.[0];
			if (!info?.url) continue;
			const mime = String(info.mime || '').toLowerCase();
			const mediaType: AssetMediaType = mime.startsWith('video/') ? 'video' : 'image';
			if (!opts.mediaTypes.includes(mediaType)) continue;
			if (!mime.startsWith('image/jpeg') && !mime.startsWith('image/png') && !mime.startsWith('image/webp') && mediaType === 'image') {
				continue;
			}

			const meta = info.extmetadata || {};
			const title = String(page.title || '').replace(/^File:/i, '').replace(/\.[^.]+$/, '');
			const creator = stripHtml(meta.Artist?.value || meta.Credit?.value) || null;
			const license = stripHtml(meta.LicenseShortName?.value || meta.License?.value) || '';
			const licenseUrl = stripHtml(meta.LicenseUrl?.value) || null;
			const description = stripHtml(meta.ImageDescription?.value) || '';
			const downloadUrl = String(info.thumburl || info.url);
			const originalUrl = String(info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title)}`);

			const licenseEvaluation = evaluateLicense(license, 'wikimedia', creator, opts.policy);

			results.push({
				id: `wikimedia:${page.pageid}`,
				provider: 'wikimedia',
				title,
				sourceWebsite: 'https://commons.wikimedia.org',
				originalUrl,
				downloadUrl,
				creator,
				license: licenseEvaluation.normalizedLicense,
				licenseUrl,
				attributionRequired: licenseEvaluation.requiresAttribution,
				attributionText: buildAttributionText(title, 'wikimedia', creator, licenseEvaluation.normalizedLicense),
				mediaType,
				width: Number(info.thumbwidth || info.width) || null,
				height: Number(info.thumbheight || info.height) || null,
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
