<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLTdAttributes } from 'svelte/elements';
	import { cn } from '$lib/utils';

	let {
		class: className = undefined,
		children,
		...rest
	}: { class?: string; children?: Snippet } & Omit<HTMLTdAttributes, 'class'> = $props();
</script>

<td
	class={cn('px-4 py-3 align-middle [&:has([role=checkbox])]:pr-0', className)}
	{...rest}
>
	{@render children?.()}
</td>
