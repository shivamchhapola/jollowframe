<script lang="ts" module>
	export interface BreadcrumbItem {
		label: string;
		href?: string;
	}
</script>

<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { cn } from '$lib/utils';

	let {
		items = [],
		class: className = undefined
	}: {
		items: BreadcrumbItem[];
		class?: string;
	} = $props();
</script>

<nav aria-label="Breadcrumb" class={cn('text-xs text-muted-foreground', className)}>
	<ol class="flex flex-wrap items-center gap-1.5">
		{#each items as item, idx (`${item.label}-${idx}`)}
			{@const isLast = idx === items.length - 1}
			<li class="inline-flex min-w-0 items-center gap-1.5">
				{#if idx > 0}
					<ChevronRight aria-hidden="true" class="size-3.5 shrink-0 text-muted-foreground/60" />
				{/if}
				{#if !isLast && item.href}
					<a
						href={item.href}
						class="truncate rounded-sm transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					>
						{item.label}
					</a>
				{:else}
					<span
						aria-current={isLast ? 'page' : undefined}
						class={cn('max-w-[280px] truncate', isLast && 'font-medium text-foreground')}
					>
						{item.label}
					</span>
				{/if}
			</li>
		{/each}
	</ol>
</nav>
