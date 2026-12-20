import { getActiveGatewayConfig } from './gateways';
import type { FactSource } from '$lib/types/production';

export interface WebResearchResponse {
	ok: boolean;
	provider?: string;
	query: string;
	results: FactSource[];
	responseTimeMs?: number;
	error?: string;
}

/**
 * Search "combo": ordered fallback chain for OmniRoute's `/v1/search`,
 * mirroring the model routing combos used by the other studio stages.
 *
 * OmniRoute has no native search-combo primitive, and its `auto` mode picks
 * the cheapest configured provider (which can be a stale connection returning
 * 401). So the studio walks this explicit chain instead:
 *   1. `tavily-search`   — configured keyed provider, best quality when healthy
 *   2. `auto`            — let OmniRoute choose any other configured provider
 *   3. `duckduckgo-free` — keyless last resort so research still works
 *
 * Override with `JOLLOWFRAME_SEARCH_PROVIDERS="provider1,provider2"` for a
 * custom combo, or pin a single provider with `JOLLOWFRAME_SEARCH_PROVIDER`.
 */
const DEFAULT_SEARCH_PROVIDER_COMBO = ['tavily-search', 'auto', 'duckduckgo-free'];

/** Remember a provider failure briefly so we don't pay for a doomed call every search. */
const PROVIDER_FAILURE_COOLDOWN_MS = 5 * 60 * 1000;
const providerFailedUntil = new Map<string, number>();

function resolveSearchProviderCombo(): string[] {
	const comboEnv = process.env.JOLLOWFRAME_SEARCH_PROVIDERS?.trim();
	if (comboEnv) {
		const chain = comboEnv
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);
		if (chain.length > 0) return chain;
	}
	const single = process.env.JOLLOWFRAME_SEARCH_PROVIDER?.trim();
	if (single) return [single];
	return DEFAULT_SEARCH_PROVIDER_COMBO;
}

interface GatewaySearchAttempt {
	ok: boolean;
	status?: number;
	provider?: string;
	results?: FactSource[];
	responseTimeMs?: number;
	error?: string;
}

async function requestGatewaySearch(
	config: { baseUrl: string; apiKey?: string; label: string },
	query: string,
	maxResults: number,
	provider?: string
): Promise<GatewaySearchAttempt> {
	const endpoint = `${config.baseUrl.replace(/\/+$/, '')}/search`;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 15000);

	try {
		const res = await fetch(endpoint, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {})
			},
			body: JSON.stringify({
				query,
				max_results: Math.max(1, Math.min(8, maxResults)),
				...(provider ? { provider } : {})
			}),
			signal: controller.signal
		});

		if (!res.ok) {
			const errText = await res.text().catch(() => '');
			return {
				ok: false,
				status: res.status,
				error: `${config.label} search returned HTTP ${res.status}: ${errText.slice(0, 180) || res.statusText}`
			};
		}

		const data = await res.json();
		const rawResults = Array.isArray(data?.results) ? data.results : [];
		const now = new Date().toISOString();
		const results: FactSource[] = rawResults
			.map((r: any): FactSource | null => {
				const url = String(r?.url || '').trim();
				const title = String(r?.title || r?.display_url || url).trim();
				if (!url) return null;
				const snippet = String(r?.snippet || r?.content || '')
					.replace(/\s+/g, ' ')
					.trim()
					.slice(0, 420);
				return {
					title,
					url,
					snippet,
					provider: String(r?.citation?.provider || data?.provider || provider || 'search'),
					retrievedAt: String(r?.citation?.retrieved_at || now),
					selected: true
				};
			})
			.filter((x: FactSource | null): x is FactSource => x !== null);

		return {
			ok: true,
			provider: String(data?.provider || provider || 'omniroute-search'),
			results,
			responseTimeMs: Number(data?.metrics?.response_time_ms || 0)
		};
	} catch (err) {
		return {
			ok: false,
			error:
				err instanceof Error && err.name === 'AbortError'
					? 'Web search timed out after 15 seconds.'
					: err instanceof Error
						? err.message
						: 'Web search failed.'
		};
	} finally {
		clearTimeout(timer);
	}
}

export async function searchWebViaGateway(
	query: string,
	maxResults = 5,
	options: { provider?: string } = {}
): Promise<WebResearchResponse> {
	const trimmed = query.trim();
	if (!trimmed) {
		return { ok: false, query: '', results: [], error: 'Enter a search query first.' };
	}

	const config = await getActiveGatewayConfig();
	const explicitProvider = options.provider?.trim() || '';

	// 1. Caller-selected provider wins outright (no fallback chain).
	if (explicitProvider) {
		const attempt = await requestGatewaySearch(config, trimmed, maxResults, explicitProvider);
		if (attempt.ok) {
			return {
				ok: true,
				provider: attempt.provider,
				query: trimmed,
				results: attempt.results || [],
				responseTimeMs: attempt.responseTimeMs
			};
		}
		return {
			ok: false,
			query: trimmed,
			results: [],
			error: attempt.error || 'Web search failed.'
		};
	}

	// 2. Walk the search combo chain, skipping providers that recently failed upstream.
	const combo = resolveSearchProviderCombo();
	const now = Date.now();
	let candidates = combo.filter((entry) => now >= (providerFailedUntil.get(entry) ?? 0));
	if (candidates.length === 0) {
		// Everything is cooling down: retry the last provider as a last resort.
		candidates = [combo[combo.length - 1]];
	}

	let lastError = '';
	for (const entry of candidates) {
		const providerArg = entry === 'auto' ? undefined : entry;
		const attempt = await requestGatewaySearch(config, trimmed, maxResults, providerArg);
		if (attempt.ok) {
			providerFailedUntil.delete(entry);
			return {
				ok: true,
				provider: attempt.provider || entry,
				query: trimmed,
				results: attempt.results || [],
				responseTimeMs: attempt.responseTimeMs
			};
		}
		lastError = attempt.error || `Search provider ${entry} failed.`;
		// Auth/upstream failures are provider-level, not query-level: cool down and try the next combo entry.
		if (
			!attempt.status ||
			attempt.status === 400 ||
			attempt.status === 401 ||
			attempt.status === 403 ||
			attempt.status === 404 ||
			attempt.status === 429 ||
			attempt.status >= 500
		) {
			providerFailedUntil.set(entry, Date.now() + PROVIDER_FAILURE_COOLDOWN_MS);
		}
	}

	// 3. Surface the last error from the combo (more actionable than an earlier stale provider).
	return {
		ok: false,
		query: trimmed,
		results: [],
		error: lastError || 'Web search failed.'
	};
}

export function formatResearchContext(sources: FactSource[]): string {
	const active = sources.filter((s) => s.selected && (s.snippet || s.title));
	if (active.length === 0) return '';
	return active
		.slice(0, 6)
		.map((s, idx) => `[${idx + 1}] ${s.title} (${s.url})\n${s.snippet || ''}`.trim())
		.join('\n\n');
}
