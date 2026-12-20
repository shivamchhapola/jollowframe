<script lang="ts">
	import Cpu from '@lucide/svelte/icons/cpu';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import { Badge } from '$lib/components/ui/badge';

	let {
		kind = 'ai',
		label
	}: {
		kind?: 'ai' | 'local';
		label?: string;
	} = $props();
</script>

<Badge variant={kind === 'ai' ? 'info' : 'muted'} class="gap-1 text-[10px] font-normal whitespace-nowrap">
	{#if kind === 'ai'}
		<Sparkles class="size-3" aria-hidden="true" />
	{:else}
		<Cpu class="size-3" aria-hidden="true" />
	{/if}
	{label || (kind === 'ai' ? 'AI' : 'Local')}
</Badge>
