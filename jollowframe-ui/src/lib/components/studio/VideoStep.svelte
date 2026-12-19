<script lang="ts">
	import Play from '@lucide/svelte/icons/play';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Layers from '@lucide/svelte/icons/layers';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import { Alert } from '$lib/components/ui/alert';
	import { Button } from '$lib/components/ui/button';
	import { Spinner } from '$lib/components/ui/spinner';
	import { computeScriptMetrics } from '$lib/production-utils';
	import type { AudioStatusPayload, ProductionDocument } from '$lib/types/production';

	let {
		doc = $bindable(),
		audioStatus = null,
		generateMessage = null,
		rendering = false,
		previewUrl = null,
		onDismissMessage,
		onGeneratePreview,
		onRenderVideo,
		onDirty
	}: {
		doc: ProductionDocument;
		audioStatus: AudioStatusPayload | null;
		generateMessage?: { ok: boolean; text: string } | null;
		rendering?: boolean;
		previewUrl?: string | null;
		onDismissMessage?: () => void;
		onGeneratePreview?: () => void;
		onRenderVideo?: () => void;
		onDirty?: () => void;
	} = $props();

	const metrics = $derived(
		doc?.narration?.lines ? computeScriptMetrics(doc.narration.lines, doc.narration.outroHoldSec) : null
	);
	const totalDuration = $derived(
		audioStatus?.timeline?.totalDurationSec || metrics?.estimatedDurationSec || 0
	);
	const sceneCount = $derived(doc?.avBlueprint?.visual?.scenes?.length || 0);
	const canRender = $derived(Boolean(audioStatus?.hasAudio) && totalDuration > 0 && sceneCount > 0);

	function handleRenderPreview() {
		onDirty?.();
		onRenderVideo?.();
	}
</script>

<div class="flex flex-col gap-5">
	<!-- Header -->
	<div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
		<div class="flex flex-col gap-1">
			<h2 class="text-lg font-semibold">{doc?.brief?.title || 'Video Preview'}</h2>
			<p class="text-xs text-muted-foreground">
				{audioStatus?.timeline?.totalDurationSec
					? `${audioStatus.timeline.totalDurationSec.toFixed(1)}s master assembly`
					: metrics?.estimatedDurationSec
						? `${metrics.estimatedDurationSec.toFixed(1)}s estimated duration`
						: 'No timeline yet'}
			</p>
		</div>
		<div class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
			{#if audioStatus?.hasAudio && totalDuration > 0}
				<span>{audioStatus.timeline?.clips.length || 0} clips</span>
				<span>·</span>
				<span>{Object.keys(audioStatus.lines || {}).length} lines</span>
				<span>·</span>
				<span>{totalDuration.toFixed(1)}s</span>
				<span>·</span>
			{/if}
			<span>{sceneCount} scenes</span>
		</div>
	</div>

	{#if generateMessage}
		<Alert
			variant={generateMessage.ok ? 'success' : 'destructive'}
			class="text-xs"
			ondismiss={onDismissMessage}
		>
			{generateMessage.text}
		</Alert>
	{/if}

	{#if !audioStatus?.hasAudio}
		<Alert variant="warning" class="text-xs">
			No audio timeline found yet. Run the Audio tab to synthesize narration clips and assemble the
			master timeline before generating the video preview.
		</Alert>
	{:else if sceneCount === 0}
		<Alert variant="warning" class="text-xs">
			No scenes found in the AV Blueprint. Add scenes in the AV Blueprint tab before rendering video.
		</Alert>
	{/if}

	<!-- Actions -->
	<div class="flex flex-wrap gap-2">
		<Button size="sm" disabled={!canRender || rendering} onclick={handleRenderPreview}>
			{#if rendering}
				<Spinner class="size-3.5" />
				Generating…
			{:else}
				<Sparkles data-icon="inline-start" aria-hidden="true" />
				Generate Preview HTML
			{/if}
		</Button>
		<Button
			variant="outline"
			size="sm"
			disabled={rendering}
			onclick={() => onGeneratePreview?.()}
		>
			<RefreshCw data-icon="inline-start" aria-hidden="true" />
			Load Last Preview
		</Button>
		{#if previewUrl}
			<Button variant="outline" size="sm" href={previewUrl} target="_blank" rel="noopener">
				<ExternalLink data-icon="inline-start" aria-hidden="true" />
				Open Fullscreen
			</Button>
		{/if}
	</div>

	<!-- Live Preview -->
	{#if previewUrl}
		<div class="overflow-hidden rounded-xl border border-border bg-black">
			<div class="flex items-center justify-between border-b border-border bg-card px-3 py-2">
				<span class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
					<Play size={12} aria-hidden="true" />
					GiveMotion Preview · locked to timeline.json
				</span>
				<span class="font-mono text-[11px] text-muted-foreground">{previewUrl.split('?')[0]}</span>
			</div>
			<iframe
				src={previewUrl}
				title="GiveMotion video preview"
				class="aspect-[9/16] h-[70vh] w-full bg-black"
				sandbox="allow-scripts allow-same-origin"
			></iframe>
		</div>
	{:else}
		<div
			class="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-card/50 px-6 py-16 text-center"
		>
			<Layers size={28} class="text-muted-foreground/60" aria-hidden="true" />
			<p class="text-sm font-medium">No preview generated yet</p>
			<p class="max-w-md text-xs text-muted-foreground">
				Click <strong>Generate Preview HTML</strong> to build a GiveMotion-style preview that plays
				your assembled narration alongside scene choreography and burned-in captions.
			</p>
		</div>
	{/if}

	<!-- Timeline Overview -->
	{#if audioStatus?.timeline}
		<div class="rounded-xl border border-border bg-card p-4">
			<h3 class="mb-3 flex items-center gap-2 text-sm font-semibold">
				<Layers size={14} aria-hidden="true" />
				Timeline Overview
			</h3>
			<div class="grid grid-cols-1 gap-4 text-xs md:grid-cols-2 lg:grid-cols-4">
				<div>
					<p class="mb-1 text-muted-foreground">Duration</p>
					<p class="font-mono font-medium">{totalDuration.toFixed(2)}s</p>
				</div>
				<div>
					<p class="mb-1 text-muted-foreground">Scenes</p>
					<p class="font-mono font-medium">
						{audioStatus.timeline.sceneCuts
							? Object.keys(audioStatus.timeline.sceneCuts).length
							: sceneCount}
					</p>
				</div>
				<div>
					<p class="mb-1 text-muted-foreground">SFX Cues</p>
					<p class="font-mono font-medium">{audioStatus.timeline.sfx?.length || 0}</p>
				</div>
				<div>
					<p class="mb-1 text-muted-foreground">Version</p>
					<p class="font-mono font-medium">{audioStatus.timeline.version}</p>
				</div>
			</div>

			{#if audioStatus.timeline.silenceDrop}
				<div class="mt-4 rounded-lg border border-warning/30 bg-warning/5 p-3">
					<p class="text-xs">
						⚠️ Silence drop at {audioStatus.timeline.silenceDrop.startSec.toFixed(1)}s–
						{audioStatus.timeline.silenceDrop.endSec.toFixed(1)}s (duck to {audioStatus.timeline
							.silenceDrop.duckToVolume}dB)
					</p>
				</div>
			{/if}
		</div>
	{/if}
</div>
