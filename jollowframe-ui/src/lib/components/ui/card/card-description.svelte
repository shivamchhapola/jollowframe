<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import { cn } from '$lib/utils';

	let {
		class: className = undefined,
		children,
		...rest
	}: { class?: string; children?: Snippet } & Omit<HTMLAttributes<HTMLParagraphElement>, 'class'> = $props();
</script>

<p class={cn('text-sm leading-relaxed text-muted-foreground', className)} {...rest}>
	{@render children?.()}
</p>
