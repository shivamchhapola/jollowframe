import { getContext, setContext } from 'svelte';
import type { OverviewChannel } from './types';

const STUDIO_KEY = Symbol('jollowframe-studio');

export class StudioState {
	channels = $state.raw<OverviewChannel[]>([]);
	loading = $state(true);
	refreshing = $state(false);
	error = $state<string | null>(null);
	lastLoadedAt = $state<Date | null>(null);
	purgeableOlderCount = $state(0);
	freeLlmState = $state<'stopped' | 'starting' | 'running' | 'external' | 'error'>('stopped');

	private inflight: Promise<void> | null = null;
	private autoStartChecked = false;

	async load(force = false): Promise<void> {
		if (this.inflight && !force) return this.inflight;
		if (this.channels.length === 0) {
			this.loading = true;
		} else {
			this.refreshing = true;
		}
		this.error = null;

		const run = (async () => {
			try {
				const [res, storageRes] = await Promise.all([
					fetch('/api/overview'),
					fetch('/api/storage?days=30').catch(() => null)
				]);
				if (!res.ok) {
					throw new Error(`Could not load studio data (HTTP ${res.status}). Check that the UI server can read channels/ and try again.`);
				}
				const data = await res.json();
				if (Array.isArray(data)) {
					this.channels = data;
					this.lastLoadedAt = new Date();
				} else {
					throw new Error(data?.error || 'Unexpected response from /api/overview.');
				}
				if (storageRes?.ok) {
					const st = await storageRes.json().catch(() => null);
					this.purgeableOlderCount = Number(st?.summary?.purgeableOlderCount || 0);
				}
				if (!this.autoStartChecked) {
					this.autoStartChecked = true;
					this.maybeAutoStartFreeLlm();
				}
			} catch (err) {
				this.error =
					err instanceof Error
						? err.message
						: 'Could not load studio data. Refresh the page to try again.';
			} finally {
				this.loading = false;
				this.refreshing = false;
				this.inflight = null;
			}
		})();

		this.inflight = run;
		return run;
	}

	async maybeAutoStartFreeLlm(): Promise<void> {
		try {
			const res = await fetch('/api/freellmapi/status');
			if (!res.ok) return;
			const data = await res.json();
			this.freeLlmState = data?.process?.state || 'stopped';
			if (
				data?.config?.autoStart &&
				data?.validation?.valid &&
				!data?.health?.reachable &&
				data?.process?.state === 'stopped'
			) {
				this.freeLlmState = 'starting';
				const startRes = await fetch('/api/freellmapi/start', { method: 'POST' });
				const started = await startRes.json().catch(() => null);
				if (started?.status?.process?.state) {
					this.freeLlmState = started.status.process.state;
				}
			}
		} catch {
			// Silent background check — never block dashboard load
		}
	}

	get allProjects() {
		return this.channels.flatMap((c) => c.projects || []);
	}
}

export function createStudioContext(): StudioState {
	const state = new StudioState();
	setContext(STUDIO_KEY, state);
	return state;
}

export function useStudio(): StudioState {
	return getContext<StudioState>(STUDIO_KEY);
}
