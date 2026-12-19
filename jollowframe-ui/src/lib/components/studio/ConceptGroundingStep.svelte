<script lang="ts">
	import Search from '@lucide/svelte/icons/search';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Lock from '@lucide/svelte/icons/lock';
	import LockOpen from '@lucide/svelte/icons/lock-open';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Spinner } from '$lib/components/ui/spinner';
	import { Alert } from '$lib/components/ui/alert';
	import { isPlaceholderSource } from '$lib/production-utils';
	import type { FactSource, ProductionDocument } from '$lib/types/production';

	let {
		doc = $bindable(),
		story = null,
		researching = false,
		researchError = null,
		researchProvider = null,
		onResearch,
		onToggleLock,
		onNextStep,
		onDirty
	}: {
		doc: ProductionDocument;
		story: {
			storyId: string;
			title: string;
			premise: string;
			location: string;
			rulesDiscovered: string[];
			inventory: string[];
			openingChoices: { A?: string; B?: string } | null;
		} | null;
		researching?: boolean;
		researchError?: string | null;
		researchProvider?: string | null;
		onResearch: (query: string) => void | Promise<void>;
		onToggleLock: () => void | Promise<void>;
		onNextStep: () => void;
		onDirty: () => void;
	} = $props();

	let newSourceInput = $state('');
	let isLocked = $derived(Boolean(doc.brief.locked));

	function addManualSource() {
		const trimmed = newSourceInput.trim();
		if (!trimmed) return;
		if (!doc.brief.verifiedSources.includes(trimmed)) {
			doc.brief.verifiedSources = [...doc.brief.verifiedSources, trimmed];
			onDirty();
		}
		newSourceInput = '';
	}

	function removeSource(source: string) {
		doc.brief.verifiedSources = doc.brief.verifiedSources.filter((s) => s !== source);
		onDirty();
	}

	function toggleResearchResult(idx: number) {
		const next = [...doc.brief.researchResults];
		const item = next[idx];
		if (!item) return;
		const toggled: FactSource = { ...item, selected: !item.selected };
		next[idx] = toggled;
		doc.brief.researchResults = next;
		const label = item.url;
		if (toggled.selected && !doc.brief.verifiedSources.includes(label)) {
			doc.brief.verifiedSources = [...doc.brief.verifiedSources, label];
		} else if (!toggled.selected) {
			doc.brief.verifiedSources = doc.brief.verifiedSources.filter((s) => s !== label);
		}
		onDirty();
	}

	function isUrl(s: string) {
		return s.startsWith('http://') || s.startsWith('https://');
	}

	let placeholderSources = $derived(
		doc.brief.verifiedSources.filter((s) => isPlaceholderSource(s))
	);
</script>

