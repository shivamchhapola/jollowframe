<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { useStudio } from '$lib/studio.svelte';
	import { Alert } from '$lib/components/ui/alert';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Badge } from '$lib/components/ui/badge';
	import { cn } from '$lib/utils';
	import GatewayCard from '$lib/components/settings/GatewayCard.svelte';
	import ServerLogsTerminal from '$lib/components/settings/ServerLogsTerminal.svelte';
	import ModelsPreview from '$lib/components/settings/ModelsPreview.svelte';
	import type {
		GatewayId,
		GatewaysOverview,
		GatewayStatus,
		LogEntry
	} from '$lib/components/settings/types';

	const studio = useStudio();

	let overview = $state.raw<GatewaysOverview | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let switchingActive = $state(false);
	let expanded = $state<Record<GatewayId, boolean>>({ omniroute: false, freellmapi: false });

	// Shared always-visible logs terminal
	let logGatewayId = $state<GatewayId>('omniroute');
	let logsByGateway = $state<Record<GatewayId, LogEntry[]>>({ omniroute: [], freellmapi: [] });
	let lastLogIds: Record<GatewayId, number> = { omniroute: 0, freellmapi: 0 };

	// Last detected models from clicking Test
	let testedModels = $state<string[]>([]);
	let testedBaseUrl = $state('');

	let statusTimer: ReturnType<typeof setInterval> | null = null;
	let logTimer: ReturnType<typeof setInterval> | null = null;

	function isConfigured(s: GatewayStatus): boolean {
		return Boolean(s.validation.valid && s.config.hasApiKey);
	}

	async function loadGateways(initial = false) {
		try {
			const res = await fetch('/api/gateways');
			const data: GatewaysOverview = await res.json();
			if (!res.ok) throw new Error((data as any)?.error || 'Could not load AI gateways.');
			overview = data;
			studio.activeGatewayId = data.activeGateway;
			studio.activeGatewayState = data.gateways[data.activeGateway].process.state;
			if (initial) {
				logGatewayId = data.activeGateway;
				// Configured cards always start collapsed; only expand active card if it still needs setup
				const activeStatus = data.gateways[data.activeGateway];
				expanded = {
					omniroute: data.activeGateway === 'omniroute' && !isConfigured(activeStatus),
					freellmapi: data.activeGateway === 'freellmapi' && !isConfigured(activeStatus)
				};
			}
			error = null;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to load gateways.';
		} finally {
			loading = false;
		}
	}

	async function pollLogs(id: GatewayId = logGatewayId) {
		try {
			const res = await fetch(`/api/gateways/${id}/logs?since=${lastLogIds[id]}`);
			if (!res.ok) return;
			const data = await res.json();
			const entries: LogEntry[] = Array.isArray(data?.entries) ? data.entries : [];
			if (entries.length > 0) {
				logsByGateway = {
					...logsByGateway,
					[id]: [...logsByGateway[id], ...entries].slice(-500)
				};
				lastLogIds[id] = data.latestLogId ?? lastLogIds[id];
			}
		} catch {}
	}

	async function clearActiveLogs() {
		const id = logGatewayId;
		await fetch(`/api/gateways/${id}/logs/clear`, { method: 'POST' });
		logsByGateway = { ...logsByGateway, [id]: [] };
		lastLogIds[id] = 0;
		await pollLogs(id);
	}

	function toggleExpand(id: GatewayId) {
		expanded = { ...expanded, [id]: !expanded[id] };
	}

	function handleStatusUpdate(next: GatewayStatus) {
		if (!overview) return;
		overview = {
			...overview,
			gateways: {
				...overview.gateways,
				[next.id]: next
			}
		};
		if (overview.activeGateway === next.id) {
			studio.activeGatewayState = next.process.state;
		}
	}

	async function handleSetActive(id: GatewayId) {
		if (!overview || overview.activeGateway === id) return;
		switchingActive = true;
		error = null;
		try {
			const res = await fetch('/api/gateways/active', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ activeGateway: id })
			});
			const data = await res.json();
			if (!res.ok || !data?.ok) {
				throw new Error(data?.error || 'Could not switch active gateway.');
			}
			overview = { activeGateway: data.activeGateway, gateways: data.gateways };
			studio.activeGatewayId = data.activeGateway;
			studio.activeGatewayState = data.gateways[data.activeGateway].process.state;
			logGatewayId = id;
			testedModels = [];
			testedBaseUrl = '';
			const nextActive = data.gateways[id] as GatewayStatus;
			expanded = {
				omniroute: id === 'omniroute' && !isConfigured(nextActive),
				freellmapi: id === 'freellmapi' && !isConfigured(nextActive)
			};
			pollLogs(id);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to switch gateway.';
		} finally {
			switchingActive = false;
		}
	}

	let currentLogGateway = $derived(overview?.gateways?.[logGatewayId] || null);
	let emptyLogMessage = $derived.by(() => {
		if (!currentLogGateway) return 'Loading logs…';
		const isReachable = Boolean(currentLogGateway.health.reachable);
		const isManaged = Boolean(currentLogGateway.process.managed);
		if (isReachable && !isManaged) {
			return `${currentLogGateway.label} is running outside Jollowframe, so its output appears in the terminal where you launched it.`;
		}
		if (currentLogGateway.process.state === 'starting' || isManaged) {
			return 'Waiting for server output…';
		}
		return currentLogGateway.isActive
			? `${currentLogGateway.label} is stopped. Click Start Server above to launch it and stream logs here.`
			: `${currentLogGateway.label} is stopped (inactive).`;
	});

	onMount(() => {
		loadGateways(true).then(() => pollLogs(logGatewayId));
		statusTimer = setInterval(() => loadGateways(false), 5000);
		logTimer = setInterval(() => pollLogs(logGatewayId), 1500);
	});

	onDestroy(() => {
		if (statusTimer) clearInterval(statusTimer);
		if (logTimer) clearInterval(logTimer);
	});
