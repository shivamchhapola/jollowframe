<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import { cn } from '$lib/utils';

	let {
		class: className = undefined,
		children,
		...rest
	}: { class?: string; children?: Snippet } & Omit<HTMLAttributes<HTMLHeadingElement>, 'class'> = $props();
</script>

<h3 class={cn('text-base font-semibold leading-snug tracking-tight text-card-foreground', className)} {...rest}>
	{@render children?.()}
</h3>
