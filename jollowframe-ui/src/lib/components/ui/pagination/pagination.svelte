<script lang="ts" module>
	export const ALLOWED_PAGE_SIZES = [10, 25, 50] as const;
	export type PageSize = (typeof ALLOWED_PAGE_SIZES)[number];

	export function clampPageSize(value: unknown, fallback: PageSize = 10): PageSize {
		const n = Number(value);
		if (n === 10 || n === 25 || n === 50) return n;
		return fallback;
	}
</script>

<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { Button } from '$lib/components/ui/button';
	import { Select, type SelectOption } from '$lib/components/ui/select';
	import { cn } from '$lib/utils';

	let {
		page = 1,
		pageSize = 10,
		totalItems = 0,
		onPageChange,
		onPageSizeChange,
		class: className = undefined
	}: {
		page: number;
		pageSize: PageSize;
		totalItems: number;
		onPageChange: (nextPage: number) => void;
		onPageSizeChange: (nextSize: PageSize) => void;
		class?: string;
	} = $props();

	const sizeOptions: SelectOption[] = ALLOWED_PAGE_SIZES.map((n) => ({
		value: String(n),
		label: `${n} per page`
	}));

	let totalPages = $derived(Math.max(1, Math.ceil(totalItems / pageSize)));
	let safePage = $derived(Math.min(Math.max(1, page), totalPages));
	let startItem = $derived(totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1);
	let endItem = $derived(Math.min(totalItems, safePage * pageSize));

	let pageNumbers = $derived.by(() => {
		const pages: Array<number | 'ellipsis'> = [];
		if (totalPages <= 5) {
			for (let i = 1; i <= totalPages; i++) pages.push(i);
			return pages;
		}
		pages.push(1);
		if (safePage > 3) pages.push('ellipsis');
		const from = Math.max(2, safePage - 1);
		const to = Math.min(totalPages - 1, safePage + 1);
		for (let i = from; i <= to; i++) pages.push(i);
		if (safePage < totalPages - 2) pages.push('ellipsis');
		pages.push(totalPages);
		return pages;
	});
</script>

<nav
	aria-label="Pagination"
	class={cn('flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between', className)}
>
	<div class="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
		<span class="tabular-nums">
			{#if totalItems === 0}
				No videos
			{:else}
				Showing <strong class="font-medium text-foreground">{startItem}–{endItem}</strong> of
				<strong class="font-medium text-foreground">{totalItems}</strong>
			{/if}
		</span>
		<div class="w-[128px]">
			<Select
				size="sm"
				value={String(pageSize)}
				options={sizeOptions}
				ariaLabel="Videos per page"
				onchange={(v) => onPageSizeChange(clampPageSize(v))}
			/>
		</div>
	</div>

	<div class="flex items-center gap-1">
		<Button
			variant="outline"
			size="sm"
			disabled={safePage <= 1}
			onclick={() => onPageChange(safePage - 1)}
			aria-label="Previous page"
		>
			<ChevronLeft data-icon="inline-start" aria-hidden="true" />
			Prev
		</Button>

		{#each pageNumbers as entry, idx (`${entry}-${idx}`)}
			{#if entry === 'ellipsis'}
				<span aria-hidden="true" class="px-1.5 text-xs text-muted-foreground">…</span>
			{:else}
				<Button
					variant={entry === safePage ? 'secondary' : 'ghost'}
					size="icon-sm"
					aria-current={entry === safePage ? 'page' : undefined}
					aria-label="Page {entry}"
					onclick={() => onPageChange(entry)}
					class="tabular-nums text-xs"
				>
					{entry}
				</Button>
			{/if}
		{/each}

		<Button
			variant="outline"
			size="sm"
			disabled={safePage >= totalPages}
			onclick={() => onPageChange(safePage + 1)}
			aria-label="Next page"
		>
			Next
			<ChevronRight data-icon="inline-end" aria-hidden="true" />
		</Button>
	</div>
</nav>
