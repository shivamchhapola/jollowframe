<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import FolderPlus from '@lucide/svelte/icons/folder-plus';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Separator } from '$lib/components/ui/separator';
	import { Spinner } from '$lib/components/ui/spinner';
	import { cn, formatDateTime } from '$lib/utils';
	import type { IdeaItem, IdeaMode, IdeaStatus } from './types';

	let {
		idea,
		channelId,
		storyTitle = '',
		isBusy = false,
		isConfirmingDelete = false,
		onStatusChange,
		onPromote,
		onRequestDelete,
		onCancelDelete,
		onConfirmDelete
	}: {
		idea: IdeaItem;
		channelId: string;
		storyTitle?: string;
		isBusy?: boolean;
		isConfirmingDelete?: boolean;
		onStatusChange: (status: IdeaStatus) => void | Promise<void>;
		onPromote: () => void | Promise<void>;
		onRequestDelete: () => void;
		onCancelDelete: () => void;
		onConfirmDelete: () => void | Promise<void>;
	} = $props();

	let promoteAsStory = $derived(
		idea.format === 'serialized_interactive' && idea.mode === 'new_story'
	);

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
</script>

<Card.Root class={cn('flex flex-col', idea.status === 'dismissed' && 'opacity-70')}>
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
							{storyTitle || idea.storyId}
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
						href="/channel/{channelId}/project/{idea.promotedProjectId}"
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
						onclick={() => onStatusChange('approved')}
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
						onclick={() => onStatusChange('backlog')}
					>
						<RotateCcw data-icon="inline-start" aria-hidden="true" />
						Restore
					</Button>
				{:else}
					<Button
						variant="ghost"
						size="sm"
						disabled={isBusy}
						onclick={() => onStatusChange('dismissed')}
					>
						<X data-icon="inline-start" aria-hidden="true" />
						Dismiss
					</Button>
				{/if}

				<Button variant="secondary" size="sm" disabled={isBusy} onclick={onPromote}>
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
				<Button variant="destructive" size="sm" disabled={isBusy} onclick={onConfirmDelete}>
					Delete
				</Button>
				<Button variant="ghost" size="sm" onclick={onCancelDelete}>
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
				onclick={onRequestDelete}
			>
				<Trash2 aria-hidden="true" class="size-3.5 text-muted-foreground" />
			</Button>
		{/if}
	</Card.Footer>
</Card.Root>
