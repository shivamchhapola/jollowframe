<script lang="ts">
	import { onMount, onDestroy, tick } from 'svelte';
	import FolderOpen from '@lucide/svelte/icons/folder-open';
	import Play from '@lucide/svelte/icons/play';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import StopButton from '$lib/components/ui/stop-button/stop-button.svelte';
	import Zap from '@lucide/svelte/icons/zap';
	import Copy from '@lucide/svelte/icons/copy';
	import Check from '@lucide/svelte/icons/check';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Terminal from '@lucide/svelte/icons/terminal';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Settings from '@lucide/svelte/icons/settings';
	import { useStudio } from '$lib/studio.svelte';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Separator } from '$lib/components/ui/separator';
	import { Alert } from '$lib/components/ui/alert';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Spinner } from '$lib/components/ui/spinner';
	import { cn } from '$lib/utils';

	type ProcState = 'stopped' | 'starting' | 'running' | 'external' | 'error';

	interface LogEntry {
		id: number;
		ts: string;
		stream: 'stdout' | 'stderr' | 'system';
		text: string;
	}

	interface StatusResponse {
		config: {
			dir: string;
			baseUrl: string;
			port: number;
			startCommand: string;
			autoStart: boolean;
			hasApiKey: boolean;
		};
		validation: {
			valid: boolean;
			exists: boolean;
			hasPackageJson: boolean;
			hasServerWorkspace: boolean;
			hasNodeModules: boolean;
			hasEnvFile: boolean;
			detectedPort: number | null;
			error?: string;
		};
		health: {
			reachable: boolean;
			status?: number;
			latencyMs?: number;
			needsKey?: boolean;
			modelCount?: number;
			models?: string[];
			error?: string;
		};
		process: {
			state: ProcState;
			pid: number | null;
			startedAt: string | null;
			exitCode: number | null;
			lastError: string | null;
			managed: boolean;
		};
		logCount: number;
		latestLogId: number;
	}

	const DEFAULT_START_COMMAND = 'npm run dev -w server';
	const studio = useStudio();

	let status = $state.raw<StatusResponse | null>(null);
	let loading = $state(true);
	let saving = $state(false);
	let browsing = $state(false);
	let actionBusy = $state<'start' | 'stop' | 'restart' | 'test' | null>(null);
	let feedback = $state<{ ok: boolean; text: string } | null>(null);

	// Form state (single Base URL source of truth — port derived automatically)
	let formDir = $state('');
	let formBaseUrl = $state('http://127.0.0.1:3001/v1');
	let formStartCommand = $state(DEFAULT_START_COMMAND);
	let formAutoStart = $state(true);
	let formApiKey = $state('');
	let clearApiKey = $state(false);

	let detectedModels = $state<string[]>([]);
	let lastLatencyMs = $state<number | null>(null);
	let modelSearch = $state('');

	let filteredModels = $derived.by(() => {
		const search = modelSearch.toLowerCase().trim();
		if (!search) return detectedModels.slice(0, 20);
		return detectedModels.filter(m => m.toLowerCase().includes(search)).slice(0, 50);
	});

	let settingsCollapsed = $state(false);

	// Derived values for visibility logic
	let isReachable = $derived(Boolean(status?.health.reachable));
	let isManaged = $derived(Boolean(status?.process.managed));
	let isExternal = $derived(isReachable && !isManaged);
	let canStart = $derived(!isReachable && !isManaged && Boolean(status?.validation.valid));
	
	// Server is in a good state (running or external + reachable)
	let isServerGood = $derived(isReachable && (isManaged || isExternal));

	// Collapse the settings card when:
	// - We have a valid configuration (folder validated)
	// - Server is in good state (managed running OR external reachable)
	// - We have a saved API key AND no key needed (means key was accepted)
	let shouldCollapseSettings = $derived.by(() => {
		return !settingsCollapsed && 
			status?.validation?.valid && 
			isServerGood && 
			status?.config?.hasApiKey &&
			!status?.health?.needsKey;
	});

	// Toggle collapsed state
	function toggleCollapse() {
		settingsCollapsed = !settingsCollapsed;
	}

	// Auto-collapse when settings are properly configured
	// (separate from shouldCollapseSettings which includes !settingsCollapsed check)
	let shouldAutoCollapse = $derived.by(() => {
		return status?.validation?.valid && 
			isServerGood && 
			status?.config?.hasApiKey &&
			!status?.health?.needsKey;
	});

	$effect(() => {
		if (shouldAutoCollapse) {
			settingsCollapsed = true;
		}
	});

	// Logs terminal
	let logs = $state<LogEntry[]>([]);
	let lastLogId = 0;
	let autoScroll = $state(true);
	let copiedLogs = $state(false);
	let termEl: HTMLDivElement | undefined = $state();
	let pollTimer: ReturnType<typeof setInterval> | null = null;
	let statusTimer: ReturnType<typeof setInterval> | null = null;

	function syncForm(data: StatusResponse) {
		formDir = data.config.dir;
		formBaseUrl = data.config.baseUrl;
		formStartCommand = data.config.startCommand || DEFAULT_START_COMMAND;
		formAutoStart = data.config.autoStart;
	}

	function derivedPortLabel(url: string): string {
		try {
			const u = new URL(url.trim());
			if (u.port) return u.port;
			return u.protocol === 'https:' ? '443' : '80';
		} catch {
			return '—';
		}
	}

	async function loadStatus(alsoSyncForm = false) {
		try {
			const res = await fetch('/api/freellmapi/status');
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'Could not load FreeLLMAPI status.');
			status = data;
			studio.freeLlmState = data.process.state;
			if (alsoSyncForm) syncForm(data);
		} catch (err) {
			feedback = {
				ok: false,
				text: err instanceof Error ? err.message : 'Could not load status.'
			};
		} finally {
			loading = false;
		}
	}

	async function pollLogs() {
		try {
			const res = await fetch(`/api/freellmapi/logs?since=${lastLogId}`);
			if (!res.ok) return;
			const data = await res.json();
			const entries: LogEntry[] = Array.isArray(data?.entries) ? data.entries : [];
			if (entries.length > 0) {
				logs = [...logs, ...entries].slice(-500);
				lastLogId = data.latestLogId ?? lastLogId;
				if (autoScroll) {
					await tick();
					if (termEl) termEl.scrollTop = termEl.scrollHeight;
				}
			}
			if (data.state) studio.freeLlmState = data.state;
		} catch {}
	}

	async function handleBrowse() {
		browsing = true;
		feedback = null;
		try {
			const res = await fetch('/api/freellmapi/browse', { method: 'POST' });
			const data = await res.json();
			if (data?.error) {
				feedback = { ok: false, text: data.error };
				return;
			}
			if (!data.cancelled && data.path) {
				formDir = data.path;
				if (data.validation?.detectedPort) {
					formBaseUrl = `http://127.0.0.1:${data.validation.detectedPort}/v1`;
				}
				feedback = data.validation?.valid
					? {
							ok: true,
							text: `Found FreeLLMAPI in ${data.path} (detected port ${data.validation.detectedPort || 3001}). Click "Save Settings" to apply.`
						}
					: {
							ok: false,
							text: data.validation?.error || 'Selected folder does not look like a valid FreeLLMAPI repo.'
						};
			}
		} catch (err) {
			feedback = { ok: false, text: err instanceof Error ? err.message : 'Folder picker failed.' };
		} finally {
			browsing = false;
		}
	}

	async function handleSave() {
		saving = true;
		feedback = null;
		try {
			const res = await fetch('/api/freellmapi/config', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					dir: formDir.trim(),
					baseUrl: formBaseUrl.trim(),
					startCommand: formStartCommand.trim() || DEFAULT_START_COMMAND,
					autoStart: formAutoStart,
					apiKey: formApiKey.trim() || undefined,
					clearApiKey
				})
			});
			const data = await res.json();
			if (!res.ok || !data?.ok) {
				throw new Error(data?.error || 'Could not save settings.');
			}
			status = data.status;
			studio.freeLlmState = data.status.process.state;
			syncForm(data.status);
			formApiKey = '';
			clearApiKey = false;
			feedback = {
				ok: data.status.validation.valid,
				text: data.status.validation.valid
					? 'Settings saved.'
					: data.status.validation.error || 'Settings saved, but folder validation failed.'
			};
		} catch (err) {
			feedback = { ok: false, text: err instanceof Error ? err.message : 'Save failed.' };
		} finally {
			saving = false;
		}
	}

	async function handleStart() {
		actionBusy = 'start';
		feedback = null;
		try {
			const res = await fetch('/api/freellmapi/start', { method: 'POST' });
			const data = await res.json();
			if (data?.status) {
				status = data.status;
				studio.freeLlmState = data.status.process.state;
			}
			await pollLogs();
			if (!res.ok || !data?.ok) {
				feedback = { ok: false, text: data?.error || 'Could not start FreeLLMAPI.' };
			} else if (data.alreadyRunning) {
				feedback = { ok: true, text: 'FreeLLMAPI is already reachable at the configured Base URL.' };
			} else {
				feedback = { ok: true, text: 'Starting FreeLLMAPI… logs will stream below.' };
			}
		} catch (err) {
			feedback = { ok: false, text: err instanceof Error ? err.message : 'Start request failed.' };
		} finally {
			actionBusy = null;
		}
	}

	async function handleStop() {
		actionBusy = 'stop';
		feedback = null;
		try {
			const res = await fetch('/api/freellmapi/stop', { method: 'POST' });
			const data = await res.json();
			if (data?.status) {
				status = data.status;
				studio.freeLlmState = data.status.process.state;
			}
			await pollLogs();
			feedback = { ok: true, text: data?.message || 'Stopped FreeLLMAPI.' };
		} catch (err) {
			feedback = { ok: false, text: err instanceof Error ? err.message : 'Stop request failed.' };
		} finally {
			actionBusy = null;
		}
	}

	async function handleRestart() {
		actionBusy = 'restart';
		feedback = null;
		try {
			await fetch('/api/freellmapi/stop', { method: 'POST' });
			const res = await fetch('/api/freellmapi/start', { method: 'POST' });
			const data = await res.json();
			if (data?.status) {
				status = data.status;
				studio.freeLlmState = data.status.process.state;
			}
			await pollLogs();
			feedback = data?.ok
				? { ok: true, text: 'Restarting FreeLLMAPI…' }
				: { ok: false, text: data?.error || 'Restart failed.' };
		} catch (err) {
			feedback = { ok: false, text: err instanceof Error ? err.message : 'Restart failed.' };
		} finally {
			actionBusy = null;
		}
	}

	async function handleTest() {
		actionBusy = 'test';
		feedback = null;
		try {
			const res = await fetch('/api/freellmapi/test', { method: 'POST' });
			const data = await res.json();
			lastLatencyMs = data?.health?.latencyMs ?? null;
			detectedModels = Array.isArray(data?.health?.models) ? data.health.models : [];
			await loadStatus(false);
			if (data?.ok) {
				feedback = {
					ok: true,
					text: `Connected to ${data.baseUrl} (${data.health.latencyMs}ms) · ${detectedModels.length} model${detectedModels.length === 1 ? '' : 's'} available.`
				};
			} else {
				feedback = {
					ok: false,
					text: data?.health?.error || 'Could not reach FreeLLMAPI.'
				};
			}
		} catch (err) {
			feedback = { ok: false, text: err instanceof Error ? err.message : 'Connection test failed.' };
		} finally {
			actionBusy = null;
		}
	}

	async function handleClearLogs() {
		await fetch('/api/freellmapi/logs/clear', { method: 'POST' });
		logs = [];
		lastLogId = 0;
		await pollLogs();
	}

	async function copyLogs() {
		const text = logs
			.map((l) => `[${formatTime(l.ts)}] [${l.stream}] ${l.text}`)
			.join('\n');
		if (!text) return;
		try {
			await navigator.clipboard.writeText(text);
			copiedLogs = true;
			setTimeout(() => (copiedLogs = false), 1800);
		} catch {}
	}

	function formatTime(iso: string): string {
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return '';
		return d.toLocaleTimeString(undefined, { hour12: false });
	}

	let badge = $derived.by((): {
		label: string;
		variant: 'success' | 'warning' | 'destructive' | 'muted';
		dot: string;
	} => {
		const s = status?.process.state;
		const needsKey = Boolean(status?.health.needsKey);
		if (needsKey && (s === 'running' || s === 'external' || status?.health.reachable)) {
			return {
				label: s === 'external' ? 'External · Key required' : 'Running · Key required',
				variant: 'warning',
				dot: 'bg-warning'
			};
		}
		if (s === 'running') return { label: 'Running', variant: 'success', dot: 'bg-success' };
		if (s === 'external') return { label: 'Running externally', variant: 'success', dot: 'bg-success' };
		if (s === 'starting') return { label: 'Starting…', variant: 'warning', dot: 'bg-warning animate-pulse' };
		if (s === 'error') return { label: 'Error', variant: 'destructive', dot: 'bg-destructive' };
		return { label: 'Stopped', variant: 'muted', dot: 'bg-muted-foreground' };
	});

	let emptyLogMessage = $derived.by(() => {
		if (isExternal) {
			return 'FreeLLMAPI is currently running outside Jollowframe, so its output is in the terminal where you launched it.';
		}
		if (status?.process.state === 'starting' || isManaged) {
			return 'Waiting for server output…';
		}
		return 'Server is stopped. Click Start Server above to launch FreeLLMAPI and stream logs here.';
	});

	onMount(() => {
		loadStatus(true);
		pollLogs();
		pollTimer = setInterval(pollLogs, 1200);
		statusTimer = setInterval(() => {
			if (!saving && !actionBusy) loadStatus(false);
		}, 4000);
	});

	onDestroy(() => {
		if (pollTimer) clearInterval(pollTimer);
		if (statusTimer) clearInterval(statusTimer);
	});
