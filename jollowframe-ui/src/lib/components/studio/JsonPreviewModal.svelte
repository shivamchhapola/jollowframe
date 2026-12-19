<script lang="ts">
	import { onDestroy } from 'svelte';
	import X from '@lucide/svelte/icons/x';
	import Copy from '@lucide/svelte/icons/copy';
	import Check from '@lucide/svelte/icons/check';
	import { Button } from '$lib/components/ui/button';
	import type { ProductionDocument } from '$lib/types/production';

	let {
		open = $bindable(false),
		doc
	}: {
		open: boolean;
		doc: ProductionDocument;
	} = $props();

	let copied = $state(false);
	let timer: ReturnType<typeof setTimeout> | null = null;
	let jsonText = $derived(JSON.stringify(doc, null, 2));

	async function copyJson() {
		try {
			await navigator.clipboard.writeText(jsonText);
			copied = true;
			if (timer) clearTimeout(timer);
			timer = setTimeout(() => (copied = false), 1800);
		} catch {}
	}

	onDestroy(() => {
		if (timer) clearTimeout(timer);
	});
</script>

<svelte:window
	onkeydown={(e) => {
		if (open && e.key === 'Escape') open = false;
	}}
/>

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center p-4"
		role="dialog"
		aria-modal="true"
		aria-label="Production JSON Preview"
	>
		<button
			type="button"
			onclick={() => (open = false)}
			aria-label="Close JSON preview"
			class="absolute inset-0 bg-black/65 backdrop-blur-[2px]"
		></button>
		<div class="relative z-10 flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
			<div class="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
				<div>
					<h2 class="text-sm font-semibold text-foreground">production.json</h2>
					<p class="text-xs text-muted-foreground">
						Canonical machine-readable contract for Stage 4 (Audio) and Stage 5 (GiveMotion).
					</p>
				</div>
				<div class="flex items-center gap-2">
					<Button variant="outline" size="sm" onclick={copyJson}>
						{#if copied}
							<Check data-icon="inline-start" aria-hidden="true" />
							Copied
						{:else}
							<Copy data-icon="inline-start" aria-hidden="true" />
							Copy JSON
						{/if}
					</Button>
					<Button variant="ghost" size="icon-sm" onclick={() => (open = false)} aria-label="Close">
						<X aria-hidden="true" class="size-4" />
					</Button>
				</div>
			</div>
			<pre class="overflow-auto bg-background/70 p-4 font-mono text-[11px] leading-relaxed text-foreground">{jsonText}</pre>
		</div>
	</div>
{/if}
