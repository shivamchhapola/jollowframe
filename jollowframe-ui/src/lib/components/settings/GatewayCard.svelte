<script lang="ts">
	import { onDestroy } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import FolderOpen from '@lucide/svelte/icons/folder-open';
	import Play from '@lucide/svelte/icons/play';
	import Square from '@lucide/svelte/icons/square';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import Zap from '@lucide/svelte/icons/zap';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Separator } from '$lib/components/ui/separator';
	import { Alert } from '$lib/components/ui/alert';
	import { Spinner } from '$lib/components/ui/spinner';
	import { cn } from '$lib/utils';
	import type { GatewayStatus } from './types';

	let {
		status,
		isActive = false,
		expanded = false,
		switchingActive = false,
		onToggleExpand,
		onStatusUpdate,
		onSetActive,
		onModelsDetected,
		onActionLogHint
	}: {
		status: GatewayStatus;
		isActive?: boolean;
		expanded?: boolean;
		switchingActive?: boolean;
		onToggleExpand: () => void;
		onStatusUpdate: (next: GatewayStatus) => void;
		onSetActive: () => void | Promise<void>;
		onModelsDetected?: (models: string[], baseUrl: string) => void;
		onActionLogHint?: () => void;
	} = $props();

	let saving = $state(false);
	let browsing = $state(false);
	let actionBusy = $state<'start' | 'stop' | 'restart' | 'test' | null>(null);
	let feedback = $state<{ ok: boolean; text: string } | null>(null);
	let feedbackTimer: ReturnType<typeof setTimeout> | null = null;
	let dirty = $state(false);

	// Local form state — synced once on mount and after save, never clobbered by background polling
	let formDir = $state('');
	let formBaseUrl = $state('');
	let formStartCommand = $state('');
	let formAutoStart = $state(false);
	let formApiKey = $state('');
	let clearApiKey = $state(false);
	let initialized = false;
	let lastLatencyMs = $state<number | null>(null);

	function showFeedback(ok: boolean, text: string) {
		if (feedbackTimer) {
			clearTimeout(feedbackTimer);
			feedbackTimer = null;
		}
		feedback = { ok, text };
		if (ok) {
			feedbackTimer = setTimeout(() => {
				feedback = null;
				feedbackTimer = null;
			}, 4000);
		}
	}

	function dismissFeedback() {
		if (feedbackTimer) {
			clearTimeout(feedbackTimer);
			feedbackTimer = null;
		}
		feedback = null;
	}

	function syncFormFromStatus(s: GatewayStatus) {
		formDir = s.config.dir;
		formBaseUrl = s.config.baseUrl;
		formStartCommand = s.config.startCommand || s.defaultStartCommand;
		formAutoStart = s.config.autoStart;
		dirty = false;
	}

	$effect(() => {
		if (!initialized && status) {
			syncFormFromStatus(status);
			initialized = true;
		}
	});

	function markDirty() {
		dirty = true;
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

	let keysPageUrl = $derived.by(() => {
		try {
			const origin = new URL(formBaseUrl.trim() || status.config.baseUrl).origin;
			return `${origin}${status.keysPath}`;
		} catch {
			return `http://127.0.0.1:${status.config.port}${status.keysPath}`;
		}
	});

	let badge = $derived.by((): {
		label: string;
		variant: 'success' | 'warning' | 'destructive' | 'muted';
		dot: string;
	} => {
		const s = status.process.state;
		const needsKey = Boolean(status.health.needsKey);
		if (needsKey && (s === 'running' || s === 'external' || status.health.reachable)) {
			return {
				label: s === 'external' ? 'External · Key required' : 'Running · Key required',
				variant: 'warning',
				dot: 'bg-warning'
			};
		}
		if (s === 'running') return { label: 'Running', variant: 'success', dot: 'bg-success' };
		if (s === 'external') return { label: 'External', variant: 'success', dot: 'bg-success' };
		if (s === 'starting') return { label: 'Starting…', variant: 'warning', dot: 'bg-warning animate-pulse' };
		if (s === 'error') return { label: 'Error', variant: 'destructive', dot: 'bg-destructive' };
		return { label: 'Stopped', variant: 'muted', dot: 'bg-muted-foreground' };
	});

	let isReachable = $derived(Boolean(status.health.reachable));
	let isManaged = $derived(Boolean(status.process.managed));
	let isExternal = $derived(isReachable && !isManaged);
	let canStart = $derived(!isReachable && !isManaged && Boolean(status.validation.valid));

	async function handleBrowse() {
		browsing = true;
		dismissFeedback();
		try {
			const res = await fetch(`/api/gateways/${status.id}/browse`, { method: 'POST' });
			const data = await res.json();
			if (data?.error) {
				showFeedback(false, data.error);
				return;
			}
			if (!data.cancelled && data.path) {
				formDir = data.path;
				dirty = true;
				if (data.validation?.detectedPort && status.id === 'freellmapi') {
					formBaseUrl = `http://127.0.0.1:${data.validation.detectedPort}/v1`;
				}
				if (data.validation?.valid) {
					showFeedback(true, `Selected ${data.path}. Click Save Settings to apply.`);
				} else {
					showFeedback(false, data.validation?.error || 'Selected folder failed validation.');
				}
			}
		} catch (err) {
			showFeedback(false, err instanceof Error ? err.message : 'Folder picker failed.');
		} finally {
			browsing = false;
		}
	}

	async function handleSave() {
		saving = true;
		dismissFeedback();
		try {
			const res = await fetch(`/api/gateways/${status.id}/config`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					dir: formDir.trim(),
					baseUrl: formBaseUrl.trim(),
					startCommand: formStartCommand.trim() || status.defaultStartCommand,
					autoStart: formAutoStart,
					apiKey: formApiKey.trim() || undefined,
					clearApiKey
				})
			});
			const data = await res.json();
			if (!res.ok || !data?.ok) {
				throw new Error(data?.error || 'Could not save settings.');
			}
			onStatusUpdate(data.status);
			syncFormFromStatus(data.status);
			formApiKey = '';
			clearApiKey = false;
			if (data.status.validation.valid) {
				showFeedback(true, `${status.label} settings saved.`);
			} else {
				showFeedback(false, data.status.validation.error || 'Settings saved, but folder validation failed.');
			}
		} catch (err) {
			showFeedback(false, err instanceof Error ? err.message : 'Save failed.');
		} finally {
			saving = false;
		}
	}

	async function handleStart(e: MouseEvent) {
		e.stopPropagation();
		actionBusy = 'start';
		dismissFeedback();
		try {
			const res = await fetch(`/api/gateways/${status.id}/start`, { method: 'POST' });
			const data = await res.json();
			if (data?.status) onStatusUpdate(data.status);
			onActionLogHint?.();
			if (!res.ok || !data?.ok) {
				showFeedback(false, data?.error || `Could not start ${status.label}.`);
			} else if (data.alreadyRunning) {
				showFeedback(true, `${status.label} is already reachable.`);
			} else {
				showFeedback(true, `Starting ${status.label}…`);
			}
		} catch (err) {
			showFeedback(false, err instanceof Error ? err.message : 'Start request failed.');
		} finally {
			actionBusy = null;
		}
	}

	async function handleStop(e: MouseEvent) {
		e.stopPropagation();
		actionBusy = 'stop';
		dismissFeedback();
		try {
			const res = await fetch(`/api/gateways/${status.id}/stop`, { method: 'POST' });
			const data = await res.json();
			if (data?.status) onStatusUpdate(data.status);
			onActionLogHint?.();
			showFeedback(Boolean(data?.ok), data?.message || `Stopped ${status.label}.`);
		} catch (err) {
			showFeedback(false, err instanceof Error ? err.message : 'Stop request failed.');
		} finally {
			actionBusy = null;
		}
	}

	async function handleRestart(e: MouseEvent) {
		e.stopPropagation();
		actionBusy = 'restart';
		dismissFeedback();
		try {
			await fetch(`/api/gateways/${status.id}/stop`, { method: 'POST' });
			const res = await fetch(`/api/gateways/${status.id}/start`, { method: 'POST' });
			const data = await res.json();
			if (data?.status) onStatusUpdate(data.status);
			onActionLogHint?.();
			if (data?.ok) {
				showFeedback(true, `Restarting ${status.label}…`);
			} else {
				showFeedback(false, data?.error || 'Restart failed.');
			}
		} catch (err) {
			showFeedback(false, err instanceof Error ? err.message : 'Restart failed.');
		} finally {
			actionBusy = null;
		}
	}

	async function handleTest(e: MouseEvent) {
		e.stopPropagation();
		actionBusy = 'test';
		dismissFeedback();
		try {
			const res = await fetch(`/api/gateways/${status.id}/test`, { method: 'POST' });
			const data = await res.json();
			lastLatencyMs = data?.health?.latencyMs ?? null;
			const models = Array.isArray(data?.health?.models) ? data.health.models : [];
			onModelsDetected?.(models, data?.baseUrl || status.config.baseUrl);
			const refreshed = await fetch('/api/gateways').then((r) => r.json()).catch(() => null);
			if (refreshed?.gateways?.[status.id]) onStatusUpdate(refreshed.gateways[status.id]);
			if (data?.ok) {
				showFeedback(
					true,
					`Connected (${data.health.latencyMs}ms) · ${models.length} model${models.length === 1 ? '' : 's'} available.`
				);
			} else {
				showFeedback(false, data?.health?.error || `Could not reach ${status.label}.`);
			}
		} catch (err) {
			showFeedback(false, err instanceof Error ? err.message : 'Connection test failed.');
		} finally {
			actionBusy = null;
		}
	}

	onDestroy(() => {
		if (feedbackTimer) clearTimeout(feedbackTimer);
	});
