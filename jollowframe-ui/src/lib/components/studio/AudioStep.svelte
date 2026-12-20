<script lang="ts">
	import Play from '@lucide/svelte/icons/play';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Layers from '@lucide/svelte/icons/layers';
	import Check from '@lucide/svelte/icons/check';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Volume2 from '@lucide/svelte/icons/volume-2';
	import Music from '@lucide/svelte/icons/music';
	import Lock from '@lucide/svelte/icons/lock';
	import LockOpen from '@lucide/svelte/icons/lock-open';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Select, type SelectOption } from '$lib/components/ui/select';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Spinner } from '$lib/components/ui/spinner';
	import { Alert } from '$lib/components/ui/alert';
	import RunKindBadge from './RunKindBadge.svelte';
	import { cn } from '$lib/utils';
	import { formatSec } from '$lib/production-utils';
	import type {
		AudioStatusPayload,
		ProductionDocument,
		TtsEngineId
	} from '$lib/types/production';

	let {
		doc = $bindable(),
		audioStatus = null,
		synthBusyLineId = null,
		synthBusyAll = false,
		assembling = false,
		audioMessage = null,
		isStale = false,
		onDismissMessage,
		onSynthAll,
		onSynthLine,
		onAssemble,
		onToggleLock,
		onNextStep,
		onDirty
	}: {
		doc: ProductionDocument;
		audioStatus: AudioStatusPayload | null;
		synthBusyLineId: string | null;
		synthBusyAll: boolean;
		assembling: boolean;
		audioMessage: { ok: boolean; text: string } | null;
		isStale?: boolean;
		onDismissMessage?: () => void;
		onSynthAll: (opts: { engineOverride?: TtsEngineId; forceAll?: boolean }) => void | Promise<void>;
		onSynthLine: (lineId: string, engineOverride?: TtsEngineId) => void | Promise<void>;
		onAssemble: (opts: { includeMusic: boolean; includeSfx: boolean }) => void | Promise<void>;
		onToggleLock?: () => void | Promise<void>;
		onNextStep?: () => void;
		onDirty: () => void;
	} = $props();

	let engineOverrideValue = $state('default');
	let includeMusic = $state(true);
	let includeSfx = $state(true);

	const engineOverrideOptions: SelectOption[] = [
		{ value: 'default', label: 'Use AV Blueprint engine' },
		{ value: 'gemini-tts', label: 'Gemini TTS (1-call batch · 1 RPD)' },
		{ value: 'qwen3-tts', label: 'Qwen3-TTS 1.7B (Local GPU)' },
		{ value: 'kokoro-onnx', label: 'Kokoro ONNX (Fast local CPU)' },
		{ value: 'edge-tts', label: 'Edge Neural (Free cloud)' }
	];

	let engineOverride = $derived<TtsEngineId | undefined>(
		engineOverrideValue === 'gemini-tts' ||
			engineOverrideValue === 'qwen3-tts' ||
			engineOverrideValue === 'edge-tts' ||
			engineOverrideValue === 'kokoro-onnx'
			? engineOverrideValue
			: undefined
	);

	let lines = $derived(doc.narration.lines || []);
	let clipsMap = $derived(audioStatus?.lines || {});
	let readyCount = $derived(lines.filter((l) => clipsMap[l.id] && !clipsMap[l.id].stale).length);
	let staleCount = $derived(lines.filter((l) => clipsMap[l.id]?.stale).length);
	let missingCount = $derived(lines.filter((l) => !clipsMap[l.id]).length);
	let allClipsExist = $derived(lines.length > 0 && missingCount === 0);
	let isBusy = $derived(synthBusyAll || synthBusyLineId !== null || assembling);

	let timeline = $derived(audioStatus?.timeline || null);
	let totalTimelineSec = $derived(timeline?.totalDurationSec || 0);
	let needsAssembly = $derived(lines.length > 0 && allClipsExist && !timeline);

	function speakerColor(speakerId: string, idx: number): string {
		if (speakerId.toLowerCase().includes('entity')) return 'bg-destructive/75';
		if (speakerId.toLowerCase().includes('whisper')) return 'bg-info/75';
		return idx % 2 === 0 ? 'bg-primary/80' : 'bg-primary/60';
	}

	function updateLineTiming(index: number, field: 'leadInSec' | 'pauseAfterSec', raw: string) {
		const num = Number(raw);
		if (!Number.isFinite(num)) return;
		const clamped = Math.max(0, Math.min(6, Number(num.toFixed(2))));
		const next = [...doc.narration.lines];
		next[index] = { ...next[index], [field]: clamped };
		doc.narration.lines = next;
		onDirty();
	}

	function speakerLabel(speakerId: string) {
		const sp = doc.avBlueprint.audioEngine.speakers.find((s) => s.speakerId === speakerId);
		return sp ? `${sp.engine} · ${sp.voiceId}` : 'default';
	}
