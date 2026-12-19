<script lang="ts">
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Lightbulb from '@lucide/svelte/icons/lightbulb';
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import FolderPlus from '@lucide/svelte/icons/folder-plus';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Settings from '@lucide/svelte/icons/settings';
	import { useStudio } from '$lib/studio.svelte';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Select, type SelectOption } from '$lib/components/ui/select';
	import { Avatar } from '$lib/components/ui/avatar';
	import { Alert } from '$lib/components/ui/alert';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Spinner } from '$lib/components/ui/spinner';
	import { Empty } from '$lib/components/ui/empty';
	import { Separator } from '$lib/components/ui/separator';
	import { cn, formatDateTime } from '$lib/utils';

	type ChannelFormat = 'facts_explainer' | 'serialized_interactive' | 'general_shorts';
	type IdeaMode = 'standalone' | 'new_story' | 'next_episode';
	type IdeaStatus = 'backlog' | 'approved' | 'dismissed' | 'promoted';

	interface StorySummary {
		storyId: string;
		title: string;
		genre?: string;
		status?: string;
		premise?: string;
		location?: string;
		rulesDiscovered?: string[];
		inventory?: string[];
		openingChoices?: { A?: string; B?: string };
	}

	interface IdeaItem {
		id: string;
		channelId: string;
		format: ChannelFormat;
		mode: IdeaMode;
		storyId?: string | null;
		title: string;
		hook: string;
		premise: string;
		angle?: string;
		visualStyle?: string;
		location?: string;
		choices?: { A: string; B: string } | null;
		sourcesToCheck?: string[];
		status: IdeaStatus;
		promotedProjectId?: string | null;
		promotedStoryId?: string | null;
		modelUsed?: string;
		createdAt: string;
	}

	interface IdeasResponse {
		channel: {
			id: string;
			name: string;
			description: string;
			format: ChannelFormat;
			formatLabel: string;
			allowedStyles: string[];
			narratorTone?: string;
			existingCount: number;
			stories: StorySummary[];
		};
		ideas: IdeaItem[];
		gateway: {
			reachable: boolean;
			needsKey: boolean;
			ready: boolean;
			models: string[];
			error?: string;
		};
	}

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

	// Board filter
	let statusTab = $state<'all' | IdeaStatus>('all');

	const countOptions: SelectOption[] = [
		{ value: '3', label: '3 ideas' },
		{ value: '5', label: '5 ideas' },
		{ value: '8', label: '8 ideas' },
		{ value: '10', label: '10 ideas' }
	];

	function selectChannel(nextId: string) {
		const url = new URL($page.url);
		if (nextId) {
			url.searchParams.set('channel', nextId);
		} else {
			url.searchParams.delete('channel');
		}
		goto(url.pathname + url.search, { replaceState: true, noScroll: true, keepFocus: true });
	}

	async function loadIdeas(channelId: string) {
		const res = await fetch(`/api/ideas/${encodeURIComponent(channelId)}`);
		const json = await res.json();
		if (!res.ok) {
			throw new Error(json?.error || `Could not load ideas (HTTP ${res.status}).`);
		}
		data = json;

		// Keep story selection valid for serialized channels
		const stories: StorySummary[] = json?.channel?.stories || [];
		if (stories.length > 0 && !stories.some((s) => s.storyId === selectedStoryId)) {
			selectedStoryId = stories[0].storyId;
		} else if (stories.length === 0) {
			selectedStoryId = '';
			serializedMode = 'new_story';
		}

		// Reset model selection if previously picked model disappeared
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

	let modelOptions = $derived.by<SelectOption[]>(() => {
		const models = data?.gateway?.models || [];
		return [
			{
				value: 'auto',
				label: 'Auto (first available)',
				description: models[0] ? `Currently ${models[0]}` : 'Uses gateway default'
			},
			...models.map((m) => ({ value: m, label: m }))
		];
	});

	let storyOptions = $derived<SelectOption[]>(
		(data?.channel?.stories || []).map((s) => ({
			value: s.storyId,
			label: s.title,
			description: `${s.storyId}${s.status ? ` · ${s.status}` : ''}`
		}))
	);

	let selectedStory = $derived(
		(data?.channel?.stories || []).find((s) => s.storyId === selectedStoryId) || null
	);

	let isSerialized = $derived(data?.channel?.format === 'serialized_interactive');
	let gateway = $derived(data?.gateway || null);
	let ideas = $derived(data?.ideas || []);

	let counts = $derived.by(() => {
		const c = { all: ideas.length, backlog: 0, approved: 0, promoted: 0, dismissed: 0 };
		for (const item of ideas) {
			c[item.status]++;
		}
		return c;
	});

	let filteredIdeas = $derived(
		statusTab === 'all' ? ideas : ideas.filter((item) => item.status === statusTab)
	);

	const statusTabs: Array<{ id: 'all' | IdeaStatus; label: string }> = [
		{ id: 'all', label: 'All' },
		{ id: 'backlog', label: 'Backlog' },
		{ id: 'approved', label: 'Approved' },
		{ id: 'promoted', label: 'Promoted' },
		{ id: 'dismissed', label: 'Dismissed' }
	];

	function statusBadgeVariant(
		status: IdeaStatus
	): 'muted' | 'success' | 'info' | 'warning' | 'secondary' {
		switch (status) {
			case 'approved':
				return 'success';
			case 'promoted':
				return 'info';
			case 'dismissed':
				return 'muted';
			default:
				return 'secondary';
		}
	}

	function modeLabel(mode: IdeaMode): string {
		if (mode === 'new_story') return 'New Story Arc';
		if (mode === 'next_episode') return 'Next Episode';
		return 'Short Concept';
	}

	function storyTitleFor(storyId?: string | null): string {
		if (!storyId) return '';
		const found = data?.channel?.stories?.find((s) => s.storyId === storyId);
		return found?.title || storyId;
	}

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
					model: selectedModel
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
			feedback = {
				ok: false,
				text: err instanceof Error ? err.message : 'Failed to update idea.'
			};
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
				feedback = {
					ok: true,
					text: `Created story arc ${result.promotedStoryId} in backlog.`
				};
			} else if (result.promotedProjectId) {
				feedback = {
					ok: true,
					text: `Created concept project ${result.promotedProjectId}.`,
					linkHref: `/channel/${activeChannelId}/project/${result.promotedProjectId}`,
					linkLabel: 'Open project'
				};
			}
		} catch (err) {
			feedback = {
				ok: false,
				text: err instanceof Error ? err.message : 'Failed to promote idea.'
			};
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
			feedback = {
				ok: false,
				text: err instanceof Error ? err.message : 'Failed to delete idea.'
			};
		} finally {
			busyIdeaId = null;
		}
	}
