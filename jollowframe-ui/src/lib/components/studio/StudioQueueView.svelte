<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import Clapperboard from '@lucide/svelte/icons/clapperboard';
	import Plus from '@lucide/svelte/icons/plus';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import { useStudio } from '$lib/studio.svelte';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Breadcrumb } from '$lib/components/ui/breadcrumb';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';
	import { Select, type SelectOption } from '$lib/components/ui/select';
	import { Avatar } from '$lib/components/ui/avatar';
	import { StatusBadge } from '$lib/components/ui/status-badge';
	import { Alert } from '$lib/components/ui/alert';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Empty } from '$lib/components/ui/empty';
	import { Spinner } from '$lib/components/ui/spinner';
	import { cn } from '$lib/utils';
	import type { StudioQueueItem } from '$lib/types/production';

	let {
		lockedChannelId = ''
	}: {
		lockedChannelId?: string;
	} = $props();

	const studio = useStudio();

	let items = $state.raw<StudioQueueItem[]>([]);
	let loading = $state(true);
	let loadError = $state<string | null>(null);

	// Default to Active (in-production only); Published & Scheduled live in Videos / Channels
	let stageFilter = $state<'active' | 'concept' | 'scripted' | 'finished' | 'all'>('active');

	let showCreate = $state(false);
	let creating = $state(false);
	let createError = $state<string | null>(null);
	let newChannelId = $state('');
	let newTitle = $state('');
	let newSubject = $state('');
	let newDuration = $state('40');

	function isFinished(status: string): boolean {
		return status === 'published' || status === 'scheduled';
	}

	async function loadQueue() {
		loading = true;
		loadError = null;
		try {
			const res = await fetch('/api/studio/queue');
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'Could not load Studio queue.');
			items = Array.isArray(data?.items) ? data.items : [];
		} catch (err) {
			loadError = err instanceof Error ? err.message : 'Failed to load Studio queue.';
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		loadQueue();
	});

	$effect(() => {
		if (lockedChannelId) {
			newChannelId = lockedChannelId;
		} else if (!newChannelId && studio.channels.length > 0) {
			newChannelId = studio.channels[0].id;
		}
	});

	let activeChannel = $derived(
		lockedChannelId ? studio.channels.find((c) => c.id === lockedChannelId) || null : null
	);

	let channelFilterOptions = $derived<SelectOption[]>([
		{ value: 'all', label: 'All channels' },
		...studio.channels.map((ch) => ({ value: ch.id, label: ch.name }))
	]);

	let createChannelOptions = $derived<SelectOption[]>(
		studio.channels.map((ch) => ({ value: ch.id, label: ch.name }))
	);

	const stageTabs: Array<{ id: 'active' | 'concept' | 'scripted' | 'finished' | 'all'; label: string }> = [
		{ id: 'active', label: 'In Production' },
		{ id: 'concept', label: 'Concept' },
		{ id: 'scripted', label: 'Scripted' },
		{ id: 'finished', label: 'Scheduled / Live' },
		{ id: 'all', label: 'All' }
	];

	let scopedItems = $derived(
		lockedChannelId ? items.filter((i) => i.channelId === lockedChannelId) : items
	);

	let counts = $derived.by(() => {
		const map = { active: 0, concept: 0, scripted: 0, finished: 0, all: scopedItems.length };
		for (const item of scopedItems) {
			if (isFinished(item.status)) map.finished++;
			else map.active++;
			if (item.status === 'concept') map.concept++;
			if (item.status === 'scripted') map.scripted++;
		}
		return map;
	});

	let visibleItems = $derived(
		scopedItems.filter((i) => {
			if (stageFilter === 'all') return true;
			if (stageFilter === 'active') return !isFinished(i.status);
			if (stageFilter === 'finished') return isFinished(i.status);
			return i.status === stageFilter;
		})
	);

	async function handleCreate() {
		const targetChannel = lockedChannelId || newChannelId;
		if (!targetChannel || !newTitle.trim()) {
			createError = 'Pick a channel and enter a working title.';
			return;
		}
		creating = true;
		createError = null;
		try {
			const res = await fetch('/api/studio/queue', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					channelId: targetChannel,
					title: newTitle.trim(),
					subject: newSubject.trim(),
					targetDurationSec: Number(newDuration) || 40
				})
			});
			const data = await res.json();
			if (!res.ok || !data?.ok || !data.projectId) {
				createError = data?.error || 'Could not create project.';
				return;
			}
			await studio.load(true);
			await goto(`/studio/${encodeURIComponent(targetChannel)}/${encodeURIComponent(data.projectId)}`);
		} catch (err) {
			createError = err instanceof Error ? err.message : 'Failed to create project.';
		} finally {
			creating = false;
		}
	}
