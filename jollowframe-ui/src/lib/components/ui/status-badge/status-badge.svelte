<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import { getStatusMeta, cn } from '$lib/utils';
	import type { VideoStatus } from '$lib/types';

	let {
		status,
		class: className = undefined
	}: {
		status?: VideoStatus;
		class?: string;
	} = $props();

	let meta = $derived(getStatusMeta(status));
</script>

<Badge variant={meta.variant} class={cn(className)}>
	<span aria-hidden="true" class={cn('size-1.5 rounded-full', meta.dotClass)}></span>
	{meta.label}
</Badge>
