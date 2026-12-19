<script lang="ts">
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Wand2 from '@lucide/svelte/icons/wand-2';
	import Lock from '@lucide/svelte/icons/lock';
	import LockOpen from '@lucide/svelte/icons/lock-open';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import Info from '@lucide/svelte/icons/info';
	import Check from '@lucide/svelte/icons/check';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';
	import { Select, type SelectOption } from '$lib/components/ui/select';
	import { Spinner } from '$lib/components/ui/spinner';
	import { Alert } from '$lib/components/ui/alert';
	import { cn } from '$lib/utils';
	import {
		countWords,
		formatSec,
		HOOK_FORMULA_LABELS
	} from '$lib/production-utils';
	import type {
		BeatRole,
		ComputedScriptMetrics,
		HookVariant,
		NarrationLine,
		ProductionDocument,
		ScriptLintIssue,
		VoiceDelivery
	} from '$lib/types/production';

	let {
		doc = $bindable(),
		metrics,
		lintIssues,
		gatewayReady = false,
		modelOptions = [],
		selectedModel = $bindable('auto'),
		generatingScope = null,
		genMessage = null,
		isStale = false,
		onDismissMessage,
		onGenerate,
		onKeepAsIs,
		onToggleLock,
		onNextStep,
		onDirty
	}: {
		doc: ProductionDocument;
		metrics: ComputedScriptMetrics;
		lintIssues: ScriptLintIssue[];
		gatewayReady: boolean;
		modelOptions: SelectOption[];
		selectedModel: string;
		generatingScope: 'full' | 'hooks' | 'ending' | 'blueprint' | null;
		genMessage: { ok: boolean; text: string } | null;
		isStale?: boolean;
		onDismissMessage?: () => void;
		onGenerate: (scope: 'full' | 'hooks' | 'ending', extraPrompt?: string) => void | Promise<void>;
		onKeepAsIs?: () => void | Promise<void>;
		onToggleLock: () => void | Promise<void>;
		onNextStep: () => void;
		onDirty: () => void;
	} = $props();

	let showLint = $state(true);
	let extraPrompt = $state('');

	const roleOptions: SelectOption[] = [
		{ value: 'hook', label: 'Hook' },
		{ value: 'setup', label: 'Setup' },
		{ value: 'escalation', label: 'Escalation' },
		{ value: 'pivot', label: 'Pivot' },
		{ value: 'twist', label: 'Twist' },
		{ value: 'punchline', label: 'Punchline' },
		{ value: 'payoff', label: 'Payoff' },
		{ value: 'loop', label: 'Loop' },
		{ value: 'cta_vote', label: 'CTA / Vote' }
	];

	const deliveryOptions: SelectOption[] = [
		{ value: 'normal', label: 'Normal' },
		{ value: 'deadpan', label: 'Deadpan' },
		{ value: 'excited', label: 'Excited' },
		{ value: 'whisper', label: 'Whisper' },
		{ value: 'ominous', label: 'Ominous' },
		{ value: 'sarcastic', label: 'Sarcastic' }
	];

	let speakerOptions = $derived.by<SelectOption[]>(() => {
		const sp = doc.avBlueprint.audioEngine.speakers || [];
		if (sp.length === 0) return [{ value: 'narrator', label: 'narrator' }];
		return sp.map((s) => ({ value: s.speakerId, label: s.speakerId, description: s.label }));
	});

	let errCount = $derived(lintIssues.filter((i) => i.severity === 'error').length);
	let warnCount = $derived(lintIssues.filter((i) => i.severity === 'warning').length);
	let isBusy = $derived(generatingScope !== null);
	let target = $derived(doc.brief.targetDurationSec || 40);
	let runtimeDelta = $derived(Number((metrics.estimatedDurationSec - target).toFixed(1)));

	function isHookMatchingLine1(variant: HookVariant): boolean {
		const first = doc.narration.lines[0];
		if (!first) return false;
		return (
			first.text.trim() === variant.spoken.trim() &&
			(first.onScreenText || '').trim() === (variant.onScreenText || '').trim() &&
			(first.directionNote || '').trim() === (variant.frameZeroVisual || '').trim()
		);
	}

	function removeHook(variantId: string) {
		doc.narration.hookVariants = doc.narration.hookVariants.filter((h) => h.id !== variantId);
		if (doc.narration.selectedHookId === variantId) {
			doc.narration.selectedHookId = null;
		}
		onDirty();
	}

	function promoteHook(variant: HookVariant) {
		doc.narration.selectedHookId = variant.id;
		const lines = [...doc.narration.lines];
		if (lines.length === 0) {
			lines.push({
				id: `ln-${Date.now().toString(36)}`,
				sceneId: 1,
				role: 'hook',
				speaker: speakerOptions[0]?.value || 'narrator',
				delivery: 'normal',
				text: variant.spoken,
				onScreenText: variant.onScreenText,
				directionNote: variant.frameZeroVisual,
				speed: 1.15,
				pauseAfterSec: 0.22
			});
		} else {
			lines[0] = {
				...lines[0],
				role: 'hook',
				text: variant.spoken,
				onScreenText: variant.onScreenText || lines[0].onScreenText,
				directionNote: variant.frameZeroVisual || lines[0].directionNote
			};
		}
		doc.narration.lines = lines;
		onDirty();
	}

	function addLine(afterIndex?: number) {
		const prev = afterIndex !== undefined ? doc.narration.lines[afterIndex] : doc.narration.lines[doc.narration.lines.length - 1];
		const newLine: NarrationLine = {
			id: `ln-${Math.random().toString(36).slice(2, 8)}`,
			sceneId: prev ? prev.sceneId : 1,
			role: prev ? 'escalation' : 'hook',
			speaker: prev ? prev.speaker : speakerOptions[0]?.value || 'narrator',
			delivery: 'normal',
			text: '',
			onScreenText: '',
			directionNote: '',
			speed: 1.14,
			pauseAfterSec: 0.24
		};
		const next = [...doc.narration.lines];
		if (afterIndex === undefined) next.push(newLine);
		else next.splice(afterIndex + 1, 0, newLine);
		doc.narration.lines = next;
		onDirty();
	}

	function moveLine(index: number, delta: -1 | 1) {
		const targetIdx = index + delta;
		if (targetIdx < 0 || targetIdx >= doc.narration.lines.length) return;
		const next = [...doc.narration.lines];
		const [item] = next.splice(index, 1);
		next.splice(targetIdx, 0, item);
		doc.narration.lines = next;
		onDirty();
	}

	function removeLine(index: number) {
		doc.narration.lines = doc.narration.lines.filter((_, i) => i !== index);
		onDirty();
	}

	function updateLine(index: number, patch: Partial<NarrationLine>) {
		const next = [...doc.narration.lines];
		next[index] = { ...next[index], ...patch };
		doc.narration.lines = next;
		onDirty();
	}