</script>

<div class="flex flex-col gap-6">
	<!-- Controls Bar -->
	<Card.Root>
		<Card.Content class="flex flex-col gap-4 p-4">
			<div class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
				<div class="flex flex-1 flex-wrap items-end gap-3">
					<div class="w-full min-w-[230px] sm:w-[250px]">
						<Label for="audio-engine-override" class="mb-1.5 flex items-center gap-2 text-xs">
							TTS Engine Override
							<RunKindBadge kind="ai" label="AI · TTS" />
						</Label>
						<Select
							id="audio-engine-override"
							bind:value={engineOverrideValue}
							options={engineOverrideOptions}
							disabled={isBusy}
							ariaLabel="TTS engine override"
						/>
					</div>

					<Button
						variant="default"
						size="sm"
						disabled={isBusy || lines.length === 0}
						onclick={() => onSynthAll({ engineOverride, forceAll: missingCount === 0 && staleCount === 0 })}
						title="Record every missing or stale narration line with the selected engine"
					>
						{#if synthBusyAll}
							<Spinner class="size-3.5" />
							Recording lines…
						{:else}
							<Sparkles data-icon="inline-start" aria-hidden="true" />
							{missingCount + staleCount > 0
								? `Generate ${missingCount + staleCount} Missing/Stale`
								: 'Re-record All Lines'}
						{/if}
					</Button>

					<Button
						variant={needsAssembly ? 'default' : 'secondary'}
						size="sm"
						disabled={isBusy || !allClipsExist}
						onclick={() => onAssemble({ includeMusic, includeSfx })}
						title="Stitches cached line clips + pauses + music/SFX into timeline.json without re-running TTS"
					>
						{#if assembling}
							<Spinner class="size-3.5" />
							Assembling…
						{:else}
							<Layers data-icon="inline-start" aria-hidden="true" />
							Assemble Master & Timeline
						{/if}
					</Button>
				</div>

				<div class="flex flex-wrap items-center gap-3 text-xs text-muted-foreground tabular-nums lg:justify-end">
					<label class="flex cursor-pointer items-center gap-1.5 text-foreground">
						<Checkbox bind:checked={includeMusic} />
						<span>Music</span>
					</label>
					<label class="flex cursor-pointer items-center gap-1.5 text-foreground">
						<Checkbox bind:checked={includeSfx} />
						<span>SFX</span>
					</label>
					<label class="flex items-center gap-1.5">
						<span>Outro hold</span>
						<input
							type="number"
							step="0.1"
							min="0.1"
							max="8"
							value={doc.narration.outroHoldSec ?? 0.6}
							oninput={(e) => {
								const v = Number((e.currentTarget as HTMLInputElement).value);
								if (Number.isFinite(v)) {
									doc.narration.outroHoldSec = Math.max(0.1, Math.min(8, v));
									onDirty();
								}
							}}
							class="h-8 w-16 rounded-md border border-input bg-background px-2 font-mono text-xs text-foreground tabular-nums"
						/>
						<span>s</span>
					</label>
				</div>
			</div>

			<div class="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
				<div class="flex flex-wrap items-center gap-2">
					<RunKindBadge kind="ai" label="Cloud AI TTS: Gemini / Edge" />
					<RunKindBadge
						kind="local"
						label="Local: Qwen3 / Kokoro · Whisper align · Music & SFX"
					/>
				</div>
				<div class="flex flex-wrap items-center gap-2">
					{#if timeline}
						<Badge variant={doc.audio?.locked ? 'success' : 'warning'}>
							{doc.audio?.locked ? 'Audio Ready' : 'Not marked ready'}
						</Badge>
					{/if}
					{#if onToggleLock}
						<Button
							variant={doc.audio?.locked ? 'secondary' : 'outline'}
							size="sm"
							disabled={isBusy || !timeline}
							onclick={onToggleLock}
							title={!timeline ? 'Assemble the master timeline first' : undefined}
						>
							{#if doc.audio?.locked}
								<Lock data-icon="inline-start" aria-hidden="true" class="text-success" />
								Audio Ready (Unlock)
							{:else}
								<LockOpen data-icon="inline-start" aria-hidden="true" />
								Mark Audio Ready
							{/if}
						</Button>
					{/if}
					{#if onNextStep}
						<Button
							variant="secondary"
							size="sm"
							disabled={isBusy || !timeline}
							onclick={onNextStep}
							title={!timeline ? 'Assemble Master & Timeline first' : undefined}
						>
							Video
							<ArrowRight data-icon="inline-end" aria-hidden="true" />
						</Button>
					{/if}
				</div>
			</div>
		</Card.Content>
	</Card.Root>

	{#if isStale}
		<Alert variant="warning" class="text-xs">
			<strong>Out of sync:</strong> Script or AV Blueprint changed after audio was assembled. Re-record stale
			lines and re-assemble, then mark Audio Ready again.
		</Alert>
	{/if}

	{#if engineOverrideValue === 'gemini-tts'}
		<Alert variant="info" class="py-2 text-xs">
			Batching enabled: recording multiple Gemini TTS lines bundles them into <strong>1 OmniRoute request (= 1 RPD)</strong> and auto-slices every line via <span class="font-mono">faster-whisper</span>.
		</Alert>
	{/if}

	{#if audioMessage}
		<Alert
			variant={audioMessage.ok ? 'success' : 'destructive'}
			class="text-xs"
			dismissible
			ondismiss={onDismissMessage}
		>
			{audioMessage.text}
		</Alert>
	{/if}

	{#if lines.length > 0}
		{#if needsAssembly}
			<Alert variant="info" class="text-xs">
				All {lines.length} line clips are ready. Click <strong>Assemble Master &amp; Timeline</strong> above
				to stitch them into <code class="font-mono">narration.mp3</code> +
				<code class="font-mono">words.json</code> + <code class="font-mono">timeline.json</code>.
				<strong>Mark Audio Ready</strong> and the Video tab unlock after assembly.
			</Alert>
		{:else if !timeline}
			<Alert variant="info" class="text-xs">
				Record all narration lines first ({missingCount} missing, {staleCount} stale), then click
				<strong>Assemble Master &amp; Timeline</strong> above to build the audio timeline. Mark Audio Ready
				and Video unlock after assembly.
			</Alert>
		{:else if !doc.audio?.locked}
			<Alert variant="info" class="text-xs">
				Master timeline is assembled. Click <strong>Mark Audio Ready</strong> above to lock audio and
				unlock the Video tab.
			</Alert>
		{/if}
	{/if}

	{#if lines.length === 0}
		<Alert variant="warning" class="text-xs">
			Write or generate narration lines in Step 2 first before generating audio clips.
		</Alert>
	{:else}
		<!-- Summary Strip -->
		<div class="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-4">
			<div class="bg-card px-4 py-3">
				<p class="text-[11px] font-medium text-muted-foreground">Line Clips Ready</p>
				<p class="mt-0.5 text-lg font-bold tabular-nums text-foreground">
					{readyCount} <span class="text-xs font-normal text-muted-foreground">/ {lines.length}</span>
				</p>
			</div>
			<div class="bg-card px-4 py-3">
				<p class="text-[11px] font-medium text-muted-foreground">Real Runtime</p>
				<p class="mt-0.5 text-lg font-bold tabular-nums text-foreground">
					{totalTimelineSec > 0 ? `${totalTimelineSec.toFixed(2)}s` : 'Not assembled'}
				</p>
			</div>
			<div class="bg-card px-4 py-3">
				<p class="text-[11px] font-medium text-muted-foreground">Aligned Words</p>
				<p class="mt-0.5 text-lg font-bold tabular-nums text-foreground">{audioStatus?.wordsCount || 0}</p>
			</div>
			<div class="bg-card px-4 py-3">
				<p class="text-[11px] font-medium text-muted-foreground">Stale / Missing</p>
				<p class={cn('mt-0.5 text-lg font-bold tabular-nums', staleCount + missingCount > 0 ? 'text-warning' : 'text-success')}>
					{staleCount} stale · {missingCount} missing
				</p>
			</div>
		</div>

		<!-- Master Audio Preview & Timeline Bar -->
		{#if audioStatus?.masterNarrationUrl || audioStatus?.musicUrl || timeline}
			<Card.Root>
				<Card.Header class="pb-3">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div class="flex items-center gap-2">
							<Volume2 aria-hidden="true" class="size-4 text-primary" />
							<Card.Title class="text-base">Assembled Master & Timeline</Card.Title>
						</div>
						{#if timeline}
							<div class="flex flex-wrap items-center gap-2">
								{#if doc.audio?.locked}
									<Badge variant="success">Audio Ready</Badge>
								{:else}
									<Badge variant="warning">Not marked ready</Badge>
								{/if}
								<Badge variant="success" class="font-mono text-[10px]">timeline.json ready</Badge>
							</div>
						{/if}
					</div>
				</Card.Header>
				<Card.Content class="flex flex-col gap-4">
					<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
						{#if audioStatus?.masterNarrationUrl}
							<div class="rounded-lg border border-border bg-muted/25 p-3">
								<p class="mb-2 text-xs font-medium text-foreground">Master Narration (narration.mp3)</p>
								<audio controls src={audioStatus.masterNarrationUrl} class="h-9 w-full"></audio>
							</div>
						{/if}
						{#if audioStatus?.musicUrl}
							<div class="rounded-lg border border-border bg-muted/25 p-3">
								<div class="mb-2 flex items-center gap-1.5 text-xs font-medium text-foreground">
									<Music aria-hidden="true" class="size-3.5 text-primary" />
									<span>{audioStatus.musicFileName} (ducked + silence drop)</span>
								</div>
								<audio controls src={audioStatus.musicUrl} class="h-9 w-full"></audio>
							</div>
						{/if}
					</div>

					{#if timeline && timeline.clips.length > 0 && totalTimelineSec > 0}
						<div class="flex flex-col gap-2">
							<div class="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
								<span>00:00.0</span>
								<span>Beat Timeline ({timeline.clips.length} clips · {Object.keys(timeline.sceneCuts || {}).length} scenes)</span>
								<span>{formatSec(totalTimelineSec)}</span>
							</div>
							<div class="flex h-8 w-full overflow-hidden rounded-lg border border-border bg-muted/40">
								{#each timeline.clips as clip (clip.lineId)}
									{#if clip.leadInSec > 0}
										<div
											title="Lead-in pause: {clip.leadInSec}s"
											style:width="{(clip.leadInSec / totalTimelineSec) * 100}%"
											class="h-full bg-muted-foreground/15"
										></div>
									{/if}
									<div
										title="#{clip.index + 1} [S{clip.sceneId}] {clip.speaker}: {clip.startSec}s–{clip.endSec}s ({clip.durationSec}s)"
										style:width="{(clip.durationSec / totalTimelineSec) * 100}%"
										class={cn('flex h-full items-center justify-center overflow-hidden border-r border-background/50 text-[10px] font-mono font-semibold text-background', speakerColor(clip.speaker, clip.index))}
									>
										{#if clip.durationSec / totalTimelineSec > 0.04}
											{clip.index + 1}
										{/if}
									</div>
									{#if clip.pauseAfterSec > 0}
										<div
											title="Pause after: {clip.pauseAfterSec}s"
											style:width="{(clip.pauseAfterSec / totalTimelineSec) * 100}%"
											class="h-full bg-muted-foreground/10"
										></div>
									{/if}
								{/each}
							</div>
							{#if timeline.silenceDrop}
								<p class="text-[11px] text-muted-foreground tabular-nums">
									Silence drop: <span class="font-mono text-foreground">{formatSec(timeline.silenceDrop.startSec)} → {formatSec(timeline.silenceDrop.endSec)}</span>
									{#if timeline.silenceDrop.reason} — {timeline.silenceDrop.reason}{/if}
								</p>
							{/if}
						</div>
					{/if}
				</Card.Content>
			</Card.Root>
		{/if}

		<!-- Per-Line Audio Deck -->
		<section class="flex flex-col gap-3" aria-label="Per-line audio clips">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div>
					<h2 class="text-sm font-semibold text-foreground">Per-Line Voice Clips ({lines.length})</h2>
					<p class="text-xs text-muted-foreground">
						Tweaking <span class="font-medium text-foreground">Lead-in</span> or <span class="font-medium text-foreground">Pause After</span> needs zero TTS re-run — just click <span class="font-medium text-foreground">Assemble Master & Timeline</span>.
					</p>
				</div>
			</div>

			<div class="flex flex-col gap-2.5">
				{#each lines as line, i (line.id)}
					{@const clip = clipsMap[line.id]}
					{@const lineBusy = synthBusyLineId === line.id || (synthBusyAll && (!clip || clip.stale))}
					<Card.Root class={cn('p-3.5', clip?.stale && 'border-warning/50')}>
						<div class="flex flex-col gap-3">
							<div class="flex flex-wrap items-start justify-between gap-3">
								<div class="min-w-0 flex-1">
									<div class="flex flex-wrap items-center gap-1.5 text-xs">
										<span class="font-mono text-[11px] font-semibold text-foreground tabular-nums">
											#{String(i + 1).padStart(2, '0')}
										</span>
										<Badge variant="outline" class="font-mono text-[10px]">S{line.sceneId}</Badge>
										<Badge variant="muted" class="text-[10px]">{line.speaker}</Badge>
										{#if line.delivery && line.delivery !== 'normal'}
											<Badge variant="info" class="text-[10px] capitalize">{line.delivery}</Badge>
										{/if}
										{#if clip && !clip.stale}
											<Badge variant="success" class="gap-1 text-[10px] tabular-nums">
												<Check aria-hidden="true" class="size-3" />
												{clip.durationSec.toFixed(2)}s
											</Badge>
										{:else if clip?.stale}
											<Badge variant="warning" class="gap-1 text-[10px]">
												<AlertTriangle aria-hidden="true" class="size-3" />
												Stale ({clip.durationSec.toFixed(2)}s)
											</Badge>
										{:else}
											<Badge variant="muted" class="text-[10px]">Missing</Badge>
										{/if}
										<span class="font-mono text-[10px] text-muted-foreground">
											{clip ? `${clip.engine} · ${clip.voiceId}` : speakerLabel(line.speaker)}
										</span>
									</div>
									<p class="mt-1.5 text-sm leading-snug text-foreground">{line.text}</p>
									{#if line.directionNote}
										<p class="mt-1 text-[11px] text-muted-foreground">
											Direction: {line.directionNote}
										</p>
									{/if}
								</div>

								<Button
									variant="outline"
									size="sm"
									disabled={isBusy}
									onclick={() => onSynthLine(line.id, engineOverride)}
								>
									{#if lineBusy}
										<Spinner class="size-3.5" />
										Recording…
									{:else if clip}
										<RefreshCw data-icon="inline-start" aria-hidden="true" />
										Retake
									{:else}
										<Play data-icon="inline-start" aria-hidden="true" />
										Record
									{/if}
								</Button>
							</div>

							<div class="flex flex-wrap items-center gap-3 border-t border-border/60 pt-2.5">
								{#if clip}
									<audio controls preload="none" src={clip.url} class="h-8 min-w-[220px] flex-1"></audio>
								{:else}
									<span class="flex-1 text-[11px] text-muted-foreground">Not recorded yet.</span>
								{/if}

								<div class="flex items-center gap-2 text-[11px] text-muted-foreground">
									<label class="flex items-center gap-1">
										Lead-in
										<input
											type="number"
											step="0.05"
											min="0"
											max="6"
											value={line.leadInSec ?? 0}
											oninput={(e) => updateLineTiming(i, 'leadInSec', (e.currentTarget as HTMLInputElement).value)}
											class="h-7 w-14 rounded border border-input bg-background px-1.5 font-mono text-[11px] text-foreground tabular-nums"
										/>
										s
									</label>
									<label class="flex items-center gap-1">
										Pause
										<input
											type="number"
											step="0.05"
											min="0"
											max="6"
											value={line.pauseAfterSec}
											oninput={(e) => updateLineTiming(i, 'pauseAfterSec', (e.currentTarget as HTMLInputElement).value)}
											class="h-7 w-14 rounded border border-input bg-background px-1.5 font-mono text-[11px] text-foreground tabular-nums"
										/>
										s
									</label>
								</div>
							</div>
						</div>
					</Card.Root>
				{/each}
			</div>
		</section>

		<!-- Starter SFX Previews -->
		{#if audioStatus?.sfxFiles?.length}
			<Card.Root>
				<Card.Header class="pb-3">
					<Card.Title class="text-sm">Generated SFX Cues ({audioStatus.sfxFiles.length})</Card.Title>
				</Card.Header>
				<Card.Content>
					<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
						{#each audioStatus.sfxFiles as sfx (sfx.fileName)}
							<div class="rounded-lg border border-border bg-muted/25 p-2.5">
								<p class="mb-1.5 truncate font-mono text-[11px] text-foreground">{sfx.fileName}</p>
								<audio controls preload="none" src={sfx.url} class="h-8 w-full"></audio>
							</div>
						{/each}
					</div>
				</Card.Content>
			</Card.Root>
		{/if}
	{/if}
</div>