<div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
	<!-- Left: Brief & Creative Directives -->
	<div class="flex flex-col gap-6 lg:col-span-7">
		<Card.Root>
			<Card.Header class="flex-row flex-wrap items-start justify-between gap-3 pb-4">
				<div>
					<Card.Title class="text-base">Video Brief</Card.Title>
					<Card.Description class="text-xs">
						Every change here feeds directly into Script & Narration and the AV Blueprint.
					</Card.Description>
				</div>
				<Button
					variant={isLocked ? 'secondary' : 'outline'}
					size="sm"
					onclick={onToggleLock}
				>
					{#if isLocked}
						<Lock data-icon="inline-start" aria-hidden="true" class="text-success" />
						Concept Locked (Unlock)
					{:else}
						<LockOpen data-icon="inline-start" aria-hidden="true" />
						Lock Concept
					{/if}
				</Button>
			</Card.Header>
			<Card.Content class="flex flex-col gap-4">
				{#if isLocked}
					<Alert variant="info" class="py-2 text-xs">
						Concept is locked. Unlock to edit — changing the brief flags existing Script & downstream stages as <strong>Out of sync</strong> without deleting your work.
					</Alert>
				{/if}
				<div class="flex flex-col gap-1.5">
					<Label for="brief-title">Working Title</Label>
					<Input
						id="brief-title"
						bind:value={doc.brief.title}
						disabled={isLocked}
						oninput={onDirty}
						placeholder="e.g. The Summer an Entire City Couldn't Stop Dancing"
					/>
				</div>

				<div class="flex flex-col gap-1.5">
					<Label for="brief-subject">Subject / Premise</Label>
					<Textarea
						id="brief-subject"
						bind:value={doc.brief.subject}
						disabled={isLocked}
						oninput={onDirty}
						rows={4}
						placeholder="Core phenomenon, story beat, or verified premise..."
					/>
				</div>

				<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
					<div class="flex flex-col gap-1.5">
						<Label for="brief-angle">Curiosity / Comedy Angle</Label>
						<Input
							id="brief-angle"
							bind:value={doc.brief.angle}
							disabled={isLocked}
							oninput={onDirty}
							placeholder="e.g. Medieval bureaucrats cure dancing with more dancing"
						/>
					</div>
					<div class="flex flex-col gap-1.5">
						<Label for="brief-narrator">Narrator Profile</Label>
						<Input
							id="brief-narrator"
							bind:value={doc.brief.narratorProfile}
							disabled={isLocked}
							oninput={onDirty}
							placeholder="curious-science-host"
						/>
					</div>
				</div>

				<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
					<div class="flex flex-col gap-1.5">
						<Label for="brief-duration">Target Duration (sec)</Label>
						<Input
							id="brief-duration"
							type="number"
							min="15"
							max="180"
							disabled={isLocked}
							value={String(doc.brief.targetDurationSec)}
							oninput={(e) => {
								const v = Number((e.currentTarget as HTMLInputElement).value);
								if (Number.isFinite(v)) {
									doc.brief.targetDurationSec = Math.max(15, Math.min(180, v));
									onDirty();
								}
							}}
						/>
					</div>
					<div class="flex items-end pb-2">
						<label class="flex cursor-pointer items-center gap-2.5 text-sm">
							<Checkbox
								bind:checked={doc.brief.hasHumor}
								disabled={isLocked}
								onchange={onDirty}
							/>
							<span class="font-medium text-foreground">Include dry / sharp humor</span>
						</label>
					</div>
				</div>

				<div class="flex flex-col gap-1.5">
					<Label for="brief-directives">
						Custom AI Directives <span class="font-normal text-muted-foreground">(optional)</span>
					</Label>
					<Textarea
						id="brief-directives"
						bind:value={doc.brief.customDirectives}
						disabled={isLocked}
						oninput={onDirty}
						rows={3}
						placeholder="Steer tone, pacing, banned jokes, specific facts to include, or visual motifs..."
					/>
				</div>
			</Card.Content>
			<Card.Footer class="justify-end">
				<Button variant="default" size="sm" onclick={onNextStep}>
					Continue to Script & Narration
					<ArrowRight data-icon="inline-end" aria-hidden="true" />
				</Button>
			</Card.Footer>
		</Card.Root>

		{#if story}
			<Card.Root>
				<Card.Header class="pb-3">
					<div class="flex items-center gap-2">
						<BookOpen aria-hidden="true" class="size-4 text-primary" />
						<Card.Title class="text-base">Story Arc Continuity Receipt</Card.Title>
					</div>
					<Card.Description class="text-xs">
						Loaded automatically from <span class="font-mono">stories/{story.storyId}/story.json</span>
					</Card.Description>
				</Card.Header>
				<Card.Content class="flex flex-col gap-3 text-xs">
					<p class="font-medium text-foreground">{story.title}</p>
					{#if story.location}
						<p class="text-muted-foreground">
							<span class="font-medium text-foreground">Location:</span> {story.location}
						</p>
					{/if}
					{#if story.rulesDiscovered.length > 0}
						<div>
							<p class="font-medium text-foreground">Established Rules</p>
							<ul class="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">
								{#each story.rulesDiscovered as rule (rule)}
									<li>{rule}</li>
								{/each}
							</ul>
						</div>
					{/if}
					{#if story.inventory.length > 0}
						<div class="flex flex-wrap gap-1.5">
							{#each story.inventory as prop (prop)}
								<Badge variant="muted" class="font-normal">{prop}</Badge>
							{/each}
						</div>
					{/if}
					<div class="flex flex-col gap-1.5 pt-2">
						<Label for="winning-vote">Winning Viewer Comment / Vote (for Episode 2+)</Label>
						<Input
							id="winning-vote"
							bind:value={doc.brief.winningVote}
							disabled={isLocked}
							oninput={onDirty}
							placeholder="e.g. Option B — hand over two free hot dogs"
						/>
					</div>
				</Card.Content>
			</Card.Root>
		{/if}
	</div>

	<!-- Right: Web Research & Verified Sources -->
	<div class="flex flex-col gap-6 lg:col-span-5">
		<Card.Root>
			<Card.Header class="pb-3">
				<div class="flex items-center justify-between gap-2">
					<div class="flex items-center gap-2">
						<ShieldCheck aria-hidden="true" class="size-4 text-primary" />
						<Card.Title class="text-base">Fact-Grounding & Web Research</Card.Title>
					</div>
					{#if researchProvider}
						<Badge variant="muted" class="font-mono text-[10px]">{researchProvider}</Badge>
					{/if}
				</div>
				<Card.Description class="text-xs">
					Pull real web snippets via OmniRoute search before generating narration so facts stay grounded and zero placeholder citations sneak in.
				</Card.Description>
			</Card.Header>
			<Card.Content class="flex flex-col gap-4">
				<form
					onsubmit={(e) => {
						e.preventDefault();
						onResearch(doc.brief.researchQuery || doc.brief.title);
					}}
					class="flex gap-2"
				>
					<Input
						aria-label="Web fact-check query"
						bind:value={doc.brief.researchQuery}
						oninput={onDirty}
						placeholder="Search query to verify facts..."
					/>
					<Button type="submit" variant="secondary" size="sm" disabled={researching} class="shrink-0">
						{#if researching}
							<Spinner class="size-3.5" />
							Checking…
						{:else}
							<Search data-icon="inline-start" aria-hidden="true" />
							Verify
						{/if}
					</Button>
				</form>

				{#if researchError}
					<Alert variant="destructive" class="text-xs">{researchError}</Alert>
				{/if}

				{#if doc.brief.researchResults.length > 0}
					<div class="flex flex-col gap-2">
						<p class="text-[11px] font-medium text-muted-foreground">
							Web snippets (checked items feed into the AI scriptwriter)
						</p>
						<div class="flex max-h-[340px] flex-col gap-2 overflow-y-auto pr-1">
							{#each doc.brief.researchResults as item, idx (item.url)}
								<div class="flex items-start gap-2.5 rounded-lg border border-border/80 bg-muted/25 p-2.5 text-xs">
									<div class="pt-0.5">
										<Checkbox
											checked={item.selected}
											onchange={() => toggleResearchResult(idx)}
										/>
									</div>
									<div class="min-w-0 flex-1">
										<a
											href={item.url}
											target="_blank"
											rel="noreferrer"
											class="inline-flex max-w-full items-center gap-1 font-medium text-foreground hover:text-primary hover:underline"
										>
											<span class="truncate">{item.title}</span>
											<ExternalLink aria-hidden="true" class="size-3 shrink-0 opacity-70" />
										</a>
										{#if item.snippet}
											<p class="mt-1 line-clamp-3 leading-relaxed text-muted-foreground">
												{item.snippet}
											</p>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					</div>
				{:else}
					<p class="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
						No web snippets loaded yet.
						{#if doc.brief.format === 'facts_explainer'}
							Run <span class="font-medium text-foreground">Verify</span> to ground claims in real sources before drafting narration.
						{:else}
							Optional for fiction channels — use it if you want real-world detail or trivia.
						{/if}
					</p>
				{/if}

				<div class="border-t border-border/70 pt-4">
					<p class="text-xs font-medium text-foreground">Attached Verified Sources ({doc.brief.verifiedSources.length})</p>
					{#if placeholderSources.length > 0}
						<Alert variant="warning" class="mt-2 py-2 text-xs">
							Placeholder source label(s) detected (<span class="font-medium">{placeholderSources.join(', ')}</span>).
							Run <span class="font-medium">Verify</span> above to ground this topic in real URLs and remove placeholders.
						</Alert>
					{/if}
					{#if doc.brief.verifiedSources.length > 0}
						<ul class="mt-2 flex flex-col gap-1.5">
							{#each doc.brief.verifiedSources as src (src)}
								{@const isPlaceholder = isPlaceholderSource(src)}
								<li class="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs {isPlaceholder ? 'border-warning/50 bg-warning/10' : 'border-border/70 bg-background/60'}">
									{#if isUrl(src)}
										<a href={src} target="_blank" rel="noreferrer" class="min-w-0 flex-1 truncate text-primary hover:underline">
											{src}
										</a>
									{:else}
										<span class="min-w-0 flex-1 truncate text-foreground">{src}</span>
										{#if isPlaceholder}
											<Badge variant="warning" class="shrink-0 text-[10px]">Placeholder</Badge>
										{/if}
									{/if}
									<button
										type="button"
										onclick={() => removeSource(src)}
										aria-label="Remove source"
										class="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
									>
										<X aria-hidden="true" class="size-3" />
									</button>
								</li>
							{/each}
						</ul>
					{/if}
					<form
						onsubmit={(e) => {
							e.preventDefault();
							addManualSource();
						}}
						class="mt-2.5 flex gap-2"
					>
						<Input
							aria-label="Add manual source"
							bind:value={newSourceInput}
							placeholder="Add source URL or citation..."
						/>
						<Button type="submit" variant="outline" size="sm" class="shrink-0">
							<Plus data-icon="inline-start" aria-hidden="true" />
							Add
						</Button>
					</form>
				</div>
			</Card.Content>
		</Card.Root>
	</div>
</div>
