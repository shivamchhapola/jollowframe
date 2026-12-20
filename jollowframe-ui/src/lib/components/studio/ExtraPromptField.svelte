<script lang="ts">
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { cn } from '$lib/utils';

	let {
		id,
		value = $bindable(''),
		label = 'Extra prompt',
		hint = 'optional',
		placeholder = '',
		disabled = false,
		onSubmit,
		class: className = ''
	}: {
		id: string;
		value?: string;
		label?: string;
		hint?: string;
		placeholder?: string;
		disabled?: boolean;
		onSubmit?: () => void | Promise<void>;
		class?: string;
	} = $props();
</script>

<div class={cn('flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3', className)}>
	<Label for={id} class="shrink-0 text-xs text-muted-foreground">
		{label}
		{#if hint}
			<span class="ml-1 text-[10px] opacity-70">({hint})</span>
		{/if}
	</Label>
	<Input
		{id}
		bind:value
		{disabled}
		{placeholder}
		class="h-8 flex-1 text-xs"
		onkeydown={(e) => {
			if (e.key === 'Enter' && !disabled && onSubmit) {
				e.preventDefault();
				void onSubmit();
			}
		}}
	/>
</div>
