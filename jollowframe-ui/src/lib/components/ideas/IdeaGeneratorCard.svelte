<script lang="ts">
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Settings from '@lucide/svelte/icons/settings';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Select, type SelectOption } from '$lib/components/ui/select';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Alert } from '$lib/components/ui/alert';
	import { Spinner } from '$lib/components/ui/spinner';
	import { cn } from '$lib/utils';
	import type { IdeasResponse } from './types';

	let {
		data,
		selectedModel = $bindable('auto'),
		countValue = $bindable('5'),
		focusTopic = $bindable(''),
		serializedMode = $bindable<'new_story' | 'next_episode'>('new_story'),
		selectedStoryId = $bindable(''),
		winningVote = $bindable(''),
		useWebResearch = $bindable(false),
		generating = false,
		onGenerate
	}: {
		data: IdeasResponse;
		selectedModel?: string;
		countValue?: string;
		focusTopic?: string;
		serializedMode?: 'new_story' | 'next_episode';
		selectedStoryId?: string;
		winningVote?: string;
		useWebResearch?: boolean;
		generating?: boolean;
		onGenerate: () => void | Promise<void>;
	} = $props();

	const countOptions: SelectOption[] = [
		{ value: '3', label: '3 ideas' },
		{ value: '5', label: '5 ideas' },
		{ value: '8', label: '8 ideas' },
		{ value: '10', label: '10 ideas' }
	];

	let isSerialized = $derived(data.channel.format === 'serialized_interactive');
	let gateway = $derived(data.gateway);
	let gatewayLabel = $derived(gateway.label || 'AI Gateway');

	let modelOptions = $derived.by<SelectOption[]>(() => {
		const models = gateway.models || [];
		const preferredAuto =
			['ideas-free', 'auto/best-free', 'auto/cheap', 'auto/fast'].find((m) =>
				models.includes(m)
			) || models[0];
		return [
			{
				value: 'auto',
				label: preferredAuto === 'ideas-free' ? 'Auto (ideas-free combo)' : 'Auto (first available)',
				description: preferredAuto
					? preferredAuto === 'ideas-free'
						? 'Low-burn free fallback chain for idea generation'
						: `Currently ${preferredAuto}`
					: 'Uses gateway default'
			},
			...models.map((m) => ({ value: m, label: m }))
		];
	});

	let storyOptions = $derived<SelectOption[]>(
		data.channel.stories.map((s) => ({
			value: s.storyId,
			label: s.title,
			description: `${s.storyId}${s.status ? ` · ${s.status}` : ''}`
		}))
	);

	let selectedStory = $derived(
		data.channel.stories.find((s) => s.storyId === selectedStoryId) || null
	);

	let focusPlaceholder = $derived(
		isSerialized
			? serializedMode === 'next_episode'
				? 'e.g. Power outage, rude late-night regular, broken slushie machine…'
				: 'e.g. Haunted laundromat, HOA demon, 24-hour gym…'
			: 'e.g. Deep-sea anomalies, acoustic illusions, weird physics…'
	);
</script>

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
		{#if !gateway.ready}
			<Alert variant="warning" class="text-xs">
				<div class="flex flex-wrap items-center justify-between gap-3">
					<span>
						{#if !gateway.reachable}
							{gatewayLabel} is not running. Start it in Settings to generate ideas.
						{:else}
							{gatewayLabel} is reachable, but it rejected the API key. Save your API key in Settings to enable generation.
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
											<span class="font-medium text-foreground">Props:</span>
											{selectedStory.inventory.join(', ')}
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
					disabled={!gateway.ready}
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
					placeholder={focusPlaceholder}
					autocomplete="off"
				/>
			</div>
		</div>
	</Card.Content>

	<Card.Footer class="flex-wrap justify-between gap-3">
		<div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
			{#if data.channel.format === 'facts_explainer'}
				<label class="flex cursor-pointer items-center gap-2 font-medium text-foreground">
					<Checkbox bind:checked={useWebResearch} />
					<span>Ground with web search (anti-hallucination)</span>
				</label>
			{/if}
			<span>
				{#if data.channel.narratorTone}
					Tone: <span class="text-foreground">{data.channel.narratorTone}</span> ·
				{/if}
				{#if data.channel.skillsLoaded?.length}
					{data.channel.skillsLoaded.length} skills active ·
				{/if}
				<span class="font-mono">channels/{data.channel.id}/ideas.json</span>
			</span>
		</div>

		<Button
			variant="default"
			size="sm"
			onclick={onGenerate}
			disabled={generating || !gateway.ready || (isSerialized && serializedMode === 'next_episode' && !selectedStoryId)}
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
