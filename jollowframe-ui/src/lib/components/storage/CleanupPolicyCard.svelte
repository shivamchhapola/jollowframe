<script lang="ts">
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Select, type SelectOption } from '$lib/components/ui/select';
	import { Spinner } from '$lib/components/ui/spinner';
	import { cn, formatBytes } from '$lib/utils';
	import type { CatKey } from './types';

	let {
		retentionDays = $bindable('30'),
		purgeCats = $bindable(),
		eligibleCount = 0,
		extrasCount = 0,
		hasSelection = false,
		reclaimableFiles = 0,
		reclaimableBytes = 0,
		purging = false,
		onRetentionChange,
		onSelectEligible,
		onSelectExtras,
		onClearSelection,
		onRequestPurge
	}: {
		retentionDays?: string;
		purgeCats: Record<CatKey, boolean>;
		eligibleCount: number;
		extrasCount: number;
		hasSelection: boolean;
		reclaimableFiles: number;
		reclaimableBytes: number;
		purging: boolean;
		onRetentionChange: (days: string) => void;
		onSelectEligible: () => void;
		onSelectExtras: () => void;
		onClearSelection: () => void;
		onRequestPurge: () => void;
	} = $props();

	const retentionOptions: SelectOption[] = [
		{ value: '14', label: 'Older than 14 days' },
		{ value: '30', label: 'Older than 30 days' },
		{ value: '60', label: 'Older than 60 days' },
		{ value: '90', label: 'Older than 90 days' },
		{ value: '0', label: 'All published' }
	];

	const categoryOptions: Array<{ key: CatKey; label: string; hint: string }> = [
		{ key: 'video', label: 'Videos', hint: '.mp4, .mov, .webm' },
		{ key: 'audio', label: 'Audio', hint: '.wav, .mp3, .m4a' },
		{ key: 'review', label: 'Review & temp outputs', hint: 'review/, out/' },
		{ key: 'images', label: 'Other assets images', hint: 'Non-thumbnail art in assets/' },
		{ key: 'thumbnails', label: 'Thumbnails', hint: '*-thumb.* (keep to preview)' }
	];
</script>

<Card.Root>
	<Card.Header class="flex-row flex-wrap items-center justify-between gap-4 pb-4">
		<div>
			<Card.Title>Cleanup Policy</Card.Title>
			<Card.Description class="mt-0.5 text-xs">
				Scheduled and draft videos are always protected. Documented in <span class="font-mono">STORAGE.md</span>.
			</Card.Description>
		</div>
		<div class="w-48">
			<Select
				value={retentionDays}
				options={retentionOptions}
				ariaLabel="Retention window"
				align="end"
				onchange={(v) => {
					retentionDays = v;
					onRetentionChange(v);
				}}
			/>
		</div>
	</Card.Header>
	<Card.Content class="flex flex-col gap-4">
		<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
			{#each categoryOptions as cat (cat.key)}
				<label
					class={cn(
						'flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs transition-colors',
						purgeCats[cat.key]
							? 'border-primary/40 bg-primary/5'
							: 'border-border bg-background hover:bg-muted/40'
					)}
				>
					<Checkbox bind:checked={purgeCats[cat.key]} class="mt-0.5" />
					<span class="min-w-0">
						<span class="block font-medium text-foreground">{cat.label}</span>
						<span class="block text-[11px] text-muted-foreground">{cat.hint}</span>
					</span>
				</label>
			{/each}
		</div>

		<div class="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3">
			<div class="flex flex-wrap items-center gap-2">
				<Button
					variant="outline"
					size="sm"
					onclick={onSelectEligible}
					disabled={eligibleCount === 0}
				>
					Select Eligible Published ({eligibleCount})
				</Button>
				{#if extrasCount > 0}
					<Button variant="outline" size="sm" onclick={onSelectExtras}>
						Select Temp Folders ({extrasCount})
					</Button>
				{/if}
				{#if hasSelection}
					<Button variant="ghost" size="sm" onclick={onClearSelection}>Clear</Button>
				{/if}
			</div>

			<Button
				variant="destructive"
				size="sm"
				disabled={purging || reclaimableFiles === 0}
				onclick={onRequestPurge}
			>
				{#if purging}
					<Spinner class="size-3.5" />
					Purging…
				{:else}
					<Trash2 data-icon="inline-start" aria-hidden="true" />
					Purge Selected ({formatBytes(reclaimableBytes)})
				{/if}
			</Button>
		</div>
	</Card.Content>
</Card.Root>
