<script lang="ts">
	import { Button } from '$lib/components/ui/button';

	let {
		open = $bindable(false),
		title,
		description,
		confirmLabel = 'Confirm',
		cancelLabel = 'Cancel',
		variant = 'warning',
		onconfirm
	}: {
		open?: boolean;
		title: string;
		description: string;
		confirmLabel?: string;
		cancelLabel?: string;
		variant?: 'default' | 'warning' | 'destructive';
		onconfirm: () => void;
	} = $props();

	let dialogEl: HTMLDialogElement | undefined = $state();

	$effect(() => {
		if (!dialogEl) return;
		if (open && !dialogEl.open) {
			dialogEl.showModal();
		} else if (!open && dialogEl.open) {
			dialogEl.close();
		}
	});

	function handleCancel() {
		open = false;
	}

	function handleConfirm() {
		open = false;
		onconfirm();
	}
</script>

<dialog
	bind:this={dialogEl}
	onclose={() => (open = false)}
	onclick={(e) => {
		if (e.target === dialogEl) handleCancel();
	}}
	aria-labelledby="confirm-dialog-title"
	aria-describedby="confirm-dialog-desc"
	class="m-auto w-full max-w-md rounded-xl border border-border bg-card p-6 text-card-foreground shadow-xl backdrop:bg-black/60 backdrop:backdrop-blur-[2px] overscroll-contain"
>
	<div class="flex flex-col gap-2">
		<h2 id="confirm-dialog-title" class="text-base font-semibold text-foreground">{title}</h2>
		<p id="confirm-dialog-desc" class="text-sm leading-relaxed text-muted-foreground">{description}</p>
	</div>
	<div class="mt-6 flex items-center justify-end gap-2">
		<Button variant="outline" size="sm" onclick={handleCancel}>{cancelLabel}</Button>
		<Button {variant} size="sm" onclick={handleConfirm}>{confirmLabel}</Button>
	</div>
</dialog>