</script>

<svelte:head>
	<title>{activeChannel ? `${activeChannel.name} · Studio | Jollowframe` : 'Studio | Jollowframe'}</title>
</svelte:head>

<div class="mx-auto flex w-full max-w-[1360px] flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
	{#if lockedChannelId}
		<Breadcrumb
			items={[
				{ label: 'Studio', href: '/studio' },
				{ label: activeChannel?.name || lockedChannelId }
			]}
		/>
	{/if}

	<header class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
		<div class="min-w-0">
			<div class="flex items-center gap-3">
				{#if activeChannel}
					<Avatar
						src={activeChannel.avatarUrl}
						alt=""
						fallback={activeChannel.name}
						size="md"
					/>
				{/if}
				<div>
					<h1 class="text-2xl font-bold tracking-tight text-foreground sm:text-[28px]">
						{activeChannel ? activeChannel.name : 'Studio'}
					</h1>
					<p class="mt-0.5 text-sm text-muted-foreground">
						Active production workbench — build scripts, AV blueprints, and publish. Scheduled and live videos graduate to Videos.
					</p>
				</div>
			</div>
		</div>
		<div class="flex shrink-0 flex-wrap items-center gap-2.5">
			<div class="w-[210px]">
				<Select
					value={lockedChannelId || 'all'}
					options={channelFilterOptions}
					ariaLabel="Switch studio channel"
					onchange={(val) => {
						if (val === 'all') goto('/studio');
						else goto(`/studio/${encodeURIComponent(val)}`);
					}}
				/>
			</div>
			<Button variant="default" size="sm" onclick={() => (showCreate = !showCreate)}>
				{#if showCreate}
					<X data-icon="inline-start" aria-hidden="true" />
					Close
				{:else}
					<Plus data-icon="inline-start" aria-hidden="true" />
					New Project
				{/if}
			</Button>
		</div>
	</header>

	{#if showCreate}
		<Card.Root class="border-primary/40">
			<Card.Header class="pb-3">
				<Card.Title class="text-base">Start a Blank Project</Card.Title>
				<Card.Description class="text-xs">
					Already know the video you want to make? Skip AI brainstorming in Ideas and create a project folder straight in Studio.
				</Card.Description>
			</Card.Header>
			<Card.Content class="flex flex-col gap-4">
				{#if createError}
					<Alert variant="destructive" class="text-xs" dismissible ondismiss={() => (createError = null)}>
						{createError}
					</Alert>
				{/if}
				<div class="grid grid-cols-1 gap-4 md:grid-cols-12">
					{#if !lockedChannelId}
						<div class="md:col-span-4">
							<Label for="new-ch" class="mb-1.5 block text-xs">Channel</Label>
							<Select id="new-ch" bind:value={newChannelId} options={createChannelOptions} ariaLabel="Channel" />
						</div>
					{/if}
					<div class={lockedChannelId ? 'md:col-span-10' : 'md:col-span-6'}>
						<Label for="new-title" class="mb-1.5 block text-xs">Working Title</Label>
						<Input id="new-title" bind:value={newTitle} placeholder="e.g. Why Deep-Sea Brine Pools Have Shorelines" />
					</div>
					<div class="md:col-span-2">
						<Label for="new-dur" class="mb-1.5 block text-xs">Target (sec)</Label>
						<Input id="new-dur" type="number" min="15" max="180" bind:value={newDuration} class="font-mono tabular-nums" />
					</div>
				</div>
				<div>
					<Label for="new-sub" class="mb-1.5 block text-xs">Premise / Subject <span class="font-normal text-muted-foreground">(optional)</span></Label>
					<Textarea id="new-sub" rows={2} bind:value={newSubject} placeholder="Brief summary or angle..." />
				</div>
			</Card.Content>
			<Card.Footer class="justify-end gap-2">
				<Button variant="ghost" size="sm" onclick={() => (showCreate = false)}>Cancel</Button>
				<Button variant="default" size="sm" disabled={creating} onclick={handleCreate}>
					{#if creating}
						<Spinner class="size-3.5" />
						Creating…
					{:else}
						Create & Open
						<ArrowRight data-icon="inline-end" aria-hidden="true" />
					{/if}
				</Button>
			</Card.Footer>
		</Card.Root>
	{/if}

	<!-- Stage Filter Tabs -->
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-card p-1" role="tablist">
			{#each stageTabs as tab (tab.id)}
				<button
					type="button"
					role="tab"
					aria-selected={stageFilter === tab.id}
					onclick={() => (stageFilter = tab.id)}
					class={cn(
						'inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors',
						stageFilter === tab.id
							? 'bg-secondary text-foreground'
							: 'text-muted-foreground hover:text-foreground'
					)}
				>
					<span>{tab.label}</span>
					<span class="text-[11px] tabular-nums opacity-75">{counts[tab.id] || 0}</span>
				</button>
			{/each}
		</div>
		<p class="text-xs text-muted-foreground tabular-nums">
			{visibleItems.length} project{visibleItems.length === 1 ? '' : 's'}
		</p>
	</div>

	{#if loading}
		<div class="flex flex-col gap-3">
			{#each [1, 2, 3] as n (n)}
				<Skeleton class="h-20 w-full rounded-xl" />
			{/each}
		</div>
	{:else if loadError}
		<Alert variant="destructive">{loadError}</Alert>
	{:else if visibleItems.length === 0}
		<Empty
			title={stageFilter === 'active' ? 'Nothing actively in production' : 'No projects in this view'}
			description={stageFilter === 'active'
				? 'Promote an idea from Ideas or start a blank project to begin scripting. Shipped videos are in Videos.'
				: 'Switch tabs or create a new project above.'}
		>
			{#snippet icon()}<Clapperboard aria-hidden="true" />{/snippet}
			{#snippet action()}
				<div class="flex gap-2">
					<Button href={lockedChannelId ? `/ideas?channel=${lockedChannelId}` : '/ideas'} variant="outline" size="sm">
						Open Ideas
					</Button>
					<Button variant="default" size="sm" onclick={() => (showCreate = true)}>New Project</Button>
				</div>
			{/snippet}
		</Empty>
	{:else}
		<div class="flex flex-col gap-3">
			{#each visibleItems as item (`${item.channelId}/${item.projectId}`)}
				<a
					href="/studio/{item.channelId}/{item.projectId}"
					class="group block rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/50 hover:bg-card/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					<div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
						<div class="flex min-w-0 flex-1 items-start gap-3">
							{#if !lockedChannelId}
								<Avatar
									src={item.channelAvatarUrl}
									alt=""
									fallback={item.channelName}
									size="sm"
									class="mt-0.5 shrink-0"
								/>
							{/if}
							<div class="min-w-0 flex-1">
								<div class="flex flex-wrap items-center gap-2">
									<span class="truncate text-sm font-semibold text-foreground transition-colors group-hover:text-primary">
										{item.title}
									</span>
									<StatusBadge status={item.status} />
									{#if item.storyId}
										<Badge variant="muted" class="font-mono text-[10px]">{item.storyId}</Badge>
									{/if}
								</div>
								<div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
									{#if !lockedChannelId}
										<span>{item.channelName}</span>
									{/if}
									<span class="font-mono text-[11px]">{item.projectId}</span>
									{#if item.wordCount > 0}
										<span>{item.wordCount}w · ~{item.estimatedDurationSec}s</span>
									{/if}
								</div>
							</div>
						</div>

						<!-- Readiness Chips + Single Chevron -->
						<div class="flex items-center justify-between gap-3 lg:justify-end">
							<div class="flex flex-wrap items-center gap-1.5 text-[11px]">
								<Badge variant={item.verifiedSourceCount > 0 ? 'info' : 'muted'} class="gap-1 font-normal">
									{#if item.verifiedSourceCount > 0}<Check aria-hidden="true" class="size-3" />{/if}
									Facts {item.verifiedSourceCount > 0 ? `(${item.verifiedSourceCount})` : ''}
								</Badge>
								<Badge variant={item.scriptLocked ? 'success' : item.hasScript ? 'info' : 'muted'} class="gap-1 font-normal">
									{#if item.scriptLocked || item.hasScript}
										<Check aria-hidden="true" class="size-3" />
									{/if}
									Script
								</Badge>
								<Badge variant={item.blueprintLocked ? 'success' : item.hasAvBlueprint ? 'info' : 'muted'} class="gap-1 font-normal">
									{#if item.blueprintLocked || item.hasAvBlueprint}
										<Check aria-hidden="true" class="size-3" />
									{/if}
									AV Spec
								</Badge>
								<Badge variant={item.hasAudio ? 'success' : 'muted'} class="font-normal">
									Audio
								</Badge>
								<Badge variant={item.hasVideo ? 'success' : 'muted'} class="font-normal">
									Video
								</Badge>
							</div>
							<ChevronRight
								aria-hidden="true"
								class="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
							/>
						</div>
					</div>
				</a>
			{/each}
		</div>
	{/if}
</div>
