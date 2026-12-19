<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import Minus from '@lucide/svelte/icons/minus';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { cn } from '$lib/utils';

	let {
		class: className = undefined,
		checked = $bindable(false),
		indeterminate = false,
		disabled = false,
		...rest
	}: {
		class?: string;
		checked?: boolean;
		indeterminate?: boolean;
		disabled?: boolean;
	} & Omit<HTMLInputAttributes, 'class' | 'checked' | 'type' | 'disabled'> = $props();
</script>

<span class={cn('relative inline-flex size-4 shrink-0 items-center justify-center', className)}>
	<input
		type="checkbox"
		bind:checked
		{indeterminate}
		{disabled}
		class="peer absolute inset-0 m-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
		{...rest}
	/>
	<span
		aria-hidden="true"
		class={cn(
			'pointer-events-none flex size-4 items-center justify-center rounded-[4px] border transition-[background-color,border-color,box-shadow] duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background peer-disabled:opacity-50',
			checked || indeterminate
				? 'border-primary bg-primary text-primary-foreground'
				: 'border-input bg-background text-transparent peer-hover:border-muted-foreground/70'
		)}
	>
		{#if indeterminate}
			<Minus class="size-3 stroke-[3]" />
		{:else if checked}
			<Check class="size-3 stroke-[3]" />
		{/if}
	</span>
</span>
