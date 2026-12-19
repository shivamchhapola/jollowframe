<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '$lib/utils';

	let {
		title,
		description = '',
		class: className = undefined,
		icon,
		action
	}: {
		title: string;
		description?: string;
		class?: string;
		icon?: Snippet;
		action?: Snippet;
	} = $props();
</script>

<div
	class={cn(
		'flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-card/60 px-6 py-12 text-center',
		className
	)}
>
	{#if icon}
		<div class="mb-1 flex size-10 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground [&_svg]:size-5">
			{@render icon()}
		</div>
	{/if}
	<p class="text-sm font-semibold text-foreground">{title}</p>
	{#if description}
		<p class="max-w-sm text-sm text-muted-foreground">{description}</p>
	{/if}
	{#if action}
		<div class="mt-2">
			{@render action()}
		</div>
	{/if}
</div>
