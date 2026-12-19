<script lang="ts">
	import { Alert } from '$lib/components/ui/alert';
	import { Download, Play, Zap, Layers } from '@lucide/svelte/icons';
	import type { AudioStatusPayload } from '$lib/types/production';
	import { useStudio } from '$lib/studio.svelte';

	let {
		bind: doc,
		audioStatus,
		generateMessage,
		rendering,
		onDismissMessage,
		onGeneratePreview,
		onRenderVideo,
		onDirty
	}: {
		bind: doc;
		audioStatus: AudioStatusPayload | null;
		generateMessage?: { ok: boolean; text: string } | null;
		rendering?: boolean;
		onDismissMessage?: () => void;
		onGeneratePreview?: () => void;
		onRenderVideo?: () => void;
		onDirty?: () => void;
	} = $props();

	const studio = useStudio();
	const metrics = $derived(
		doc?.narration?.lines ? computeScriptMetrics(doc.narration.lines) : null
	);
	const totalDuration = $derived(
		audioStatus?.timeline?.totalDurationSec || metrics?.estimatedDurationSec || 0
	);

	function handleRenderPreview() {
		onDirty?.();
		onRenderVideo?.();
	}

	$effect(() => {
		if (generateMessage?.ok && onDismissMessage) {
			const timer = setTimeout(onDismissMessage, 5000);
			return () => clearTimeout(timer);
		}
	});
</script>

<div class="flex flex-col gap-5">
	<!-- Quick Stats Header -->
	<div class="flex items-center justify-between rounded-xl border border-border bg-card p-4">
		<div class="flex flex-col gap-1">
			<h2 class="text-lg font-semibold">
				{doc?.brief?.title || 'Video Preview'}
			</h2>
			<p class="text-xs text-muted-foreground">
				{audioStatus?.timeline?.totalDurationSec
					? `${audioStatus.timeline.totalDurationSec.toFixed(1)}s master assembly`
					: metrics?.estimatedDurationSec
						? `${metrics.estimatedDurationSec.toFixed(1)}s estimated duration`
						: ''}
			</p>
		</div>
		<div class="flex gap-2">
			@if (audioStatus?.hasAudio && totalDuration > 0) {
				@const progress = Math.min(100, (audioStatus.audioEngine.lineCount || 0) / Math.max(audioStatus.timeline?.clips.length || 0, 1) * 100);
				<div class="flex items-center gap-2 text-xs">
					<span class="text-muted-foreground">{audioStatus.timeline?.clips.length || 0} clips</span>
					<span class="text-muted-foreground">·</span>
					<span class="text-muted-foreground">{audioStatus.audioEngine.lineCount || 0} lines</span>
					<span class="text-muted-foreground">·</span>
					<span class="text-muted-foreground">{totalDuration.toFixed(1)}s</span>
				</div>
			}
		</div>
	</div>

	@if (generateMessage) {
		<Alert
			variant={generateMessage.ok ? 'success' : 'destructive'}
			class="text-xs"
			ondismiss={onDismissMessage}
		>
			{generateMessage.text}
		</Alert>
	}

	@if (!audioStatus?.hasAudio) {
		<Alert variant="warning" class="text-xs">
			No audio timeline found yet. Run the Audio tab to generate narration clips and assemble the master timeline before rendering the video.
		</Alert>
	} @else if (totalDuration === 0) {
		<Alert variant="warning" class="text-xs">
			Unable to determine video duration. Check the Audio tab status for issues.
		</Alert>
	}

	<!-- Action Buttons -->
	<div class="flex flex-col gap-3 @md:flex-row">
		<button
			onclick={handleRenderPreview}
			disabled={!audioStatus?.hasAudio || rendering}
			class="flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
		>
			{#if rendering}
				<span class="animate-pulse">Rendering...</span>
			{:else}
				<Zap size={16} aria-hidden="true" />
				Generate Preview HTML
			{/if}
		</button>

		<button
			onclick={onGeneratePreview}
			disabled={rendering}
			class="flex items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
		>
			<Play size={16} aria-hidden="true" />
			Preview from last render
		</button>
	</div>

	<!-- Timeline Preview -->
	@if (audioStatus?.timeline) {
		<div class="rounded-xl border border-border bg-card p-4">
			<h3 class="text-sm font-semibold mb-3 flex items-center gap-2">
				<Layers size={14} aria-hidden="true" />
				Timeline Overview
			</h3>
			<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
				<div>
					<p class="text-muted-foreground mb-1">Duration</p>
					<p class="font-mono font-medium">
						{totalDuration.toFixed(2)}s
					</p>
				</div>
				<div>
					<p class="text-muted-foreground mb-1">Scenes</p>
					<p class="font-mono font-medium">
						{audioStatus.timeline.sceneCuts
							? Object.keys(audioStatus.timeline.sceneCuts).length
							: 0}
					</p>
				</div>
				<div>
					<p class="text-muted-foreground mb-1">SFX Cues</p>
					<p class="font-mono font-medium">
						{audioStatus.timeline.sfx?.length || 0}
					</p>
				</div>
				<div>
					<p class="text-muted-foreground mb-1">Version</p>
					<p class="font-mono font-medium">
						{audioStatus.timeline.version}
					</p>
				</div>
			</div>

			@if (audioStatus.timeline.silenceDrop) {
				<div class="mt-4 rounded-lg border border-warning/30 bg-warning/5 p-3">
					<p class="text-xs">
						⚠️ Silence drop at {audioStatus.timeline.silenceDrop.startSec.toFixed(1)}s–
						{audioStatus.timeline.silenceDrop.endSec.toFixed(1)}s (duck to {audioStatus.timeline.silenceDrop.duckToVolume}dB)
					</p>
				</div>
			}
		</div>
	}

	<!-- Instructions -->
	<div class="rounded-xl border border-border bg-card p-4">
		<h3 class="text-sm font-semibold mb-2">Rendering Guide</h3>
		<ul class="text-xs text-muted-foreground space-y-1 list-disc list-inside">
			<li>
				Generate the audio master timeline in the <strong>Audio Tab</strong> first
			</li>
			<li>
				Click <strong>"Generate Preview HTML"</strong> to create a dynamic
				GiveMotion HTML preview locked to the timeline
			</li>
			<li>
				Test scene transitions, captions, and pacing with the HTML preview
			</li>
			<li>
				Once approved, export the final MP4 or continue to <strong>Publish</strong> in Stage 6
			</li>
		</ul>
	</div>
</div>
