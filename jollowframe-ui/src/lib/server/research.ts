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

export async function searchWebViaGateway(query: string, maxResults = 5): Promise<WebResearchResponse> {
	const trimmed = query.trim();
	if (!trimmed) {
		return { ok: false, query: '', results: [], error: 'Enter a search query first.' };
	}

	const config = await getActiveGatewayConfig();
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
				query: trimmed,
				max_results: Math.max(1, Math.min(8, maxResults))
			}),
			signal: controller.signal
		});

		if (!res.ok) {
			const errText = await res.text().catch(() => '');
			return {
				ok: false,
				query: trimmed,
				results: [],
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
					provider: String(r?.citation?.provider || data?.provider || 'search'),
					retrievedAt: String(r?.citation?.retrieved_at || now),
					selected: true
				};
			})
			.filter((x: FactSource | null): x is FactSource => x !== null);

		return {
			ok: true,
			provider: String(data?.provider || 'omniroute-search'),
			query: trimmed,
			results,
			responseTimeMs: Number(data?.metrics?.response_time_ms || 0)
		};
	} catch (err) {
		return {
			ok: false,
			query: trimmed,
			results: [],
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

export function formatResearchContext(sources: FactSource[]): string {
	const active = sources.filter((s) => s.selected && (s.snippet || s.title));
	if (active.length === 0) return '';
	return active
		.slice(0, 6)
		.map((s, idx) => `[${idx + 1}] ${s.title} (${s.url})\n${s.snippet || ''}`.trim())
		.join('\n\n');
}