</script>

<Card.Root class={cn(isActive && 'border-primary/45')}>
	<!-- Collapsible header — server actions only shown on active gateway -->
	<div class="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
		<button
			type="button"
			onclick={onToggleExpand}
			aria-expanded={expanded}
			class="flex min-w-0 flex-1 items-center gap-2.5 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
		>
			<ChevronDown
				aria-hidden="true"
				class={cn(
					'size-4 shrink-0 text-muted-foreground transition-transform duration-150',
					!expanded && '-rotate-90'
				)}
			/>
			<div class="min-w-0 flex-1">
				<div class="flex flex-wrap items-center gap-2">
					<span class="text-base font-semibold tracking-tight text-foreground">{status.label}</span>
					{#if isActive}
						<Badge variant="default" class="text-[11px]">
							<Check aria-hidden="true" class="size-3" />
							Active
						</Badge>
					{/if}
					<Badge variant={badge.variant}>
						<span aria-hidden="true" class={cn('size-1.5 rounded-full', badge.dot)}></span>
						{badge.label}
					</Badge>
					{#if status.config.autoStart && isActive}
						<Badge variant="muted" class="text-[11px] font-normal">Auto-start</Badge>
					{/if}
				</div>
				<p class="mt-0.5 truncate text-xs text-muted-foreground">
					{status.config.baseUrl}
					{#if lastLatencyMs !== null}
						 · <span class="tabular-nums">{lastLatencyMs}ms</span>
					{/if}
					{#if status.process.pid}
						 · <span class="tabular-nums">PID {status.process.pid}</span>
					{/if}
				</p>
			</div>
		</button>

		<div class="flex shrink-0 flex-wrap items-center gap-2">
			{#if isActive}
				<Button
					variant="outline"
					size="sm"
					onclick={handleTest}
					disabled={actionBusy !== null}
				>
					{#if actionBusy === 'test'}
						<Spinner class="size-3.5" />
						Testing…
					{:else}
						<Zap data-icon="inline-start" aria-hidden="true" />
						Test
					{/if}
				</Button>

				{#if isManaged || isExternal}
					<Button
						variant="outline"
						size="sm"
						onclick={handleRestart}
						disabled={actionBusy !== null}
						title="Restart {status.label}"
					>
						{#if actionBusy === 'restart'}
							<Spinner class="size-3.5" />
						{:else}
							<RotateCw data-icon="inline-start" aria-hidden="true" />
						{/if}
						Restart
					</Button>
					<Button
						variant="destructive"
						size="sm"
						onclick={handleStop}
						disabled={actionBusy !== null}
					>
						{#if actionBusy === 'stop'}
							<Spinner class="size-3.5" />
						{:else}
							<Square data-icon="inline-start" aria-hidden="true" />
						{/if}
						Stop
					</Button>
				{:else}
					<Button
						variant="default"
						size="sm"
						onclick={handleStart}
						disabled={actionBusy !== null || !canStart}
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
			{:else}
				<Button
					variant="outline"
					size="sm"
					disabled={switchingActive}
					onclick={(e: MouseEvent) => {
						e.stopPropagation();
						onSetActive();
					}}
				>
					Use as active
				</Button>
			{/if}
		</div>
	</div>

	{#if feedback}
		<div class="px-5 pb-4">
			<Alert variant={feedback.ok ? 'success' : 'destructive'} class="text-xs">
				<div class="flex items-center justify-between gap-2">
					<span class="min-w-0 flex-1">{feedback.text}</span>
					<button
						type="button"
						onclick={dismissFeedback}
						aria-label="Dismiss message"
						class="inline-flex size-5 shrink-0 items-center justify-center rounded opacity-75 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					>
						<X aria-hidden="true" class="size-3.5" />
					</button>
				</div>
			</Alert>
		</div>
	{/if}

	{#if expanded}
		<Separator />
		<Card.Content class="flex flex-col gap-5 pt-5">
			<p class="text-xs text-muted-foreground">{status.description}</p>

			{#if status.health.needsKey && isReachable}
				<Alert variant="warning" class="text-xs">
					{status.label} is reachable, but rejected the API key. Paste a valid key below and click <strong>Save Settings</strong>.
				</Alert>
			{/if}

			<div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
				<div class="flex flex-col gap-1.5">
					<Label for="{status.id}-dir">
						Installation Folder
						{#if status.id === 'omniroute'}
							<span class="font-normal text-muted-foreground">(optional — global CLI detected)</span>
						{/if}
					</Label>
					<div class="flex items-center gap-2">
						<Input
							id="{status.id}-dir"
							bind:value={formDir}
							oninput={markDirty}
							placeholder={status.id === 'omniroute' ? 'Leave blank to use global omniroute CLI' : 'E:\\freellmapi'}
							autocomplete="off"
							class="flex-1 font-mono text-xs"
						/>
						<Button variant="outline" size="sm" onclick={handleBrowse} disabled={browsing}>
							{#if browsing}
								<Spinner class="size-3.5" />
							{:else}
								<FolderOpen data-icon="inline-start" aria-hidden="true" />
							{/if}
							Browse
						</Button>
					</div>
					<p class={cn('flex items-center gap-1.5 text-xs', status.validation.valid ? 'text-success' : 'text-muted-foreground')}>
						{#if status.validation.valid}
							<CircleCheck aria-hidden="true" class="size-3.5 shrink-0" />
							<span>
								{status.validation.mode === 'cli'
									? 'Global CLI ready on PATH'
									: `Valid folder · Port ${status.validation.detectedPort || status.config.port}`}
							</span>
						{:else}
							<CircleAlert aria-hidden="true" class="size-3.5 shrink-0 text-warning" />
							<span>{status.validation.error}</span>
						{/if}
					</p>
				</div>

				<div class="flex flex-col gap-1.5">
					<div class="flex items-center justify-between">
						<Label for="{status.id}-cmd">Startup Command</Label>
						{#if formStartCommand.trim() !== status.defaultStartCommand}
							<button
								type="button"
								onclick={() => {
									formStartCommand = status.defaultStartCommand;
									markDirty();
								}}
								class="text-xs text-primary hover:underline focus-visible:outline-none focus-visible:underline"
							>
								Reset default
							</button>
						{/if}
					</div>
					<Input
						id="{status.id}-cmd"
						bind:value={formStartCommand}
						oninput={markDirty}
						placeholder={status.defaultStartCommand}
						autocomplete="off"
						class="font-mono text-xs"
					/>
					<label class="mt-0.5 flex cursor-pointer items-center gap-2 text-xs text-foreground">
						<Checkbox bind:checked={formAutoStart} onchange={markDirty} />
						<span>Auto-start when active after dashboard loads</span>
					</label>
				</div>
			</div>

			<Separator />

			<div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
				<div class="flex flex-col gap-1.5">
					<div class="flex min-h-[24px] items-center">
						<Label for="{status.id}-url">Base URL (OpenAI-compatible)</Label>
					</div>
					<Input
						id="{status.id}-url"
						bind:value={formBaseUrl}
						oninput={markDirty}
						placeholder="http://127.0.0.1:{status.config.port}/v1"
						autocomplete="off"
						class="font-mono text-xs"
					/>
					<p class="text-xs text-muted-foreground tabular-nums">
						Port <span class="font-mono text-foreground">{derivedPortLabel(formBaseUrl)}</span> is derived automatically.
					</p>
				</div>

				<div class="flex flex-col gap-1.5">
					<div class="flex min-h-[24px] flex-wrap items-center gap-2">
						<Label for="{status.id}-key">
							API Key
							{#if status.config.hasApiKey && !clearApiKey}
								<span class="ml-1 font-normal text-success">· saved</span>
							{/if}
						</Label>
						<a
							href={keysPageUrl}
							target="_blank"
							rel="noreferrer"
							class="inline-flex h-[20px] shrink-0 items-center gap-1 rounded border border-border bg-secondary/60 px-1.5 text-[11px] font-medium leading-none text-primary transition-colors hover:bg-primary/10 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							Get key
							<ExternalLink aria-hidden="true" class="size-3" />
						</a>
					</div>
					<div class="flex items-center gap-2">
						<Input
							id="{status.id}-key"
							type="password"
							bind:value={formApiKey}
							oninput={markDirty}
							disabled={clearApiKey}
							placeholder={status.config.hasApiKey ? '•••••••• (enter new key to replace)' : `Paste ${status.label} API key…`}
							autocomplete="new-password"
							class="font-mono text-xs"
						/>
						{#if status.config.hasApiKey}
							<Button
								variant="ghost"
								size="sm"
								onclick={() => {
									clearApiKey = !clearApiKey;
									if (clearApiKey) formApiKey = '';
									markDirty();
								}}
							>
								{clearApiKey ? 'Keep' : 'Remove'}
							</Button>
						{/if}
					</div>
				</div>
			</div>
		</Card.Content>

		<Card.Footer class="flex-wrap justify-between gap-3">
			<span class="text-xs text-muted-foreground">
				{#if dirty}
					Unsaved changes
				{:else}
					Saved in <span class="font-mono">global/auth/llm-gateways.json</span>
				{/if}
			</span>
			<Button variant="default" size="sm" onclick={handleSave} disabled={saving}>
				{#if saving}
					<Spinner class="size-3.5" />
					Saving…
				{:else}
					Save Settings
				{/if}
			</Button>
		</Card.Footer>
	{/if}
</Card.Root>
