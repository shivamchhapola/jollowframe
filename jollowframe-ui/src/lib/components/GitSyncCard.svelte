<script lang="ts">
	import { onMount } from 'svelte';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import CloudUpload from '@lucide/svelte/icons/cloud-upload';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Alert } from '$lib/components/ui/alert';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Spinner } from '$lib/components/ui/spinner';
	import { cn, formatBytes, formatDateTime, formatNumber } from '$lib/utils';

	interface GitStatusReport {
		isRepo: boolean;
		branch: string | null;
		remoteUrl: string | null;
		repoWebUrl: string | null;
		ahead: number;
		behind: number;
		trackedCount: number;
		trackedBytes: number;
		lastCommit: {
			hash: string;
			shortHash: string;
			subject: string;
			date: string;
		} | null;
		changes: {
			modified: number;
			added: number;
			deleted: number;
			untracked: number;
			total: number;
		};
		changedPreview: Array<{ status: string; path: string }>;
		error?: string;
	}

	let {
		onSynced = undefined
	}: {
		onSynced?: () => void;
	} = $props();

	let status = $state.raw<GitStatusReport | null>(null);
	let loading = $state(true);
	let busyAction = $state<'pull' | 'push' | 'commit_push' | null>(null);
	let commitMessage = $state('');
	let showChanges = $state(false);
	let feedback = $state<{ ok: boolean; text: string } | null>(null);

	async function loadStatus() {
		loading = true;
		try {
			const res = await fetch('/api/git/status');
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'Could not read Git status.');
			status = data;
		} catch (err) {
			feedback = {
				ok: false,
				text: err instanceof Error ? err.message : 'Could not read Git status.'
			};
		} finally {
			loading = false;
		}
	}

	async function runSync(action: 'pull' | 'push' | 'commit_push') {
		busyAction = action;
		feedback = null;
		try {
			const res = await fetch('/api/git/sync', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action,
					message: action === 'commit_push' ? commitMessage.trim() : undefined
				})
			});
			const data = await res.json();
			if (data?.status) status = data.status;
			feedback = {
				ok: Boolean(data?.ok),
				text: data?.message || data?.error || (data?.ok ? 'Synced with GitHub.' : 'Sync failed.')
			};
			if (data?.ok) {
				if (action === 'commit_push') commitMessage = '';
				showChanges = false;
				onSynced?.();
			}
		} catch (err) {
			feedback = {
				ok: false,
				text: err instanceof Error ? err.message : 'Git sync request failed.'
			};
		} finally {
			busyAction = null;
		}
	}

	onMount(() => {
		loadStatus();
	});

	let repoSlug = $derived.by(() => {
		if (!status?.repoWebUrl) return status?.remoteUrl || 'No remote';
		return status.repoWebUrl.replace(/^https:\/\/github\.com\//i, '');
	});
</script>

<Card.Root>
	<Card.Header class="flex-row flex-wrap items-start justify-between gap-4 pb-4">
		<div class="min-w-0">
			<div class="flex flex-wrap items-center gap-2">
				<Card.Title>GitHub Backup</Card.Title>
				{#if status?.branch}
					<Badge variant="outline" class="font-mono text-[11px]">
						<GitBranch aria-hidden="true" class="size-3" />
						{status.branch}
					</Badge>
				{/if}
				{#if status && status.ahead > 0}
					<Badge variant="info" class="tabular-nums">
						<ArrowUp aria-hidden="true" />
						{status.ahead} ahead
					</Badge>
				{/if}
				{#if status && status.behind > 0}
					<Badge variant="warning" class="tabular-nums">
						<ArrowDown aria-hidden="true" />
						{status.behind} behind
					</Badge>
				{/if}
				{#if status?.isRepo && status.changes.total === 0 && status.ahead === 0 && status.behind === 0}
					<Badge variant="success">Up to date</Badge>
				{/if}
			</div>
			<Card.Description class="mt-1 text-xs">
				{#if loading}
					Checking repository status…
				{:else if status?.isRepo}
					<span class="tabular-nums">
						{formatNumber(status.trackedCount)} tracked files · {formatBytes(status.trackedBytes)}
					</span>
					{#if status.repoWebUrl}
						<span class="mx-1.5 text-muted-foreground/60">·</span>
						<a
							href={status.repoWebUrl}
							target="_blank"
							rel="noreferrer"
							class="inline-flex items-center gap-1 text-primary hover:underline focus-visible:outline-none focus-visible:underline"
						>
							{repoSlug}
							<ExternalLink aria-hidden="true" class="size-3" />
						</a>
					{/if}
				{:else}
					{status?.error || 'Git repository not initialized.'}
				{/if}
			</Card.Description>
		</div>

		<div class="flex flex-wrap items-center gap-2 shrink-0">
			<Button
				variant="ghost"
				size="icon-sm"
				aria-label="Refresh Git status"
				title="Refresh Git status"
				disabled={loading || busyAction !== null}
				onclick={loadStatus}
			>
				<RefreshCw aria-hidden="true" class={cn(loading && 'animate-spin')} />
			</Button>
			{#if status?.isRepo}
				<Button
					variant="outline"
					size="sm"
					disabled={busyAction !== null}
					onclick={() => runSync('pull')}
				>
					{#if busyAction === 'pull'}
						<Spinner class="size-3.5" />
						Pulling…
					{:else}
						<ArrowDown data-icon="inline-start" aria-hidden="true" />
						Pull
					{/if}
				</Button>
				{#if status.changes.total === 0 && status.ahead > 0}
					<Button
						variant="default"
						size="sm"
						disabled={busyAction !== null}
						onclick={() => runSync('push')}
					>
						{#if busyAction === 'push'}
							<Spinner class="size-3.5" />
							Pushing…
						{:else}
							<CloudUpload data-icon="inline-start" aria-hidden="true" />
							Push ({status.ahead})
						{/if}
					</Button>
				{/if}
			{/if}
		</div>
	</Card.Header>

	<Card.Content class="flex flex-col gap-4">
		{#if loading}
			<Skeleton class="h-10 w-full" />
		{:else if status?.isRepo}
			{#if status.lastCommit}
				<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/35 px-3.5 py-2.5 text-xs">
					<div class="flex min-w-0 items-center gap-2">
						<span class="shrink-0 rounded bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-foreground">
							{status.lastCommit.shortHash}
						</span>
						<span class="truncate text-foreground">{status.lastCommit.subject}</span>
					</div>
					<span class="shrink-0 text-muted-foreground tabular-nums">
						{formatDateTime(status.lastCommit.date)}
					</span>
				</div>
			{/if}

			{#if status.changes.total > 0}
				<div class="flex flex-col gap-3 rounded-lg border border-border/80 bg-background/60 p-3.5">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<button
							type="button"
							aria-expanded={showChanges}
							onclick={() => (showChanges = !showChanges)}
							class="inline-flex items-center gap-1.5 text-xs font-medium text-foreground hover:text-primary focus-visible:outline-none focus-visible:underline"
						>
							<ChevronDown
								aria-hidden="true"
								class={cn('size-4 transition-transform duration-150', showChanges && 'rotate-180')}
							/>
							<span class="tabular-nums">
								{status.changes.total} uncommitted change{status.changes.total === 1 ? '' : 's'}
							</span>
							<span class="text-muted-foreground font-normal">
								({status.changes.modified} modified · {status.changes.untracked} new · {status.changes.deleted} deleted)
							</span>
						</button>
					</div>

					{#if showChanges}
						<ul class="flex max-h-40 flex-col gap-0.5 overflow-y-auto rounded-md border border-border/60 bg-card p-2 font-mono text-[11px]">
							{#each status.changedPreview as ch (`${ch.status}:${ch.path}`)}
								<li class="flex items-center gap-2 py-0.5">
									<span class="w-5 shrink-0 text-primary font-medium">{ch.status}</span>
									<span class="min-w-0 truncate text-muted-foreground">{ch.path}</span>
								</li>
							{/each}
							{#if status.changes.total > status.changedPreview.length}
								<li class="pt-1 text-muted-foreground">
									+{status.changes.total - status.changedPreview.length} more…
								</li>
							{/if}
						</ul>
					{/if}

					<div class="flex flex-col gap-2 sm:flex-row sm:items-center">
						<Input
							type="text"
							bind:value={commitMessage}
							placeholder="Commit message (optional, e.g. chore: update manifests)…"
							aria-label="Commit message"
							autocomplete="off"
							class="flex-1"
						/>
						<Button
							variant="default"
							size="sm"
							disabled={busyAction !== null}
							onclick={() => runSync('commit_push')}
						>
							{#if busyAction === 'commit_push'}
								<Spinner class="size-3.5" />
								Syncing…
							{:else}
								<CloudUpload data-icon="inline-start" aria-hidden="true" />
								Commit & Push
							{/if}
						</Button>
					</div>
					<p class="text-[11px] text-muted-foreground">
						Audio, video, review outputs, and auth secrets are ignored by <span class="font-mono">.gitignore</span> and blocked before committing.
					</p>
				</div>
			{/if}
		{/if}

		{#if feedback}
			<Alert variant={feedback.ok ? 'success' : 'destructive'} class="text-xs">
				{feedback.text}
			</Alert>
		{/if}
	</Card.Content>
</Card.Root>