</script>

<div class="flex flex-col gap-6">
	<!-- AI Toolbar (shown once script exists so empty state has ONE clear primary CTA) -->
	{#if doc.narration.lines.length > 0}
		<Card.Root>
			<Card.Content class="flex flex-col gap-3 p-4">
				<div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
					<div class="flex flex-1 flex-wrap items-end gap-3">
						<div class="w-full min-w-[230px] sm:w-[270px]">
							<Label for="narr-model" class="mb-1.5 block text-xs">AI Model / Combo</Label>
							<Select
								id="narr-model"
								bind:value={selectedModel}
								options={modelOptions}
								disabled={!gatewayReady || isBusy}
								ariaLabel="Model for narration generation"
							/>
						</div>

						<Button
							variant="default"
							size="sm"
							disabled={!gatewayReady || isBusy}
							onclick={() => onGenerate('full', extraPrompt.trim() || undefined)}
						>
							{#if generatingScope === 'full'}
								<Spinner class="size-3.5" />
								Writing script…
							{:else}
								<Sparkles data-icon="inline-start" aria-hidden="true" />
								Regenerate Script
							{/if}
						</Button>
					</div>

					<div class="flex flex-wrap items-center gap-2">
						<Button
							variant={doc.narration.locked ? 'secondary' : 'outline'}
							size="sm"
							onclick={onToggleLock}
						>
							{#if doc.narration.locked}
								<Lock data-icon="inline-start" aria-hidden="true" class="text-success" />
								Script Ready (Unlock)
							{:else}
								<LockOpen data-icon="inline-start" aria-hidden="true" />
								Mark Script Ready
							{/if}
						</Button>
						<Button variant="secondary" size="sm" onclick={onNextStep}>
							AV Blueprint
							<ArrowRight data-icon="inline-end" aria-hidden="true" />
						</Button>
					</div>
				</div>

				<div class="flex flex-col gap-1.5 border-t border-border/60 pt-3 sm:flex-row sm:items-center">
					<Label for="narr-extra-prompt" class="shrink-0 text-xs text-muted-foreground">
						Extra prompt
					</Label>
					<Input
						id="narr-extra-prompt"
						bind:value={extraPrompt}
						disabled={!gatewayReady || isBusy}
						placeholder='Optional: "make it longer", "more serious", "faster hook", "less sarcastic"…'
						class="h-8 flex-1 text-xs"
						onkeydown={(e) => {
							if (e.key === 'Enter' && gatewayReady && !isBusy) {
								e.preventDefault();
								onGenerate('full', extraPrompt.trim() || undefined);
							}
						}}
					/>
				</div>
			</Card.Content>
		</Card.Root>
	{/if}

	{#if isStale}
		<Alert variant="warning" class="text-xs">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<span>
					<strong>Out of sync:</strong> Concept & Facts changed since this script was generated. Your draft is intact — regenerate with AI or keep it as-is.
				</span>
				<div class="flex shrink-0 flex-wrap items-center gap-2">
					{#if onKeepAsIs}
						<Button variant="outline" size="sm" class="h-7 text-xs" onclick={onKeepAsIs}>
							<Check data-icon="inline-start" aria-hidden="true" />
							Keep Current Script
						</Button>
					{/if}
					<Button
						variant="default"
						size="sm"
						class="h-7 text-xs"
						disabled={!gatewayReady || isBusy}
						onclick={() => onGenerate('full', extraPrompt.trim() || undefined)}
					>
						<Sparkles data-icon="inline-start" aria-hidden="true" />
						Regenerate
					</Button>
				</div>
			</div>
		</Alert>
	{/if}

	{#if genMessage}
		<Alert
			variant={genMessage.ok ? 'success' : 'destructive'}
			class="text-xs"
			dismissible
			ondismiss={onDismissMessage}
		>
			{genMessage.text}
		</Alert>
	{/if}

	<!-- Metrics Strip -->
	<div class="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-3 lg:grid-cols-6">
		<div class="bg-card px-4 py-3">
			<p class="text-[11px] font-medium text-muted-foreground">Total Words</p>
			<p class="mt-0.5 text-lg font-bold tabular-nums text-foreground">{metrics.totalWords}</p>
		</div>
		<div class="bg-card px-4 py-3">
			<p class="text-[11px] font-medium text-muted-foreground">Est. Runtime</p>
			<p
				class={cn(
					'mt-0.5 text-lg font-bold tabular-nums',
					Math.abs(runtimeDelta) > 10 ? 'text-warning' : 'text-foreground'
				)}
			>
				{metrics.estimatedDurationSec}s
				<span class="text-xs font-normal text-muted-foreground">/ {target}s</span>
			</p>
		</div>
		<div class="bg-card px-4 py-3">
			<p class="text-[11px] font-medium text-muted-foreground">Speaking Pace</p>
			<p class="mt-0.5 text-lg font-bold tabular-nums text-foreground">{metrics.effectiveWpm} <span class="text-xs font-normal text-muted-foreground">WPM</span></p>
		</div>
		<div class="bg-card px-4 py-3">
			<p class="text-[11px] font-medium text-muted-foreground">Hook Words</p>
			<p class={cn('mt-0.5 text-lg font-bold tabular-nums', metrics.hookWordCount > 12 ? 'text-warning' : 'text-foreground')}>
				{metrics.hookWordCount} <span class="text-xs font-normal text-muted-foreground">/ 12</span>
			</p>
		</div>
		<div class="bg-card px-4 py-3">
			<p class="text-[11px] font-medium text-muted-foreground">Avg Scene</p>
			<p class={cn('mt-0.5 text-lg font-bold tabular-nums', metrics.avgSceneSec > 7 ? 'text-warning' : 'text-foreground')}>
				{metrics.avgSceneSec}s <span class="text-xs font-normal text-muted-foreground">({metrics.sceneCount})</span>
			</p>
		</div>
		<div class="bg-card px-4 py-3">
			<p class="text-[11px] font-medium text-muted-foreground">OST Coverage</p>
			<p class="mt-0.5 text-lg font-bold tabular-nums text-foreground">{metrics.ostCoveragePct}%</p>
		</div>
	</div>

	<!-- Anti-Slop & Retention Lint Panel -->
	{#if lintIssues.length > 0}
		<Card.Root>
			<button
				type="button"
				onclick={() => (showLint = !showLint)}
				class="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs font-medium hover:bg-muted/30"
			>
				<div class="flex flex-wrap items-center gap-2">
					<span class="text-foreground">Live Script Quality & Anti-Slop Checks</span>
					{#if errCount > 0}
						<Badge variant="destructive">{errCount} error{errCount === 1 ? '' : 's'}</Badge>
					{/if}
					{#if warnCount > 0}
						<Badge variant="warning">{warnCount} warning{warnCount === 1 ? '' : 's'}</Badge>
					{/if}
					{#if errCount === 0 && warnCount === 0}
						<Badge variant="success">Clean</Badge>
					{/if}
				</div>
				<span class="text-muted-foreground">{showLint ? 'Hide' : 'Show'} ({lintIssues.length})</span>
			</button>
			{#if showLint}
				<div class="border-t border-border px-4 py-3">
					<ul class="flex flex-col gap-2 text-xs">
						{#each lintIssues as issue (issue.id)}
							<li class="flex items-start gap-2">
								{#if issue.severity === 'error'}
									<CircleAlert aria-hidden="true" class="mt-0.5 size-3.5 shrink-0 text-destructive" />
								{:else if issue.severity === 'warning'}
									<AlertTriangle aria-hidden="true" class="mt-0.5 size-3.5 shrink-0 text-warning" />
								{:else}
									<Info aria-hidden="true" class="mt-0.5 size-3.5 shrink-0 text-info" />
								{/if}
								<span class="text-muted-foreground">
									<span class="mr-1.5 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] uppercase text-foreground">{issue.category}</span>
									{issue.message}
								</span>
							</li>
						{/each}
					</ul>
				</div>
			{/if}
		</Card.Root>
	{/if}

	<!-- Hook Lab -->
	{#if doc.narration.hookVariants.length > 0 || doc.narration.lines.length > 0}
		<section aria-labelledby="hook-lab-heading" class="flex flex-col gap-3">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div>
					<h2 id="hook-lab-heading" class="text-sm font-semibold text-foreground">
						Hook Lab (0–3s Opening Options)
					</h2>
					<p class="text-xs text-muted-foreground">
						Full script generation creates 3 distinct hooks and applies the first one verbatim to Line 1.
					</p>
				</div>
				<Button
					variant="outline"
					size="sm"
					disabled={!gatewayReady || isBusy}
					onclick={() => onGenerate('hooks', extraPrompt.trim() || undefined)}
				>
					{#if generatingScope === 'hooks'}
						<Spinner class="size-3.5" />
						Generating…
					{:else}
						<Wand2 data-icon="inline-start" aria-hidden="true" />
						{doc.narration.hookVariants.length > 0 ? 'Generate 1 more' : 'Generate 3 Hooks'}
					{/if}
				</Button>
			</div>
			{#if doc.narration.hookVariants.length > 0}
				<div class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
					{#each doc.narration.hookVariants as variant (variant.id)}
						{@const isApplied = isHookMatchingLine1(variant)}
						{@const wc = countWords(variant.spoken)}
						<div
							class={cn(
								'flex flex-col justify-between gap-3 rounded-xl border bg-card p-4 transition-colors',
								isApplied ? 'border-primary/60 ring-1 ring-primary/25' : 'border-border'
							)}
						>
							<div class="flex flex-col gap-2">
								<div class="flex items-center justify-between gap-2">
									<div class="flex items-center gap-1.5">
										<Badge variant="outline">{HOOK_FORMULA_LABELS[variant.formula] || variant.formula}</Badge>
										<Badge variant={wc > 12 ? 'warning' : 'muted'} class="tabular-nums">{wc}w</Badge>
									</div>
									<div class="flex items-center gap-1">
										{#if isApplied}
											<span class="inline-flex items-center gap-1 text-[11px] font-medium text-primary">
												<Check aria-hidden="true" class="size-3" /> Line 1
											</span>
										{/if}
										<Button
											variant="ghost"
											size="icon-sm"
											onclick={() => removeHook(variant.id)}
											aria-label="Remove hook variant"
										>
											<Trash2 aria-hidden="true" class="size-3 text-muted-foreground" />
										</Button>
									</div>
								</div>
								<p class="text-sm font-medium leading-snug text-foreground">“{variant.spoken}”</p>
								{#if variant.onScreenText}
									<p class="text-xs text-muted-foreground">
										<span class="font-medium text-foreground">OST:</span> {variant.onScreenText}
									</p>
								{/if}
								{#if variant.frameZeroVisual}
									<p class="text-xs text-muted-foreground">
										<span class="font-medium text-foreground">Frame 0:</span> {variant.frameZeroVisual}
									</p>
								{/if}
							</div>
							<div class="flex justify-end">
								<Button
									variant={isApplied ? 'secondary' : 'outline'}
									size="sm"
									disabled={isApplied}
									onclick={() => promoteHook(variant)}
								>
									{isApplied ? 'Applied' : 'Use as Line 1'}
								</Button>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</section>
	{/if}

	<!-- Line-by-Line Script Editor -->
	<section aria-labelledby="script-lines-heading" class="flex flex-col gap-3">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div>
				<h2 id="script-lines-heading" class="text-sm font-semibold text-foreground">
					Line-by-Line Narration Script ({doc.narration.lines.length})
				</h2>
				<p class="text-xs text-muted-foreground">
					Timecodes auto-calculate from real Kokoro ONNX WPM × speed + pause-after.
				</p>
			</div>
			<Button variant="outline" size="sm" onclick={() => addLine()}>
				<Plus data-icon="inline-start" aria-hidden="true" />
				Add Line
			</Button>
		</div>

		{#if doc.narration.lines.length === 0}
			<Card.Root class="border-dashed">
				<Card.Content class="flex flex-col items-center gap-4 py-10 text-center">
					<div>
						<p class="text-sm font-medium text-foreground">No narration lines yet</p>
						<p class="mt-1 max-w-md text-xs text-muted-foreground">
							Generates 3 hook options (with the first applied to Line 1), timed narration lines, muted-first captions, and fact-check notes using <span class="font-mono">narration-free</span>.
						</p>
					</div>
					<div class="flex w-full max-w-md flex-wrap items-center justify-center gap-2">
						<div class="min-w-[230px] flex-1 text-left">
							<Select
								bind:value={selectedModel}
								options={modelOptions}
								disabled={!gatewayReady || isBusy}
								ariaLabel="Model for narration generation"
							/>
						</div>
						<Button variant="default" size="sm" disabled={!gatewayReady || isBusy} onclick={() => onGenerate('full', extraPrompt.trim() || undefined)}>
							{#if generatingScope === 'full'}
								<Spinner class="size-3.5" />
								Writing script…
							{:else}
								<Sparkles data-icon="inline-start" aria-hidden="true" />
								Generate Script
							{/if}
						</Button>
					</div>
					<Button variant="ghost" size="sm" onclick={() => addLine()}>
						Or write lines manually
					</Button>
				</Card.Content>
			</Card.Root>
		{:else}
			<div class="flex flex-col gap-3">
				{#each doc.narration.lines as line, i (line.id)}
					{@const timing = metrics.lineTimings[i]}
					{@const lineErrors = lintIssues.filter((x) => x.lineId === line.id && x.severity === 'error')}
					{@const lineWarns = lintIssues.filter((x) => x.lineId === line.id && x.severity === 'warning')}
					<Card.Root
						class={cn(
							'overflow-hidden',
							lineErrors.length > 0 && 'border-destructive/50',
							lineErrors.length === 0 && lineWarns.length > 0 && 'border-warning/40'
						)}
					>
						<div class="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/25 px-3 py-2">
							<div class="flex flex-wrap items-center gap-2 text-xs">
								<span class="font-mono text-[11px] font-semibold text-foreground tabular-nums">
									#{String(i + 1).padStart(2, '0')}
								</span>
								{#if timing}
									<span class="rounded bg-background px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
										{formatSec(timing.startSec)} → {formatSec(timing.endSec)}
									</span>
								{/if}
								<label class="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
									Scene
									<input
										type="number"
										min="1"
										max="20"
										value={line.sceneId}
										oninput={(e) => updateLine(i, { sceneId: Math.max(1, Number((e.currentTarget as HTMLInputElement).value) || 1) })}
										class="h-6 w-12 rounded border border-input bg-background px-1.5 text-center font-mono text-[11px] text-foreground tabular-nums"
									/>
								</label>
								<div class="w-[116px]">
									<Select
										value={line.role}
										options={roleOptions}
										ariaLabel="Beat role"
										onchange={(v) => updateLine(i, { role: v as BeatRole })}
									/>
								</div>
								<div class="w-[130px]">
									<Select
										value={line.speaker}
										options={speakerOptions}
										ariaLabel="Speaker"
										onchange={(v) => updateLine(i, { speaker: v })}
									/>
								</div>
								<div class="w-[110px]">
									<Select
										value={line.delivery}
										options={deliveryOptions}
										ariaLabel="Delivery"
										onchange={(v) => updateLine(i, { delivery: v as VoiceDelivery })}
									/>
								</div>
							</div>

							<div class="flex items-center gap-1">
								<span class="mr-1 font-mono text-[11px] tabular-nums text-muted-foreground">
									{countWords(line.text)}w
								</span>
								<Button variant="ghost" size="icon-sm" disabled={i === 0} onclick={() => moveLine(i, -1)} aria-label="Move line up">
									<ArrowUp aria-hidden="true" class="size-3.5" />
								</Button>
								<Button variant="ghost" size="icon-sm" disabled={i === doc.narration.lines.length - 1} onclick={() => moveLine(i, 1)} aria-label="Move line down">
									<ArrowDown aria-hidden="true" class="size-3.5" />
								</Button>
								<Button variant="ghost" size="icon-sm" onclick={() => addLine(i)} aria-label="Insert line below" title="Insert line below">
									<Plus aria-hidden="true" class="size-3.5" />
								</Button>
								<Button variant="ghost" size="icon-sm" onclick={() => removeLine(i)} aria-label="Delete line" title="Delete line">
									<Trash2 aria-hidden="true" class="size-3.5 text-muted-foreground hover:text-destructive" />
								</Button>
							</div>
						</div>

						<Card.Content class="flex flex-col gap-3 p-3.5">
							<Textarea
								aria-label="Spoken text for line {i + 1}"
								rows={2}
								value={line.text}
								oninput={(e) => updateLine(i, { text: (e.currentTarget as HTMLTextAreaElement).value })}
								placeholder="Exact spoken narration line..."
								class="text-sm leading-relaxed"
							/>

							<div class="grid grid-cols-1 gap-3 md:grid-cols-12">
								<div class="md:col-span-4">
									<Label class="mb-1 block text-[11px] text-muted-foreground">On-Screen Text (muted-first OST)</Label>
									<Input
										value={line.onScreenText}
										oninput={(e) => updateLine(i, { onScreenText: (e.currentTarget as HTMLInputElement).value })}
										placeholder="3–7 punchy words"
										class="h-8 text-xs"
									/>
								</div>
								<div class="md:col-span-4">
									<Label class="mb-1 block text-[11px] text-muted-foreground">Delivery / Visual Direction</Label>
									<Input
										value={line.directionNote}
										oninput={(e) => updateLine(i, { directionNote: (e.currentTarget as HTMLInputElement).value })}
										placeholder="Emphasis, beat, visual action..."
										class="h-8 text-xs"
									/>
								</div>
								<div class="md:col-span-2">
									<Label class="mb-1 block text-[11px] text-muted-foreground">Speed (×)</Label>
									<Input
										type="number"
										step="0.02"
										min="0.75"
										max="1.45"
										value={String(line.speed)}
										oninput={(e) => updateLine(i, { speed: Math.max(0.75, Math.min(1.45, Number((e.currentTarget as HTMLInputElement).value) || 1.14)) })}
										class="h-8 font-mono text-xs tabular-nums"
									/>
								</div>
								<div class="md:col-span-2">
									<Label class="mb-1 block text-[11px] text-muted-foreground">Pause After (s)</Label>
									<Input
										type="number"
										step="0.02"
										min="0"
										max="2.5"
										value={String(line.pauseAfterSec)}
										oninput={(e) => updateLine(i, { pauseAfterSec: Math.max(0, Math.min(2.5, Number((e.currentTarget as HTMLInputElement).value) || 0.24)) })}
										class="h-8 font-mono text-xs tabular-nums"
									/>
								</div>
							</div>
						</Card.Content>
					</Card.Root>
				{/each}
			</div>
		{/if}
	</section>

	<!-- Ending / Loop / Interactive Choices + Fact Checks -->
	<div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
		<Card.Root class="lg:col-span-7">
			<Card.Header class="flex-row flex-wrap items-start justify-between gap-2 pb-3">
				<div>
					<Card.Title class="text-sm">Ending, Loop & Viewer Action</Card.Title>
					<Card.Description class="mt-0.5 text-xs">
						{doc.brief.format === 'serialized_interactive'
							? 'Rewrites the final lines with two equally chaotic A/B viewer choices.'
							: 'Rewrites the final 1–3 lines so the ending loops seamlessly back to Line 1.'}
					</Card.Description>
				</div>
				{#if doc.narration.lines.length > 0}
					<Button
						variant="outline"
						size="sm"
						disabled={!gatewayReady || isBusy}
						onclick={() => onGenerate('ending', extraPrompt.trim() || undefined)}
					>
						{#if generatingScope === 'ending'}
							<Spinner class="size-3.5" />
							Rewriting…
						{:else}
							<Wand2 data-icon="inline-start" aria-hidden="true" />
							Rewrite Ending
						{/if}
					</Button>
				{/if}
			</Card.Header>
			<Card.Content class="flex flex-col gap-3">
				<div class="flex flex-col gap-1.5">
					<Label class="text-xs">Loop-Back / Cliffhanger Design Note</Label>
					<Input
						bind:value={doc.narration.loopNote}
						oninput={onDirty}
						placeholder="How the final beat connects back to frame 0 or tees up Part 2..."
					/>
				</div>
				<div class="flex flex-col gap-1.5">
					<Label class="text-xs">CTA Line (~2s)</Label>
					<Input
						bind:value={doc.narration.ctaLine}
						oninput={onDirty}
						placeholder="e.g. Comment A or B — top vote decides Part 2"
					/>
				</div>
				{#if doc.brief.format === 'serialized_interactive'}
					<div class="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
						<div class="flex flex-col gap-1.5">
							<Label class="text-xs">Choice A (Disastrous / Funny)</Label>
							<Input
								value={doc.narration.choices?.A || ''}
								oninput={(e) => {
									doc.narration.choices = {
										A: (e.currentTarget as HTMLInputElement).value,
										B: doc.narration.choices?.B || ''
									};
									onDirty();
								}}
								placeholder="Option A..."
							/>
						</div>
						<div class="flex flex-col gap-1.5">
							<Label class="text-xs">Choice B (Disastrous / Funny)</Label>
							<Input
								value={doc.narration.choices?.B || ''}
								oninput={(e) => {
									doc.narration.choices = {
										A: doc.narration.choices?.A || '',
										B: (e.currentTarget as HTMLInputElement).value
									};
									onDirty();
								}}
								placeholder="Option B..."
							/>
						</div>
					</div>
				{/if}
			</Card.Content>
		</Card.Root>

		<Card.Root class="lg:col-span-5">
			<Card.Header class="pb-3">
				<div class="flex items-center gap-2">
					<ShieldCheck aria-hidden="true" class="size-4 text-primary" />
					<Card.Title class="text-sm">Claim Fact-Check Notes</Card.Title>
				</div>
			</Card.Header>
			<Card.Content>
				{#if doc.narration.factChecks.length === 0}
					<p class="text-xs text-muted-foreground">
						Generated scripts list claims here so you can spot anything needing verification before recording audio.
					</p>
				{:else}
					<ul class="flex flex-col gap-2.5 text-xs">
						{#each doc.narration.factChecks as fc, idx (idx)}
							<li class="rounded-lg border border-border/70 bg-muted/25 p-2.5">
								<div class="flex items-center justify-between gap-2">
									<span class="font-medium text-foreground">{fc.claim}</span>
									<Badge
										variant={fc.status === 'verified' ? 'success' : fc.status === 'caution' ? 'destructive' : 'warning'}
									>
										{fc.status === 'needs_check' ? 'check' : fc.status}
									</Badge>
								</div>
								{#if fc.note}
									<p class="mt-1 text-muted-foreground">{fc.note}</p>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</Card.Content>
		</Card.Root>
	</div>

	{#if doc.narration.skillsUsed.length > 0 || doc.narration.modelUsed}
		<div class="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
			{#if doc.narration.modelUsed}
				<span class="font-mono">Model: {doc.narration.modelUsed}</span>
			{/if}
			{#if doc.narration.skillsUsed.length > 0}
				<span>· Skills:</span>
				{#each doc.narration.skillsUsed as sk (sk)}
					<Badge variant="muted" class="font-mono text-[10px] font-normal">{sk}</Badge>
				{/each}
			{/if}
		</div>
	{/if}
</div>
