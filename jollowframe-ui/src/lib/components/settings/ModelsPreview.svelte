<script lang="ts">
	import Search from '@lucide/svelte/icons/search';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';

	let {
		models = [],
		baseUrl
	}: {
		models: string[];
		baseUrl: string;
	} = $props();

	let filter = $state('');
	let expanded = $state(false);
	const INITIAL_LIMIT = 24;

	let filtered = $derived.by(() => {
		const q = filter.trim().toLowerCase();
		if (!q) return models;
		return models.filter((m) => m.toLowerCase().includes(q));
	});

	let visible = $derived(expanded || filter.trim() ? filtered : filtered.slice(0, INITIAL_LIMIT));
	let hiddenCount = $derived(Math.max(0, filtered.length - visible.length));
</script>

{#if models.length > 0}
	<div class="flex flex-col gap-2.5 rounded-lg border border-border bg-muted/20 p-3.5">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex items-center gap-2">
				<span class="text-xs font-semibold text-foreground">Available Models</span>
				<Badge variant="outline" class="text-[11px] tabular-nums">{models.length}</Badge>
				<span class="hidden font-mono text-[11px] text-muted-foreground sm:inline">
					{baseUrl}/models
				</span>
			</div>
			{#if models.length > 10}
				<div class="relative w-full sm:w-52">
					<Search
						aria-hidden="true"
						class="pointer-events-none absolute left-2.5 top-1/2 z-10 size-3.5 -translate-y-1/2 text-muted-foreground"
					/>
					<Input
						type="search"
						bind:value={filter}
						placeholder="Filter models…"
						aria-label="Filter available models"
						class="h-8 pl-8 text-xs"
					/>
				</div>
			{/if}
		</div>

		<div class="flex flex-wrap gap-1.5">
			{#each visible as model (model)}
				<Badge variant="outline" class="font-mono text-[11px] font-normal">{model}</Badge>
			{/each}
		</div>

		{#if hiddenCount > 0}
			<div>
				<Button variant="ghost" size="sm" class="h-7 px-2 text-xs" onclick={() => (expanded = true)}>
					Show all {filtered.length} models
				</Button>
			</div>
		{:else if expanded && filtered.length > INITIAL_LIMIT && !filter.trim()}
			<div>
				<Button variant="ghost" size="sm" class="h-7 px-2 text-xs" onclick={() => (expanded = false)}>
					Show fewer
				</Button>
			</div>
		{/if}
	</div>
{/if}
