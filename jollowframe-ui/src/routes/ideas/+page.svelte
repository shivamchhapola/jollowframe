<script lang="ts">
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import Lightbulb from '@lucide/svelte/icons/lightbulb';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import Settings from '@lucide/svelte/icons/settings';
	import { useStudio } from '$lib/studio.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Select, type SelectOption } from '$lib/components/ui/select';
	import { Avatar } from '$lib/components/ui/avatar';
	import { Alert } from '$lib/components/ui/alert';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Empty } from '$lib/components/ui/empty';
	import { cn } from '$lib/utils';
	import IdeaGeneratorCard from '$lib/components/ideas/IdeaGeneratorCard.svelte';
	import IdeaCard from '$lib/components/ideas/IdeaCard.svelte';
	import type {
		IdeaItem,
		IdeasResponse,
		IdeaStatus,
		StorySummary
	} from '$lib/components/ideas/types';

	const studio = useStudio();

	let requestedChannel = $derived($page.url.searchParams.get('channel') || '');
	let activeChannelId = $derived(requestedChannel || studio.channels[0]?.id || '');

	let data = $state.raw<IdeasResponse | null>(null);
	let loading = $state(true);
	let loadError = $state<string | null>(null);
	let generating = $state(false);
	let busyIdeaId = $state<string | null>(null);
	let confirmDeleteId = $state<string | null>(null);
	let feedback = $state<{ ok: boolean; text: string; linkHref?: string; linkLabel?: string } | null>(
		null
	);

	// Generator controls
	let selectedModel = $state('auto');
	let countValue = $state('5');
	let focusTopic = $state('');
	let serializedMode = $state<'new_story' | 'next_episode'>('new_story');
	let selectedStoryId = $state('');
	let winningVote = $state('');
	let useWebResearch = $state(false);

	// Board filter
	let statusTab = $state<'all' | IdeaStatus>('all');

	const statusTabs: Array<{ id: 'all' | IdeaStatus; label: string }> = [
		{ id: 'all', label: 'All' },
		{ id: 'backlog', label: 'Backlog' },
		{ id: 'approved', label: 'Approved' },
		{ id: 'promoted', label: 'Promoted' },
		{ id: 'dismissed', label: 'Dismissed' }
	];

	function selectChannel(nextId: string) {
		const url = new URL($page.url);
		if (nextId) url.searchParams.set('channel', nextId);
		else url.searchParams.delete('channel');
		goto(url.pathname + url.search, { replaceState: true, noScroll: true, keepFocus: true });
	}

	async function loadIdeas(channelId: string) {
		const res = await fetch(`/api/ideas/${encodeURIComponent(channelId)}`);
		const json = await res.json();
		if (!res.ok) {
			throw new Error(json?.error || `Could not load ideas (HTTP ${res.status}).`);
		}
		data = json;

		const stories: StorySummary[] = json?.channel?.stories || [];
		if (stories.length > 0 && !stories.some((s) => s.storyId === selectedStoryId)) {
			selectedStoryId = stories[0].storyId;
		} else if (stories.length === 0) {
			selectedStoryId = '';
			serializedMode = 'new_story';
		}

		const models: string[] = json?.gateway?.models || [];
		if (selectedModel !== 'auto' && !models.includes(selectedModel)) {
			selectedModel = 'auto';
		}
	}

	$effect(() => {
		const id = activeChannelId;
		if (!id) {
			if (!studio.loading) {
				loading = false;
				data = null;
			}
			return;
		}

		let cancelled = false;
		loading = true;
		loadError = null;
		feedback = null;
		confirmDeleteId = null;
		statusTab = 'all';

		loadIdeas(id)
			.then(() => {
				if (!cancelled) loading = false;
			})
			.catch((err) => {
				if (!cancelled) {
					data = null;
					loadError = err instanceof Error ? err.message : 'Failed to load ideas.';
					loading = false;
				}
			});

		return () => {
			cancelled = true;
		};
	});

	let channelOptions = $derived<SelectOption[]>(
		studio.channels.map((ch) => ({
			value: ch.id,
			label: ch.name,
			description: `${ch.projectCount} video${ch.projectCount === 1 ? '' : 's'}`
		}))
	);

	let activeStudioChannel = $derived(
		studio.channels.find((ch) => ch.id === activeChannelId) || null
	);

	let isSerialized = $derived(data?.channel?.format === 'serialized_interactive');
	let gateway = $derived(data?.gateway || null);
	let gatewayLabel = $derived(gateway?.label || 'AI Gateway');
	let ideas = $derived(data?.ideas || []);

	let counts = $derived.by(() => {
		const c = { all: ideas.length, backlog: 0, approved: 0, promoted: 0, dismissed: 0 };
		for (const item of ideas) c[item.status]++;
		return c;
	});

	let filteredIdeas = $derived(
		statusTab === 'all' ? ideas : ideas.filter((item) => item.status === statusTab)
	);

	let storyTitles = $derived(
		new Map((data?.channel?.stories || []).map((s) => [s.storyId, s.title]))
	);

	async function handleGenerate() {
		if (!activeChannelId || !data?.gateway?.ready) return;
		if (isSerialized && serializedMode === 'next_episode' && !selectedStoryId) {
			feedback = { ok: false, text: 'Pick an existing story arc first.' };
			return;
		}

		generating = true;
		feedback = null;
		try {
			const res = await fetch(`/api/ideas/${encodeURIComponent(activeChannelId)}/generate`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					count: Number(countValue) || 5,
					mode: isSerialized ? serializedMode : 'standalone',
					storyId: isSerialized && serializedMode === 'next_episode' ? selectedStoryId : null,
					winningVote: isSerialized && serializedMode === 'next_episode' ? winningVote.trim() : '',
					focusTopic: focusTopic.trim(),
					model: selectedModel,
					useWebResearch: data.channel.format === 'facts_explainer' ? useWebResearch : false
				})
			});
			const result = await res.json();
			if (!res.ok || !result?.ok) {
				feedback = { ok: false, text: result?.error || 'Could not generate ideas.' };
				return;
			}
			if (data && Array.isArray(result.ideas)) {
				data = { ...data, ideas: result.ideas };
			}
			statusTab = 'all';
			const addedCount = Array.isArray(result.added) ? result.added.length : 0;
			feedback = {
				ok: true,
				text: `Generated ${addedCount} idea${addedCount === 1 ? '' : 's'} using ${result.modelUsed || selectedModel}.`
			};
		} catch (err) {
			feedback = {
				ok: false,
				text: err instanceof Error ? err.message : 'Idea generation failed.'
			};
		} finally {
			generating = false;
		}
	}

	async function updateIdeaStatus(ideaId: string, status: IdeaStatus) {
		if (!activeChannelId) return;
		busyIdeaId = ideaId;
		feedback = null;
		try {
			const res = await fetch(
				`/api/ideas/${encodeURIComponent(activeChannelId)}/${encodeURIComponent(ideaId)}`,
				{
					method: 'PATCH',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ status })
				}
			);
			const result = await res.json();
			if (!res.ok || !result?.ok) {
				feedback = { ok: false, text: result?.error || 'Could not update idea status.' };
				return;
			}
			if (data && Array.isArray(result.ideas)) {
				data = { ...data, ideas: result.ideas };
			}
		} catch (err) {
			feedback = { ok: false, text: err instanceof Error ? err.message : 'Failed to update idea.' };
		} finally {
			busyIdeaId = null;
		}
	}

	async function handlePromote(idea: IdeaItem) {
		if (!activeChannelId) return;
		busyIdeaId = idea.id;
		feedback = null;
		try {
			const res = await fetch(
				`/api/ideas/${encodeURIComponent(activeChannelId)}/${encodeURIComponent(idea.id)}/promote`,
				{ method: 'POST' }
			);
			const result = await res.json();
			if (!res.ok || !result?.ok) {
				feedback = { ok: false, text: result?.error || 'Could not promote idea.' };
				return;
			}
			await Promise.all([loadIdeas(activeChannelId), studio.load(true)]);
			if (result.promotedStoryId) {
				feedback = { ok: true, text: `Created story arc ${result.promotedStoryId} in backlog.` };
			} else if (result.promotedProjectId) {
				feedback = {
					ok: true,
					text: `Created concept project ${result.promotedProjectId}.`,
					linkHref: `/studio/${activeChannelId}/${result.promotedProjectId}`,
					linkLabel: 'Open in Studio'
				};
			}
		} catch (err) {
			feedback = { ok: false, text: err instanceof Error ? err.message : 'Failed to promote idea.' };
		} finally {
			busyIdeaId = null;
		}
	}

	async function handleDelete(ideaId: string) {
		if (!activeChannelId) return;
		busyIdeaId = ideaId;
		confirmDeleteId = null;
		feedback = null;
		try {
			const res = await fetch(
				`/api/ideas/${encodeURIComponent(activeChannelId)}/${encodeURIComponent(ideaId)}`,
				{ method: 'DELETE' }
			);
			const result = await res.json();
			if (!res.ok || !result?.ok) {
				feedback = { ok: false, text: result?.error || 'Could not delete idea.' };
				return;
			}
			if (data && Array.isArray(result.ideas)) {
				data = { ...data, ideas: result.ideas };
			}
		} catch (err) {
			feedback = { ok: false, text: err instanceof Error ? err.message : 'Failed to delete idea.' };
		} finally {
			busyIdeaId = null;
		}
	}
