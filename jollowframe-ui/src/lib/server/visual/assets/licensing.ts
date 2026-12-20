import type { AssetProviderId, LicenseEvaluation, LicensePolicy } from '../types';

export const DEFAULT_LICENSE_POLICY: LicensePolicy = {
	allowNonCommercial: false,
	allowNoDerivatives: false,
	allowUnknownLicense: false,
	requireAttributionInfo: true,
};

/**
 * Deterministic licensing evaluator.
 *
 * Rules:
 * - Never treat an image being online as permission to use it.
 * - Never silently assume Internet Archive material is public domain.
 * - Reject unclear/unknown/unverified licenses unless allowUnknownLicense is true.
 */
export function evaluateLicense(
	rawLicense: string | null | undefined,
	provider: AssetProviderId,
	creator: string | null | undefined,
	policy: LicensePolicy = DEFAULT_LICENSE_POLICY,
): LicenseEvaluation {
	const raw = String(rawLicense || '').trim();
	const norm = raw.toLowerCase();

	if (!norm || norm === 'unknown' || norm === 'unspecified' || norm === 'none' || norm === 'n/a') {
		// NASA's own media library (images-api.nasa.gov) publishes U.S. government works in the
		// public domain unless third-party copyright is explicitly stated.
		if (provider === 'nasa') {
			return {
				allowed: true,
				normalizedLicense: 'NASA Public Domain (verify no third-party credit)',
				requiresAttribution: true,
				reason: 'NASA Image and Video Library media is generally U.S. public domain; credit NASA.',
			};
		}
		if (policy.allowUnknownLicense) {
			return {
				allowed: true,
				normalizedLicense: 'unknown (allowed by policy)',
				requiresAttribution: true,
				reason: `Unknown license on ${provider}, explicitly allowed by project policy.`,
			};
		}
		return {
			allowed: false,
			normalizedLicense: 'unknown',
			requiresAttribution: true,
			reason:
				provider === 'internet-archive'
					? 'Internet Archive item has no verified license metadata; never assumed public domain.'
					: `Asset from ${provider} lacks clear license metadata.`,
		};
	}

	// Explicit all-rights-reserved / copyrighted rejections
	if (
		norm.includes('all rights reserved') ||
		norm.includes('copyrighted') ||
		norm.includes('proprietary') ||
		norm.includes('fair use')
	) {
		return {
			allowed: false,
			normalizedLicense: raw,
			requiresAttribution: true,
			reason: `Restrictive or non-reusable license: "${raw}".`,
		};
	}

	// Public domain / CC0 / US Gov
	if (
		norm.includes('public domain') ||
		norm.includes('publicdomain') ||
		/\bcc0\b/.test(norm) ||
		norm.includes('zero 1.0') ||
		norm.includes('pdm') ||
		norm.includes('usgov') ||
		norm.includes('nasa') ||
		norm.includes('no known copyright')
	) {
		return {
			allowed: true,
			normalizedLicense: raw,
			requiresAttribution: norm.includes('nasa'),
			reason: 'Public domain / CC0 license verified.',
		};
	}

	// Pexels official license (when coming from official Pexels API)
	if (provider === 'pexels' && norm.includes('pexels')) {
		return {
			allowed: true,
			normalizedLicense: 'Pexels License',
			requiresAttribution: false,
			reason: 'Official Pexels API license allows free commercial use.',
		};
	}

	// Creative Commons licenses
	if (norm.includes('cc-') || norm.includes('cc ') || norm.includes('creative commons') || norm.includes('by-sa') || norm.includes('by ')) {
		const hasNc = /\bnc\b/.test(norm) || norm.includes('noncommercial') || norm.includes('non-commercial');
		const hasNd = /\bnd\b/.test(norm) || norm.includes('noderivs') || norm.includes('no-derivatives') || norm.includes('no derivatives');
		const hasBy = /\bby\b/.test(norm) || norm.includes('attribution');

		if (hasNc && !policy.allowNonCommercial) {
			return {
				allowed: false,
				normalizedLicense: raw,
				requiresAttribution: true,
				reason: `Non-commercial (NC) license "${raw}" is disallowed by project policy.`,
			};
		}
		if (hasNd && !policy.allowNoDerivatives) {
			return {
				allowed: false,
				normalizedLicense: raw,
				requiresAttribution: true,
				reason: `No-derivatives (ND) license "${raw}" is disallowed because video compositing crops/transforms media.`,
			};
		}
		if (hasBy && policy.requireAttributionInfo && !creator?.trim() && provider !== 'wikimedia') {
			return {
				allowed: false,
				normalizedLicense: raw,
				requiresAttribution: true,
				reason: `License "${raw}" requires attribution, but creator/author metadata is missing.`,
			};
		}
		return {
			allowed: true,
			normalizedLicense: raw,
			requiresAttribution: hasBy,
			reason: 'Creative Commons license permitted by policy.',
		};
	}

	if (policy.allowUnknownLicense) {
		return {
			allowed: true,
			normalizedLicense: raw,
			requiresAttribution: true,
			reason: `Unrecognized license "${raw}", explicitly allowed by project policy.`,
		};
	}

	return {
		allowed: false,
		normalizedLicense: raw,
		requiresAttribution: true,
		reason: `License "${raw}" is not in the verified allowlist.`,
	};
}

export function buildAttributionText(
	title: string,
	provider: AssetProviderId,
	creator: string | null,
	license: string,
): string {
	const parts: string[] = [];
	if (title) parts.push(`"${title}"`);
	if (creator) parts.push(`by ${creator}`);
	const providerLabel =
		provider === 'wikimedia'
			? 'Wikimedia Commons'
			: provider === 'nasa'
				? 'NASA Image and Video Library'
				: provider === 'internet-archive'
					? 'Internet Archive'
					: provider === 'openverse'
					? 'Openverse'
					: 'Pexels';
	parts.push(`via ${providerLabel}`);
	if (license) parts.push(`(${license})`);
	return parts.join(' ');
}
