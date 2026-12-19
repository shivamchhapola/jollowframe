<script lang="ts">
	import { channelInitials, cn } from '$lib/utils';

	let {
		src = null,
		alt = '',
		fallback = '',
		size = 'md',
		class: className = undefined
	}: {
		src?: string | null;
		alt?: string;
		fallback?: string;
		size?: 'xs' | 'sm' | 'md' | 'lg';
		class?: string;
	} = $props();

	let broken = $state(false);

	$effect(() => {
		// Reset error state whenever src changes
		src;
		broken = false;
	});

	const sizeMap = {
		xs: { box: 'size-6 text-[10px]', px: 24 },
		sm: { box: 'size-7 text-[11px]', px: 28 },
		md: { box: 'size-10 text-xs', px: 40 },
		lg: { box: 'size-12 text-sm', px: 48 }
	};

	let dims = $derived(sizeMap[size]);
	let initials = $derived(channelInitials(fallback || alt));
</script>

<span
	class={cn(
		'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-muted font-semibold text-muted-foreground',
		dims.box,
		className
	)}
>
	{#if src && !broken}
		<img
			{src}
			{alt}
			width={dims.px}
			height={dims.px}
			loading="lazy"
			class="size-full object-cover"
			onerror={() => (broken = true)}
		/>
	{:else}
		<span aria-hidden="true">{initials}</span>
	{/if}
</span>