</script>

<svelte:head>
	<title>Ideas | Jollowframe</title>
</svelte:head>

<div class="mx-auto flex w-full max-w-[1360px] flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
	<!-- Page Header -->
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
		<!-- Channel Context & Generator Card -->
		<Card.Root>
			<Card.Header class="flex-row flex-wrap items-start justify-between gap-4 pb-4">
				<div class="min-w-0 flex-1">
					<div class="flex flex-wrap items-center gap-2.5">
						<Card.Title>{data.channel.name}</Card.Title>
						<Badge variant="outline">{data.channel.formatLabel}</Badge>
					</div>
					<Card.Description class="mt-1 text-xs">
						{data.channel.description || 'Channel-specific idea generation workspace.'}
					</Card.Description>
				</div>

				<div class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
					<Badge variant="muted">
						{data.channel.existingCount} existing title{data.channel.existingCount === 1 ? '' : 's'} avoided
					</Badge>
					{#if isSerialized}
						<Badge variant="muted">
							{data.channel.stories.length} story arc{data.channel.stories.length === 1 ? '' : 's'}
						</Badge>
					{:else if data.channel.allowedStyles.length > 0}
						<Badge variant="muted" class="font-mono text-[11px]">
							{data.channel.allowedStyles.join(', ')}
						</Badge>
					{/if}
				</div>
			</Card.Header>

			<Card.Content class="flex flex-col gap-5">
				{#if gateway && !gateway.ready}
					<Alert variant="warning" class="text-xs">
						<div class="flex flex-wrap items-center justify-between gap-3">
							<span>
								{#if !gateway.reachable}
									FreeLLMAPI is not running. Start the local server in Settings to generate ideas.
								{:else}
									FreeLLMAPI is reachable, but it rejected the API key. Save your unified API key in Settings to enable generation.
								{/if}
							</span>
							<Button href="/settings" variant="outline" size="sm" class="h-7 shrink-0 text-xs">
								<Settings data-icon="inline-start" aria-hidden="true" />
								Open Settings
							</Button>
						</div>
					</Alert>
				{/if}

				{#if isSerialized}
					<div class="flex flex-col gap-3">
						<div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
							<div
								class="inline-flex w-fit items-center gap-1 rounded-lg border border-border bg-muted/40 p-1"
								role="tablist"
								aria-label="Story idea mode"
							>
								<button
									type="button"
									role="tab"
									aria-selected={serializedMode === 'new_story'}
									onclick={() => (serializedMode = 'new_story')}
									class={cn(
										'inline-flex h-8 items-center rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
										serializedMode === 'new_story'
											? 'bg-background text-foreground shadow-sm'
											: 'text-muted-foreground hover:text-foreground'
									)}
								>
									New Story Arc
								</button>
								<button
									type="button"
									role="tab"
									aria-selected={serializedMode === 'next_episode'}
									disabled={data.channel.stories.length === 0}
									onclick={() => (serializedMode = 'next_episode')}
									class={cn(
										'inline-flex h-8 items-center rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
										serializedMode === 'next_episode'
											? 'bg-background text-foreground shadow-sm'
											: 'text-muted-foreground hover:text-foreground'
									)}
								>
									Next Episode
								</button>
							</div>
							<p class="text-xs text-muted-foreground">
								{#if serializedMode === 'new_story'}
									Generates standalone Episode 1 story arcs with A/B viewer vote hooks.
								{:else}
									Continues an existing story arc while keeping discovered rules and props consistent.
								{/if}
							</p>
						</div>

						{#if serializedMode === 'next_episode'}
							<div class="grid grid-cols-1 gap-4 rounded-lg border border-border bg-muted/25 p-4 lg:grid-cols-2">
								<div class="flex flex-col gap-1.5">
									<Label for="story-select">Story Arc</Label>
									<Select
										id="story-select"
										bind:value={selectedStoryId}
										options={storyOptions}
										placeholder="Select story arc…"
										ariaLabel="Select story arc"
									/>
								</div>

								<div class="flex flex-col gap-1.5">
									<Label for="winning-vote">
										Winning viewer choice / comment <span class="font-normal text-muted-foreground">(optional)</span>
									</Label>
									<Input
										id="winning-vote"
										bind:value={winningVote}
										placeholder="e.g. Option B — read the sticky note out loud"
										autocomplete="off"
									/>
								</div>

								{#if selectedStory}
									<div class="flex flex-col gap-1.5 text-xs text-muted-foreground lg:col-span-2">
										{#if selectedStory.premise}
											<p class="leading-relaxed">
												<span class="font-medium text-foreground">Premise:</span>
												{selectedStory.premise}
											</p>
										{/if}
										<div class="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
											{#if selectedStory.location}
												<span>
													<span class="font-medium text-foreground">Location:</span>
													{selectedStory.location}
												</span>
											{/if}
											{#if selectedStory.rulesDiscovered?.length}
												<span>
													{selectedStory.rulesDiscovered.length} established rule{selectedStory.rulesDiscovered.length === 1 ? '' : 's'}
												</span>
											{/if}
											{#if selectedStory.inventory?.length}
												<span>
													Props: {selectedStory.inventory.join(', ')}
												</span>
											{/if}
										</div>
									</div>
								{/if}
							</div>
						{/if}
					</div>
				{/if}

				<div class="grid grid-cols-1 gap-4 md:grid-cols-12">
					<div class="flex flex-col gap-1.5 md:col-span-4">
						<Label for="ideas-model">Model (low-tier recommended for ideas)</Label>
						<Select
							id="ideas-model"
							bind:value={selectedModel}
							options={modelOptions}
							disabled={!gateway?.ready}
							ariaLabel="Select model for idea generation"
						/>
					</div>

					<div class="flex flex-col gap-1.5 md:col-span-2">
						<Label for="ideas-count">Batch size</Label>
						<Select
							id="ideas-count"
							bind:value={countValue}
							options={countOptions}
							ariaLabel="Number of ideas to generate"
						/>
					</div>

					<div class="flex flex-col gap-1.5 md:col-span-6">
						<Label for="ideas-focus">
							Focus / direction <span class="font-normal text-muted-foreground">(optional)</span>
						</Label>
						<Input
							id="ideas-focus"
							bind:value={focusTopic}
							placeholder={isSerialized
								? 'e.g. Haunted laundromat, HOA demon, 24-hour gym…'
								: 'e.g. Deep-sea anomalies, acoustic illusions, weird physics…'}
							autocomplete="off"
						/>
					</div>
				</div>
			</Card.Content>

			<Card.Footer class="flex-wrap justify-between gap-3">
				<p class="text-xs text-muted-foreground">
					{#if data.channel.narratorTone}
						Tone: <span class="text-foreground">{data.channel.narratorTone}</span> ·
					{/if}
					Saved in <span class="font-mono">channels/{data.channel.id}/ideas.json</span>
				</p>

				<Button
					variant="default"
					size="sm"
					onclick={handleGenerate}
					disabled={generating || !gateway?.ready || (isSerialized && serializedMode === 'next_episode' && !selectedStoryId)}
				>
					{#if generating}
						<Spinner class="size-3.5" />
						Generating…
					{:else}
						<Sparkles data-icon="inline-start" aria-hidden="true" />
						Generate Ideas
					{/if}
				</Button>
			</Card.Footer>
		</Card.Root>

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

		<!-- Saved Ideas Board -->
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
						: 'Connect FreeLLMAPI in Settings, then generate channel-specific ideas here.'}
				>
					{#snippet icon()}<Lightbulb aria-hidden="true" />{/snippet}
					{#snippet action()}
						{#if !gateway?.ready}
							<Button href="/settings" variant="outline" size="sm">
								<Settings data-icon="inline-start" aria-hidden="true" />
								Configure FreeLLMAPI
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
						{@const isBusy = busyIdeaId === idea.id}
						{@const isConfirmingDelete = confirmDeleteId === idea.id}
						{@const promoteAsStory = idea.format === 'serialized_interactive' && idea.mode === 'new_story'}
						<Card.Root
							class={cn(
								'flex flex-col',
								idea.status === 'dismissed' && 'opacity-70'
							)}
						>
							<Card.Header class="pb-3">
								<div class="flex items-start justify-between gap-3">
									<div class="min-w-0 flex-1">
										<Card.Title class="text-base leading-snug">{idea.title}</Card.Title>
										<div class="mt-2 flex flex-wrap items-center gap-1.5">
											<Badge variant={statusBadgeVariant(idea.status)} class="capitalize">
												{idea.status}
											</Badge>
											<Badge variant="outline">{modeLabel(idea.mode)}</Badge>
											{#if idea.mode === 'next_episode' && idea.storyId}
												<Badge variant="muted" class="max-w-[200px] truncate">
													{storyTitleFor(idea.storyId)}
												</Badge>
											{/if}
											{#if idea.visualStyle}
												<Badge variant="muted" class="font-mono text-[11px] font-normal">
													{idea.visualStyle}
												</Badge>
											{/if}
										</div>
									</div>
								</div>
							</Card.Header>

							<Card.Content class="flex flex-1 flex-col gap-3 text-sm">
								{#if idea.hook}
									<div class="rounded-md border border-border/70 bg-muted/35 px-3 py-2">
										<p class="text-[11px] font-medium text-muted-foreground">Hook (0–3s)</p>
										<p class="mt-0.5 text-[13px] font-medium leading-snug text-foreground">
											{idea.hook}
										</p>
									</div>
								{/if}

								{#if idea.premise}
									<p class="text-[13px] leading-relaxed text-muted-foreground">
										{idea.premise}
									</p>
								{/if}

								{#if idea.angle || idea.location}
									<div class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
										{#if idea.angle}
											<span>
												<span class="font-medium text-foreground">Angle:</span>
												{idea.angle}
											</span>
										{/if}
										{#if idea.location}
											<span>
												<span class="font-medium text-foreground">Location:</span>
												{idea.location}
											</span>
										{/if}
									</div>
								{/if}

								{#if idea.choices && (idea.choices.A || idea.choices.B)}
									<div class="grid grid-cols-1 gap-2 rounded-md border border-border/70 bg-background/60 p-2.5 text-xs sm:grid-cols-2">
										<div class="flex items-start gap-2">
											<span class="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded bg-secondary font-mono text-[10px] font-semibold text-foreground">
												A
											</span>
											<span class="text-muted-foreground">{idea.choices.A || '—'}</span>
										</div>
										<div class="flex items-start gap-2">
											<span class="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded bg-secondary font-mono text-[10px] font-semibold text-foreground">
												B
											</span>
											<span class="text-muted-foreground">{idea.choices.B || '—'}</span>
										</div>
									</div>
								{/if}

								{#if idea.sourcesToCheck?.length}
									<div class="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
										<span class="font-medium text-foreground">Sources to verify:</span>
										{#each idea.sourcesToCheck as source (source)}
											<Badge variant="muted" class="font-normal">{source}</Badge>
										{/each}
									</div>
								{/if}

								<Separator class="mt-auto" />

								<div class="flex items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
									<span class="truncate font-mono">{idea.modelUsed || 'unknown model'}</span>
									<span class="shrink-0">{formatDateTime(idea.createdAt)}</span>
								</div>
							</Card.Content>

							<Card.Footer class="flex-wrap justify-between gap-2 pt-3">
								<div class="flex flex-wrap items-center gap-1.5">
									{#if idea.status === 'promoted'}
										{#if idea.promotedProjectId}
											<Button
												href="/channel/{activeChannelId}/project/{idea.promotedProjectId}"
												variant="secondary"
												size="sm"
											>
												Open Project
												<ArrowUpRight data-icon="inline-end" aria-hidden="true" />
											</Button>
										{:else if idea.promotedStoryId}
											<Badge variant="info" class="font-mono text-[11px]">
												{idea.promotedStoryId}
											</Badge>
										{/if}
									{:else}
										{#if idea.status !== 'approved'}
											<Button
												variant="outline"
												size="sm"
												disabled={isBusy}
												onclick={() => updateIdeaStatus(idea.id, 'approved')}
											>
												<Check data-icon="inline-start" aria-hidden="true" />
												Approve
											</Button>
										{/if}

										{#if idea.status === 'dismissed'}
											<Button
												variant="ghost"
												size="sm"
												disabled={isBusy}
												onclick={() => updateIdeaStatus(idea.id, 'backlog')}
											>
												<RotateCcw data-icon="inline-start" aria-hidden="true" />
												Restore
											</Button>
										{:else}
											<Button
												variant="ghost"
												size="sm"
												disabled={isBusy}
												onclick={() => updateIdeaStatus(idea.id, 'dismissed')}
											>
												<X data-icon="inline-start" aria-hidden="true" />
												Dismiss
											</Button>
										{/if}

										<Button
											variant="secondary"
											size="sm"
											disabled={isBusy}
											onclick={() => handlePromote(idea)}
										>
											{#if isBusy}
												<Spinner class="size-3.5" />
											{:else if promoteAsStory}
												<BookOpen data-icon="inline-start" aria-hidden="true" />
											{:else}
												<FolderPlus data-icon="inline-start" aria-hidden="true" />
											{/if}
											{promoteAsStory ? 'Create Story Arc' : 'Promote to Project'}
										</Button>
									{/if}
								</div>

								{#if isConfirmingDelete}
									<div class="flex items-center gap-1.5">
										<Button
											variant="destructive"
											size="sm"
											disabled={isBusy}
											onclick={() => handleDelete(idea.id)}
										>
											Delete
										</Button>
										<Button
											variant="ghost"
											size="sm"
											onclick={() => (confirmDeleteId = null)}
										>
											Cancel
										</Button>
									</div>
								{:else}
									<Button
										variant="ghost"
										size="icon-sm"
										aria-label="Delete {idea.title}"
										title="Delete idea"
										disabled={isBusy}
										onclick={() => (confirmDeleteId = idea.id)}
									>
										<Trash2 aria-hidden="true" class="size-3.5 text-muted-foreground" />
									</Button>
								{/if}
							</Card.Footer>
						</Card.Root>
					{/each}
				</div>
			{/if}
		</section>
	{/if}
</div>
