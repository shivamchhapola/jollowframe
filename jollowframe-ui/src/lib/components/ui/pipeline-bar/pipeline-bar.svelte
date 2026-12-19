<script lang="ts">
	import { cn } from '$lib/utils';

	let {
		published = 0,
		scheduled = 0,
		ready = 0,
		draft = 0,
		showLegend = false,
		class: className = undefined
	}: {
		published?: number;
		scheduled?: number;
		ready?: number;
		draft?: number;
		showLegend?: boolean;
		class?: string;
	} = $props();

	let total = $derived(Math.max(0, published + scheduled + ready + draft));
	let segments = $derived([
		{ key: 'published', label: 'Published', count: published, cls: 'bg-success' },
		{ key: 'scheduled', label: 'Scheduled', count: scheduled, cls: 'bg-scheduled' },
		{ key: 'ready', label: 'Ready', count: ready, cls: 'bg-info' },
		{ key: 'draft', label: 'Drafts', count: draft, cls: 'bg-muted-foreground/45' }
	]);
</script>

<div class={cn('flex flex-col gap-2', className)}>
	<div
		class="flex h-2 w-full overflow-hidden rounded-full bg-muted"
		role="img"
		aria-label="Publishing status: {published} published, {scheduled} scheduled, {ready} ready, {draft} drafts"
	>
		{#if total > 0}
			{#each segments as seg (seg.key)}
				{#if seg.count > 0}
					<div
						class={cn('h-full transition-[width] duration-300', seg.cls)}
						style:width="{(seg.count / total) * 100}%"
						title="{seg.label}: {seg.count}"
					></div>
				{/if}
			{/each}
		{/if}
	</div>

	{#if showLegend}
		<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
			{#each segments as seg (seg.key)}
				<span class="inline-flex items-center gap-1.5 tabular-nums">
					<span aria-hidden="true" class={cn('size-2 rounded-full', seg.cls)}></span>
					{seg.label}
					<span class="font-medium text-foreground">{seg.count}</span>
				</span>
			{/each}
		</div>
	{/if}
</div>
