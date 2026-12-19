<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import Terminal from '@lucide/svelte/icons/terminal';
	import Copy from '@lucide/svelte/icons/copy';
	import Check from '@lucide/svelte/icons/check';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { cn } from '$lib/utils';
	import type { LogEntry } from './types';

	let {
		label,
		logs = [],
		emptyMessage,
		onClear,
		switcher
	}: {
		label: string;
		logs: LogEntry[];
		emptyMessage: string;
		onClear: () => void | Promise<void>;
		switcher?: Snippet;
	} = $props();

	let autoScroll = $state(true);
	let copied = $state(false);
	let termEl: HTMLDivElement | undefined = $state();

	$effect(() => {
		const count = logs.length;
		if (count > 0 && autoScroll) {
			tick().then(() => {
				if (termEl) termEl.scrollTop = termEl.scrollHeight;
			});
		}
	});

	function formatTime(iso: string): string {
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return '';
		return d.toLocaleTimeString(undefined, { hour12: false });
	}

	async function copyLogs() {
		const text = logs
			.map((l) => `[${formatTime(l.ts)}] [${l.stream}] ${l.text}`)
			.join('\n');
		if (!text) return;
		try {
			await navigator.clipboard.writeText(text);
			copied = true;
			setTimeout(() => (copied = false), 1800);
		} catch {}
	}
</script>

<div class="overflow-hidden rounded-xl border border-border bg-card">
	<div class="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/35 px-4 py-2.5">
		<div class="flex flex-wrap items-center gap-2.5">
			<div class="flex items-center gap-2">
				<Terminal aria-hidden="true" class="size-4 text-muted-foreground" />
				<span class="text-sm font-semibold text-foreground">Server Logs</span>
				<Badge variant="muted" class="text-[11px] tabular-nums">{logs.length}</Badge>
			</div>
			{#if switcher}
				{@render switcher()}
			{/if}
		</div>

		<div class="flex items-center gap-2">
			<label class="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
				<Checkbox bind:checked={autoScroll} />
				<span>Follow</span>
			</label>
			<Button variant="ghost" size="sm" class="h-7 px-2 text-xs" onclick={copyLogs} disabled={logs.length === 0}>
				{#if copied}
					<Check data-icon="inline-start" aria-hidden="true" />
					Copied
				{:else}
					<Copy data-icon="inline-start" aria-hidden="true" />
					Copy
				{/if}
			</Button>
			<Button variant="ghost" size="sm" class="h-7 px-2 text-xs" onclick={onClear} disabled={logs.length === 0}>
				<Trash2 data-icon="inline-start" aria-hidden="true" />
				Clear
			</Button>
		</div>
	</div>

	<div
		bind:this={termEl}
		role="log"
		aria-live="polite"
		aria-label="{label} server log output"
		class="h-[260px] w-full overflow-y-auto bg-[#0b0e14] p-4 font-mono text-xs leading-relaxed text-[#d7dce7]"
	>
		{#if logs.length === 0}
			<p class="text-[#7e879c]">{emptyMessage}</p>
		{:else}
			{#each logs as entry (entry.id)}
				<div class="flex items-baseline gap-2.5 whitespace-pre-wrap break-words py-[1px]">
					<span class="shrink-0 select-none text-[11px] text-[#5e677a] tabular-nums">
						{formatTime(entry.ts)}
					</span>
					<span
						class={cn(
							'w-8 shrink-0 select-none text-[10px] font-medium uppercase',
							entry.stream === 'stderr'
								? 'text-[#f07178]'
								: entry.stream === 'system'
									? 'text-[#f19b1e]'
									: 'text-[#67c29c]'
						)}
					>
						{entry.stream === 'stdout' ? 'out' : entry.stream === 'stderr' ? 'err' : 'sys'}
					</span>
					<span class={cn(entry.stream === 'stderr' && 'text-[#f4a4a8]')}>
						{entry.text}
					</span>
				</div>
			{/each}
		{/if}
	</div>
</div>
