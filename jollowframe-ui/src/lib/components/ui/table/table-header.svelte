<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '$lib/utils';

	let { class: className = undefined, children }: { class?: string; children?: Snippet } = $props();
</script>

<thead class={cn('border-b border-border [&_tr]:border-b', className)}>
	{@render children?.()}
</thead>
