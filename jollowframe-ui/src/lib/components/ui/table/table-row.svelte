<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import { cn } from '$lib/utils';

	let {
		class: className = undefined,
		children,
		...rest
	}: { class?: string; children?: Snippet } & Omit<HTMLAttributes<HTMLTableRowElement>, 'class'> = $props();
</script>

<tr
	class={cn(
		'border-b border-border/70 transition-colors hover:bg-muted/45 data-[selected=true]:bg-accent/50',
		className
	)}
	{...rest}
>
	{@render children?.()}
</tr>