</script>

<svelte:head>
	<title>Settings | Jollowframe</title>
</svelte:head>

<div class="mx-auto flex w-full max-w-[1360px] flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
	<header class="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
		<div>
			<h1 class="text-2xl font-bold tracking-tight text-foreground sm:text-[28px]">Settings</h1>
			<p class="mt-1 text-sm text-muted-foreground">
				Manage and switch between local OpenAI-compatible AI gateways.
			</p>
		</div>
		{#if overview}
			<Badge variant="outline" class="w-fit text-xs">
				Active gateway: <strong class="ml-1 font-semibold text-foreground">{overview.gateways[overview.activeGateway].label}</strong>
			</Badge>
		{/if}
	</header>

	{#if error}
		<Alert variant="destructive">{error}</Alert>
	{/if}

	{#if loading}
		<div class="flex flex-col gap-4">
			<Skeleton class="h-20 w-full rounded-xl" />
			<Skeleton class="h-20 w-full rounded-xl" />
			<Skeleton class="h-64 w-full rounded-xl" />
		</div>
	{:else if overview}
		<div class="flex flex-col gap-4">
			<GatewayCard
				status={overview.gateways.omniroute}
				isActive={overview.activeGateway === 'omniroute'}
				expanded={expanded.omniroute}
				{switchingActive}
				onToggleExpand={() => toggleExpand('omniroute')}
				onStatusUpdate={handleStatusUpdate}
				onSetActive={() => handleSetActive('omniroute')}
				onModelsDetected={(models, url) => {
					testedModels = models;
					testedBaseUrl = url;
				}}
				onActionLogHint={() => {
					logGatewayId = 'omniroute';
					pollLogs('omniroute');
				}}
			/>

			<GatewayCard
				status={overview.gateways.freellmapi}
				isActive={overview.activeGateway === 'freellmapi'}
				expanded={expanded.freellmapi}
				{switchingActive}
				onToggleExpand={() => toggleExpand('freellmapi')}
				onStatusUpdate={handleStatusUpdate}
				onSetActive={() => handleSetActive('freellmapi')}
				onModelsDetected={(models, url) => {
					testedModels = models;
					testedBaseUrl = url;
				}}
				onActionLogHint={() => {
					logGatewayId = 'freellmapi';
					pollLogs('freellmapi');
				}}
			/>
		</div>

		<!-- Shared always-visible terminal -->
		<ServerLogsTerminal
			label={currentLogGateway?.label || 'Gateway'}
			logs={logsByGateway[logGatewayId]}
			emptyMessage={emptyLogMessage}
			onClear={clearActiveLogs}
		>
			{#snippet switcher()}
				<div class="inline-flex items-center gap-0.5 rounded-md border border-border bg-background p-0.5" role="tablist" aria-label="Select gateway logs">
					{#each (['omniroute', 'freellmapi'] as GatewayId[]) as id (id)}
						<button
							type="button"
							role="tab"
							aria-selected={logGatewayId === id}
							onclick={() => {
								logGatewayId = id;
								pollLogs(id);
							}}
							class={cn(
								'rounded px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
								logGatewayId === id
									? 'bg-secondary text-foreground'
									: 'text-muted-foreground hover:text-foreground'
							)}
						>
							{overview?.gateways[id].label}
						</button>
					{/each}
				</div>
			{/snippet}
		</ServerLogsTerminal>

		<ModelsPreview models={testedModels} baseUrl={testedBaseUrl} />
	{/if}
</div>
