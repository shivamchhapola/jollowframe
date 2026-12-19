<script lang="ts">
	import type { HTMLTextareaAttributes } from 'svelte/elements';
	import { cn } from '$lib/utils';

	let {
		class: className = undefined,
		value = $bindable(''),
		rows = 4,
		...rest
	}: {
		class?: string;
		value?: string;
	} & Omit<HTMLTextareaAttributes, 'class' | 'value'> = $props();
</script>

<textarea
	{rows}
	bind:value
	class={cn(
		'flex min-h-[88px] w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm leading-relaxed text-foreground transition-[border-color,box-shadow] placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive',
		className
	)}
	{...rest}
></textarea>