</script>

<svelte:head>
	<title>Ideas | Jollowframe</title>
</svelte:head>

<div class="mx-auto flex w-full max-w-[1360px] flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
	<header class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
		<div class="min-w-0">
			<h1 class="text-2xl font-bold tracking-tight text-foreground sm:text-[28px]">Ideas</h1>
			<p class="mt-1 text-sm text-muted-foreground">
				Generate channel-aware Shorts concepts tailored to each channel’s format, tone, and existing library.
			</p>
		</div>

		{#if studio.channels.length > 0}
			<div class="flex items-center gap-2.5 sm:w-[290px]">
				{#if activeStudioChannel}
					<Avatar
						src={activeStudioChannel.avatarUrl}
						alt=""
						fallback={activeStudioChannel.name}
						size="sm"
						class="shrink-0"
					/>
				{/if}
				<div class="min-w-0 flex-1">
					<Select
						value={activeChannelId}
						options={channelOptions}
						ariaLabel="Select channel"
						placeholder="Choose channel…"
						onchange={selectChannel}
					/>
				</div>
			</div>
		{/if}
	</header>

	{#if !studio.loading && studio.channels.length === 0}
		<Empty
			title="No channels found"
			description="Add a channel inside channels/ with a channel.json file to generate ideas."
		>
			{#snippet icon()}<Lightbulb aria-hidden="true" />{/snippet}
		</Empty>
	{:else if loading}
		<div class="flex flex-col gap-5">
			<Skeleton class="h-56 w-full rounded-xl" />
			<div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
				{#each [1, 2] as n (n)}
					<Skeleton class="h-44 w-full rounded-xl" />
				{/each}
			</div>
		</div>
	{:else if loadError}
		<Alert variant="destructive">{loadError}</Alert>
	{:else if data}
		<IdeaGeneratorCard
			{data}
			bind:selectedModel
			bind:countValue
			bind:focusTopic
			bind:serializedMode
			bind:selectedStoryId
			bind:winningVote
			bind:useWebResearch
			{generating}
			onGenerate={handleGenerate}
		/>

		{#if feedback}
			<Alert variant={feedback.ok ? 'success' : 'destructive'}>
				<div class="flex flex-wrap items-center justify-between gap-2">
					<span>{feedback.text}</span>
					{#if feedback.linkHref}
						<Button href={feedback.linkHref} variant="outline" size="sm" class="h-7 text-xs">
							{feedback.linkLabel || 'Open'}
							<ArrowUpRight data-icon="inline-end" aria-hidden="true" />
						</Button>
					{/if}
				</div>
			</Alert>
		{/if}

		<section class="flex flex-col gap-4" aria-label="Saved ideas">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div
					class="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-card p-1"
					role="tablist"
					aria-label="Filter ideas by status"
				>
					{#each statusTabs as tab (tab.id)}
						<button
							type="button"
							role="tab"
							aria-selected={statusTab === tab.id}
							onclick={() => (statusTab = tab.id)}
							class={cn(
								'inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
								statusTab === tab.id
									? 'bg-secondary text-foreground'
									: 'text-muted-foreground hover:text-foreground'
							)}
						>
							<span>{tab.label}</span>
							<span class="text-[11px] tabular-nums opacity-75">{counts[tab.id]}</span>
						</button>
					{/each}
				</div>

				<p class="text-xs text-muted-foreground tabular-nums">
					{filteredIdeas.length} idea{filteredIdeas.length === 1 ? '' : 's'} shown
				</p>
			</div>

			{#if ideas.length === 0}
				<Empty
					title="No ideas saved for {data.channel.name} yet"
					description={gateway?.ready
						? 'Pick a batch size and click Generate Ideas to populate your backlog.'
						: 'Connect your active AI gateway in Settings, then generate channel-specific ideas here.'}
				>
					{#snippet icon()}<Lightbulb aria-hidden="true" />{/snippet}
					{#snippet action()}
						{#if !gateway?.ready}
							<Button href="/settings" variant="outline" size="sm">
								<Settings data-icon="inline-start" aria-hidden="true" />
								Configure {gatewayLabel}
							</Button>
						{/if}
					{/snippet}
				</Empty>
			{:else if filteredIdeas.length === 0}
				<Empty
					title="No {statusTab} ideas"
					description="Switch status tabs or generate a new batch of ideas."
				>
					{#snippet icon()}<Lightbulb aria-hidden="true" />{/snippet}
					{#snippet action()}
						<Button variant="outline" size="sm" onclick={() => (statusTab = 'all')}>
							Show all ideas
						</Button>
					{/snippet}
				</Empty>
			{:else}
				<div class="grid grid-cols-1 gap-4 xl:grid-cols-2">
					{#each filteredIdeas as idea (idea.id)}
						<IdeaCard
							{idea}
							channelId={activeChannelId}
							storyTitle={idea.storyId ? storyTitles.get(idea.storyId) || '' : ''}
							isBusy={busyIdeaId === idea.id}
							isConfirmingDelete={confirmDeleteId === idea.id}
							onStatusChange={(status) => updateIdeaStatus(idea.id, status)}
							onPromote={() => handlePromote(idea)}
							onRequestDelete={() => (confirmDeleteId = idea.id)}
							onCancelDelete={() => (confirmDeleteId = null)}
							onConfirmDelete={() => handleDelete(idea.id)}
						/>
					{/each}
				</div>
			{/if}
		</section>
	{/if}
</div>
