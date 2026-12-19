<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLTableAttributes } from 'svelte/elements';
	import { cn } from '$lib/utils';

	let {
		class: className = undefined,
		children,
		...rest
	}: { class?: string; children?: Snippet } & Omit<HTMLTableAttributes, 'class'> = $props();
</script>

<div class="w-full overflow-x-auto">
	<table class={cn('w-full caption-bottom text-sm', className)} {...rest}>
		{@render children?.()}
	</table>
</div>
