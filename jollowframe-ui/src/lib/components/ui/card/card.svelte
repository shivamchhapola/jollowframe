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

<div
	class={cn('rounded-xl border border-border bg-card text-card-foreground', className)}
	{...rest}
>
	{@render children?.()}
</div>
