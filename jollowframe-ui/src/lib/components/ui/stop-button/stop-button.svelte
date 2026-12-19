<script lang="ts">
	import { ConfirmDialog } from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import Square from '@lucide/svelte/icons/square';
	import { Spinner } from '$lib/components/ui/spinner';

	let {
		onclick,
		disabled,
		actionBusy,
		description = 'Are you sure you want to stop the FreeLLMAPI server?'
	}: {
		onclick: () => void;
		disabled: boolean;
		actionBusy: boolean;
		description?: string;
	} = $props();

	let showDialog = $state(false);
</script>

<Button
	variant="destructive"
	size="sm"
	disabled={disabled}
	onclick={() => (showDialog = true)}
>
	{#if actionBusy}
		<Spinner class="size-3.5" />
		Stopping…
	{:else}
		<Square data-icon="inline-start" aria-hidden="true" />
		Stop Server
	{/if}
</Button>

<ConfirmDialog
	bind:open={showDialog}
	title="Stop FreeLLMAPI Server"
	description={description}
	confirmLabel="Stop"
	cancelLabel="Cancel"
	variant="destructive"
	onconfirm={onclick}
/>