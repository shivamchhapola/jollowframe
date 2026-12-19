<script lang="ts">
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import { cn } from '$lib/utils';

	let { class: className = undefined }: { class?: string } = $props();
</script>

<LoaderCircle aria-hidden="true" class={cn('size-4 animate-spin', className)} />
