<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import { cn } from '$lib/utils';

	let {
		class: className = undefined,
		children,
		...rest
	}: { class?: string; children?: Snippet } & Omit<HTMLAttributes<HTMLDivElement>, 'class'> = $props();
</script>

<div class={cn('flex items-center gap-2 border-t border-border/70 px-5 py-3.5', className)} {...rest}>
	{@render children?.()}
</div>