</script>

<svelte:head>
	<title>Settings | Jollowframe</title>
</svelte:head>

<div class="mx-auto flex w-full max-w-[1360px] flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
	<!-- Page Header -->
	<div>
		<h1 class="text-2xl font-bold tracking-tight text-foreground sm:text-[28px]">Settings</h1>
		<p class="mt-1 text-sm text-muted-foreground">
			Manage studio configuration and your local FreeLLMAPI gateway.
		</p>
	</div>

	{#if feedback}
		<Alert variant={feedback.ok ? 'success' : 'destructive'}>
			{feedback.text}
		</Alert>
	{/if}

	<!-- FreeLLMAPI Gateway Card -->
	<Card.Root>
		<Card.Header class="flex-row flex-wrap items-start justify-between gap-4 pb-4">
			<div class="min-w-0 flex-1">
				<div class="flex flex-wrap items-center gap-2.5">
					<Card.Title>FreeLLMAPI Gateway</Card.Title>
					{#if status}
						<Badge variant={badge.variant}>
							<span aria-hidden="true" class={cn('size-1.5 rounded-full', badge.dot)}></span>
							{badge.label}
						</Badge>
					{/if}
				</div>
				<Card.Description class="mt-1 text-xs">
					Configures the local OpenAI-compatible AI gateway used for future idea, script, and production workflows. Saved locally in <span class="font-mono">global/auth/freellmapi-config.json</span> (gitignored).
				</Card.Description>
			</div>

			<!-- Server lifecycle & test actions -->
			{#if settingsCollapsed}
				<!-- Collapsed view: Start button + Settings icon -->
				<div class="flex items-center gap-2">
					{#if !isReachable}
						<Button
							variant="default"
							size="sm"
							onclick={handleStart}
							disabled={actionBusy !== null || loading || !canStart}
						>
							{#if actionBusy === 'start'}
								<Spinner class="size-3.5" />
								Starting…
							{:else}
								<Play data-icon="inline-start" aria-hidden="true" />
								Start Server
							{/if}
						</Button>
					{/if}
					<Button
						variant="ghost"
						size="sm"
						ontoggle={toggleCollapse}
						title="Open settings"
					>
						<Settings data-icon="inline-start" aria-hidden="true" />
					</Button>
				</div>
			{:else}
				<div class="flex flex-wrap items-center gap-2 shrink-0">
					<Button
						variant="outline"
						size="sm"
						onclick={handleTest}
						disabled={actionBusy !== null || loading}
					>
						{#if actionBusy === 'test'}
							<Spinner class="size-3.5" />
							Testing…
						{:else}
							<Zap data-icon="inline-start" aria-hidden="true" />
							Test Connection
						{/if}
					</Button>

					{#if isManaged || isExternal}
						<Button
							variant="outline"
							size="sm"
							onclick={handleRestart}
							disabled={actionBusy !== null}
						>
							{#if actionBusy === 'restart'}
								<Spinner class="size-3.5" />
								Restarting…
							{:else}
								<RotateCw data-icon="inline-start" aria-hidden="true" />
								Restart
							{/if}
						</Button>
						<StopButton
							onclick={handleStop}
							disabled={actionBusy !== null}
							actionBusy={actionBusy === 'stop'}
							description={isManaged 
								? `Are you sure you want to stop the managed FreeLLMAPI process (PID ${status?.process.pid})?` 
								: `Are you sure you want to kill the external FreeLLMAPI process running on port ${status?.config.port}?`}
						/>
					{:else if !isReachable}
						<Button
							variant="default"
							size="sm"
							onclick={handleStart}
							disabled={actionBusy !== null || loading || !canStart}
						>
							{#if actionBusy === 'start'}
								<Spinner class="size-3.5" />
								Starting…
							{:else}
								<Play data-icon="inline-start" aria-hidden="true" />
								Start Server
							{/if}
						</Button>
					{/if}
				</div>
			{/if}
		</Card.Header>

		<Card.Content class="flex flex-col gap-5">
			{#if isExternal && !settingsCollapsed}
				<Alert variant="info" class="text-xs">
					FreeLLMAPI is already listening at <span class="font-mono">{status?.config.baseUrl}</span> (started outside Jollowframe). Stop it in that terminal if you want Jollowframe to start, stop, and stream its logs here.
				</Alert>
			{/if}

			{#if status?.health.needsKey && isReachable}
				<Alert variant="warning" class="text-xs">
					The server is reachable, but it rejected the API key. Paste FreeLLMAPI's unified API key under <strong>Connection</strong> below and click <strong>Save Settings</strong>.
				</Alert>
			{/if}

			{#if !settingsCollapsed}
				{#if loading}
					<Skeleton class="h-10 w-full" />
					<Skeleton class="h-10 w-2/3" />
				{:else}
					<!-- Local Server section -->
					<div class="flex flex-col gap-4">
						<p class="text-xs font-semibold text-foreground">Local Server</p>

						<div class="flex flex-col gap-1.5">
							<Label for="llm-dir">Installation Folder</Label>
							<div class="flex flex-col gap-2 sm:flex-row sm:items-center">
								<Input
									id="llm-dir"
									bind:value={formDir}
									placeholder="E:\freellmapi"
									autocomplete="off"
									class="flex-1 font-mono text-xs"
								/>
								<Button variant="outline" size="sm" onclick={handleBrowse} disabled={browsing}>
									{#if browsing}
										<Spinner class="size-3.5" />
										Opening…
									{:else}
										<FolderOpen data-icon="inline-start" aria-hidden="true" />
										Browse…
									{/if}
								</Button>
							</div>
							{#if status?.validation}
								<p
									class={cn(
										'flex items-center gap-1.5 text-xs',
										status.validation.valid ? 'text-success' : 'text-muted-foreground'
									)}
								>
									{#if status.validation.valid}
										<CircleCheck aria-hidden="true" class="size-3.5 shrink-0" />
										<span>
											Valid FreeLLMAPI repo · Detected port {status.validation.detectedPort || 3001} · node_modules ready
										</span>
									{:else}
										<CircleAlert aria-hidden="true" class="size-3.5 shrink-0 text-warning" />
										<span>{status.validation.error}</span>
									{/if}
								</p>
							{/if}
						</div>

						<div class="flex flex-col gap-1.5">
							<div class="flex items-center justify-between">
								<Label for="llm-cmd">Startup Command</Label>
								{#if formStartCommand.trim() !== DEFAULT_START_COMMAND}
									<button
										type="button"
										onclick={() => (formStartCommand = DEFAULT_START_COMMAND)}
										class="text-xs text-primary hover:underline focus-visible:outline-none focus-visible:underline"
									>
										Reset default
									</button>
								{/if}
							</div>
							<Input
								id="llm-cmd"
								bind:value={formStartCommand}
								placeholder={DEFAULT_START_COMMAND}
								autocomplete="off"
								class="font-mono text-xs"
							/>
							<p class="text-xs text-muted-foreground">
								Runs inside the folder above. Defaults to starting only the API server so it won't collide with port 5173.
							</p>
						</div>

						<label class="flex cursor-pointer items-center gap-2.5 text-sm text-foreground">
							<Checkbox bind:checked={formAutoStart} />
							<span>Auto-start in the background after the dashboard loads</span>
						</label>
					</div>

					<Separator />

					<!-- Connection section -->
					<div class="flex flex-col gap-4">
						<p class="text-xs font-semibold text-foreground">Connection</p>

						<div class="grid grid-cols-1 gap-6 md:grid-cols-2">
							<div class="flex flex-col gap-2">
								<Label for="llm-url">Base URL (OpenAI-compatible)</Label>
								<Input
									id="llm-url"
									bind:value={formBaseUrl}
									placeholder="http://127.0.0.1:3001/v1"
									autocomplete="off"
									class="font-mono text-xs"
								/>
								<p class="text-xs text-muted-foreground tabular-nums">
									Port <span class="font-mono text-foreground">{derivedPortLabel(formBaseUrl)}</span> is derived from this URL automatically.
								</p>
							</div>

							<div class="flex flex-col gap-2">
								<div class="flex items-center justify-between">
									<Label for="llm-key">
										Unified API Key <span class="font-normal text-muted-foreground">(required for API calls)</span>
										{#if status?.config.hasApiKey && !clearApiKey}
											<span class="ml-1 font-normal text-success">· saved</span>
										{/if}
									</Label>
								</div>
								<div class="flex items-center gap-2">
									<Input
										id="llm-key"
										type="password"
										bind:value={formApiKey}
										disabled={clearApiKey}
										placeholder={status?.config.hasApiKey ? '•••••••• (enter new key to replace)' : 'Paste FreeLLMAPI unified API key…'}
										autocomplete="new-password"
										class="font-mono text-xs"
									/>
									{#if status?.config.hasApiKey}
										<Button
											variant="ghost"
											size="sm"
											onclick={() => {
												clearApiKey = !clearApiKey;
												if (clearApiKey) formApiKey = '';
											}}
										>
											{clearApiKey ? 'Keep' : 'Remove'}
										</Button>
									{/if}
								</div>
								<p class="text-xs text-muted-foreground">
									Server starts without this key, but <span class="font-mono">/v1/models</span> and generation requests require it.
								</p>
							</div>
						</div>
					</div>
				{/if}
			{/if}
		</Card.Content>

		<Card.Footer class="flex-wrap justify-between gap-3">
			<span class="text-xs text-muted-foreground tabular-nums">
				{#if status?.process.pid}
					PID {status.process.pid}
				{:else if isExternal}
					External process
				{:else}
					Not running
				{/if}
				{#if lastLatencyMs !== null}
					 · Last check {lastLatencyMs}ms
				{/if}
			</span>
			{#if settingsCollapsed}
				<Button variant="ghost" size="sm" onclick={toggleCollapse}>
					<ChevronDown data-icon="inline-start" aria-hidden="true" />
					Expand
				</Button>
			{:else}
				<Button variant="default" size="sm" onclick={handleSave} disabled={saving || loading}>
					{#if saving}
						<Spinner class="size-3.5" />
						Saving…
					{:else}
						Save Settings
					{/if}
				</Button>
			{/if}
		</Card.Footer>
	</Card.Root>

	<!-- Live Logs Terminal -->
	<Card.Root class="overflow-hidden">
		<div class="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-4 py-3">
			<div class="flex items-center gap-2">
				<Terminal aria-hidden="true" class="size-4 text-muted-foreground" />
				<span class="text-sm font-semibold text-foreground">Server Logs</span>
				<Badge variant="muted" class="tabular-nums text-[11px]">{logs.length} lines</Badge>
			</div>

			<div class="flex flex-wrap items-center gap-2">
				<label class="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
					<Checkbox bind:checked={autoScroll} />
					<span>Follow</span>
				</label>
				<Button variant="ghost" size="sm" onclick={copyLogs} disabled={logs.length === 0}>
					{#if copiedLogs}
						<Check data-icon="inline-start" aria-hidden="true" />
						Copied
					{:else}
						<Copy data-icon="inline-start" aria-hidden="true" />
						Copy
					{/if}
				</Button>
				<Button variant="ghost" size="sm" onclick={handleClearLogs} disabled={logs.length === 0}>
					<Trash2 data-icon="inline-start" aria-hidden="true" />
					Clear
				</Button>
			</div>
		</div>

		<div
			bind:this={termEl}
			role="log"
			aria-live="polite"
			aria-label="FreeLLMAPI server log output"
			class="h-[300px] w-full overflow-y-auto bg-[#0b0e14] p-4 font-mono text-xs leading-relaxed text-[#d7dce7]"
		>
			{#if logs.length === 0}
				<p class="text-[#7e879c]">{emptyLogMessage}</p>
			{:else}
				{#each logs as entry (entry.id)}
					<div class="flex items-baseline gap-2.5 whitespace-pre-wrap break-words py-[1px]">
						<span class="shrink-0 select-none text-[11px] text-[#5e677a] tabular-nums">
							{formatTime(entry.ts)}
						</span>
						<span
							class={cn(
								'w-9 shrink-0 select-none text-[10px] font-medium uppercase',
								entry.stream === 'stderr'
									? 'text-[#f07178]'
									: entry.stream === 'system'
										? 'text-[#f19b1e]'
										: 'text-[#67c29c]'
							)}
						>
							{entry.stream === 'stdout' ? 'out' : entry.stream === 'stderr' ? 'err' : 'sys'}
						</span>
						<span class={cn(entry.stream === 'stderr' && 'text-[#f4a4a8]')}>
							{entry.text}
						</span>
					</div>
				{/each}
			{/if}
		</div>
	</Card.Root>

	<!-- Detected Models Preview -->
	{#if detectedModels.length > 0}
		<Card.Root>
			<Card.Header class="pb-3">
				<div class="flex flex-col gap-2">
					<div class="flex items-center justify-between">
						<Card.Title>Available Models ({detectedModels.length})</Card.Title>
						{#if settingsCollapsed}
							<Button
								variant="ghost"
								size="sm"
								ontoggle={toggleCollapse}
								title="Open settings"
							>
								<Settings data-icon="inline-start" aria-hidden="true" />
							</Button>
						{/if}
					</div>
					<Card.Description class="text-xs">
						Live from <span class="font-mono">{status?.config.baseUrl}/models</span>.
					</Card.Description>
				</div>
			</Card.Header>
			<Card.Content>
				{#if detectedModels.length > 20}
					<div class="mb-3">
						<Input
							id="model-search"
							bind:value={modelSearch}
							placeholder="Search models..."
							class="font-mono text-xs"
						/>
					</div>
					<p class="text-xs text-muted-foreground mb-2">
						{filteredModels.length} model{filteredModels.length === 1 ? '' : 's'} shown.
						{#if modelSearch}
							Filter: "{modelSearch}"
						{/if}
					</p>
				{/if}
				<div class="flex flex-wrap gap-1.5 max-h-40 {detectedModels.length <= 20 ? '' : 'overflow-y-auto'}">
					{#each filteredModels as model (model)}
						<Badge variant="outline" class="font-mono text-[11px] font-normal">{model}</Badge>
					{/each}
				</div>
			</Card.Content>
		</Card.Root>
	{/if}
</div>
