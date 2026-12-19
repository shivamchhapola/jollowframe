<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { cn } from '$lib/utils';

	let {
		class: className = undefined,
		value = $bindable(''),
		type = 'text',
		...rest
	}: {
		class?: string;
		value?: string | number;
	} & Omit<HTMLInputAttributes, 'class' | 'value'> = $props();

	let showClear = $derived(type === 'search' && String(value || '').length > 0);
</script>

{#if type === 'search'}
	<div class="relative w-full">
		<input
			type="search"
			bind:value
			class={cn(
				'flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm text-foreground transition-[border-color,box-shadow] placeholder:text-muted-foreground hover:border-muted-foreground/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:ring-destructive',
				showClear && 'pr-8',
				className
			)}
			{...rest}
		/>
		{#if showClear}
			<button
				type="button"
				onclick={() => (value = '')}
				aria-label="Clear search"
				class="absolute right-2 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				<X aria-hidden="true" class="size-3.5" />
			</button>
		{/if}
	</div>
{:else}
	<input
		{type}
		bind:value
		class={cn(
			'flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm text-foreground transition-[border-color,box-shadow] placeholder:text-muted-foreground hover:border-muted-foreground/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:ring-destructive',
			className
		)}
		{...rest}
	/>
{/if}
