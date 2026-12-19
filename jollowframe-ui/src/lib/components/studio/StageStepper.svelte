<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Compass from '@lucide/svelte/icons/compass';
	import FileText from '@lucide/svelte/icons/file-text';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import AudioWaveform from '@lucide/svelte/icons/audio-waveform';
	import Clapperboard from '@lucide/svelte/icons/clapperboard';
	import Upload from '@lucide/svelte/icons/upload';
	import { cn } from '$lib/utils';

	export type StudioStepId = 'concept' | 'narration' | 'blueprint' | 'audio' | 'publish';

	let {
		activeStep = 'narration',
		hasSources = false,
		conceptLocked = false,
		hasScript = false,
		scriptLocked = false,
		scriptStale = false,
		hasBlueprint = false,
		blueprintLocked = false,
		blueprintStale = false,
		hasAudio = false,
		audioStale = false,
		hasVideo = false,
		isShipped = false,
		onSelectStep
	}: {
		activeStep: StudioStepId;
		hasSources?: boolean;
		conceptLocked?: boolean;
		hasScript?: boolean;
		scriptLocked?: boolean;
		scriptStale?: boolean;
		hasBlueprint?: boolean;
		blueprintLocked?: boolean;
		blueprintStale?: boolean;
		hasAudio?: boolean;
		audioStale?: boolean;
		hasVideo?: boolean;
		isShipped?: boolean;
		onSelectStep: (step: StudioStepId) => void;
	} = $props();

	let steps = $derived([
		{
			id: 'concept',
			num: '1',
			label: 'Concept & Facts',
			kind: 'tab' as const,
			done: hasSources || conceptLocked,
			locked: conceptLocked,
			stale: false,
			icon: Compass
		},
		{
			id: 'narration',
			num: '2',
			label: 'Script & Narration',
			kind: 'tab' as const,
			done: hasScript,
			locked: scriptLocked && !scriptStale,
			stale: scriptStale,
			icon: FileText
		},
		{
			id: 'blueprint',
			num: '3',
			label: 'AV Blueprint',
			kind: 'tab' as const,
			done: hasBlueprint,
			locked: blueprintLocked && !blueprintStale,
			stale: blueprintStale,
			icon: SlidersHorizontal
		},
		{
			id: 'audio',
			num: '4',
			label: 'Audio',
			kind: 'tab' as const,
			done: hasAudio,
			locked: hasAudio && !audioStale,
			stale: audioStale,
			icon: AudioWaveform
		},
		{
			id: 'video',
			num: '5',
			label: 'Video',
			sub: hasVideo ? 'Rendered' : 'Soon',
			kind: 'disabled' as const,
			done: hasVideo,
			locked: false,
			stale: false,
			icon: Clapperboard
		},
		{
			id: 'publish',
			num: '6',
			label: 'Publish',
			kind: 'tab' as const,
			done: isShipped,
			locked: isShipped,
			stale: false,
			icon: Upload
		}
	]);
</script>

<nav
	aria-label="Production pipeline stages"
	class="overflow-x-auto rounded-xl border border-border bg-card p-1.5"
>
	<ol class="flex min-w-max items-center gap-1">
		{#each steps as step (step.id)}
			{@const Icon = step.icon}
			{@const isActive = step.kind === 'tab' && activeStep === step.id}
			<li class="flex-1">
				{#if step.kind === 'tab'}
					<button
						type="button"
						onclick={() => onSelectStep(step.id as StudioStepId)}
						aria-current={isActive ? 'step' : undefined}
						class={cn(
							'flex h-9 w-full items-center gap-1.5 rounded-lg px-2.5 text-left text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
							isActive
								? 'bg-primary/15 text-foreground ring-1 ring-inset ring-primary/40'
								: 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
						)}
					>
						<span
							class={cn(
								'inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold tabular-nums',
								step.stale
									? 'bg-warning/20 text-warning'
									: step.locked || step.done
										? step.locked
											? 'bg-success/20 text-success'
											: 'bg-primary/20 text-primary'
										: isActive
											? 'bg-primary text-primary-foreground'
											: 'bg-muted text-muted-foreground'
							)}
							title={step.stale ? 'Out of sync with an earlier step' : undefined}
						>
							{#if step.stale}
								<AlertTriangle aria-hidden="true" class="size-3" />
							{:else if step.locked || step.done}
								<Check aria-hidden="true" class="size-3" />
							{:else}
								{step.num}
							{/if}
						</span>
						<Icon aria-hidden="true" class="size-3.5 shrink-0 opacity-80" />
						<span>{step.label}</span>
					</button>
				{:else}
					<div
						class="flex h-9 w-full items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap text-muted-foreground/55"
						title="{step.label} automation is planned in the next milestone"
					>
						<span
							class={cn(
								'inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold tabular-nums',
								step.done ? 'bg-success/20 text-success' : 'bg-muted/70 text-muted-foreground/60'
							)}
						>
							{#if step.done}
								<Check aria-hidden="true" class="size-3" />
							{:else}
								{step.num}
							{/if}
						</span>
						<Icon aria-hidden="true" class="size-3.5 shrink-0 opacity-60" />
						<span>{step.label}</span>
						{#if step.sub}
							<span class="hidden rounded bg-muted/70 px-1.5 py-0.5 text-[10px] font-normal xl:inline">{step.sub}</span>
						{/if}
					</div>
				{/if}
			</li>
		{/each}
	</ol>
</nav>
