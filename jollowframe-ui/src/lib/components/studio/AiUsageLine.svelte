<script lang="ts">
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import { Badge } from '$lib/components/ui/badge';
	import { cn } from '$lib/utils';
	import type { AiCallRecord } from '$lib/types/production';

	let {
		usage = null,
		modelUsed = null,
		skillsUsed = [],
		at = null,
		class: className = ''
	}: {
		usage?: AiCallRecord | null;
		modelUsed?: string | null;
		skillsUsed?: string[];
		at?: string | null;
		class?: string;
	} = $props();

	let model = $derived(usage?.model || modelUsed || '');
	let skills = $derived(usage?.skillsUsed?.length ? usage.skillsUsed : skillsUsed || []);
	let when = $derived(usage?.at || at || '');

	let tokenSummary = $derived.by(() => {
		const u = usage;
		if (!u) return '';
		const parts: string[] = [];
		if (u.totalTokens != null) parts.push(`${u.totalTokens.toLocaleString()} tok`);
		if (u.promptTokens != null && u.completionTokens != null) {
			parts.push(`${u.promptTokens.toLocaleString()} in / ${u.completionTokens.toLocaleString()} out`);
		}
		if (u.reasoningTokens) parts.push(`${u.reasoningTokens.toLocaleString()} reasoning`);
		return parts.join(' · ');
	});

	let duration = $derived(
		usage?.durationMs && usage.durationMs > 0 ? `${(usage.durationMs / 1000).toFixed(1)}s` : ''
	);
	let whenLabel = $derived.by(() => {
		if (!when) return '';
		const d = new Date(when);
		return Number.isNaN(d.getTime()) ? '' : d.toLocaleString();
	});
</script>

{#if model || usage || skills.length}
	<div
		class={cn(
			'flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground',
			className
		)}
	>
		<span class="inline-flex items-center gap-1 font-medium text-foreground/80">
			<Sparkles class="size-3 text-primary" aria-hidden="true" />
			AI run
		</span>
		{#if model}
			<span class="font-mono">{model}</span>
		{/if}
		{#if usage?.calls && usage.calls > 1}
			<Badge variant="muted" class="text-[10px] font-normal">{usage.calls} calls</Badge>
		{/if}
		{#if tokenSummary}
			<Badge variant="muted" class="font-mono text-[10px] font-normal">{tokenSummary}</Badge>
		{/if}
		{#if duration}
			<span class="font-mono">{duration}</span>
		{/if}
		{#if whenLabel}
			<span>· {whenLabel}</span>
		{/if}
		{#if skills.length > 0}
			<span class="inline-flex flex-wrap items-center gap-1">
				· Skills:
				{#each skills as sk (sk)}
					<Badge variant="muted" class="font-mono text-[10px] font-normal">{sk}</Badge>
				{/each}
			</span>
		{/if}
	</div>
{/if}
