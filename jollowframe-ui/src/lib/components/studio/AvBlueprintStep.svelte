<script lang="ts">
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Check from '@lucide/svelte/icons/check';
	import Lock from '@lucide/svelte/icons/lock';
	import LockOpen from '@lucide/svelte/icons/lock-open';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Code from '@lucide/svelte/icons/code';
	import Volume2 from '@lucide/svelte/icons/volume-2';
	import Music from '@lucide/svelte/icons/music';
	import Sparkle from '@lucide/svelte/icons/sparkle';
	import Palette from '@lucide/svelte/icons/palette';
	import Film from '@lucide/svelte/icons/film';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';
	import { Select, type SelectOption } from '$lib/components/ui/select';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Spinner } from '$lib/components/ui/spinner';
	import { Alert } from '$lib/components/ui/alert';
	import {
		defaultVoiceForEngine,
		formatSec,
		GEMINI_TTS_MODELS,
		GIVEMOTION_FONTS,
		QWEN_TTS_MODELS,
		VOICE_FX_PRESETS,
		voicesForEngine
	} from '$lib/production-utils';
	import type {
		CameraMove,
		ComputedScriptMetrics,
		MotionEnergy,
		MusicMode,
		ProductionDocument,
		SfxCategory,
		TtsEngineId,
		VoiceFxPreset
	} from '$lib/types/production';

	let {
		doc = $bindable(),
		metrics,
		allowedStyles = ['2d-vector', 'stylized-diagram', 'low-poly-3d'],
		gatewayReady = false,
		modelOptions = [],
		selectedModel = $bindable('auto'),
		generatingScope = null,
		genMessage = null,
		isStale = false,
		onDismissMessage,
		onGenerateBlueprint,
		onKeepAsIs,
		onLockScript,
		onToggleLock,
		onOpenJson,
		onDirty
	}: {
		doc: ProductionDocument;
		metrics: ComputedScriptMetrics;
		allowedStyles?: string[];
		gatewayReady: boolean;
		modelOptions: SelectOption[];
		selectedModel: string;
		generatingScope: 'full' | 'hooks' | 'ending' | 'blueprint' | null;
		genMessage: { ok: boolean; text: string } | null;
		isStale?: boolean;
		onDismissMessage?: () => void;
		onGenerateBlueprint: () => void | Promise<void>;
		onKeepAsIs?: () => void | Promise<void>;
		onLockScript?: () => void | Promise<void>;
		onToggleLock: () => void | Promise<void>;
		onOpenJson: () => void;
		onDirty: () => void;
	} = $props();

	const engineOptions: SelectOption[] = [
		{ value: 'gemini-tts', label: 'Gemini TTS', description: 'Most expressive · batched 1 RPD/video' },
		{ value: 'qwen3-tts', label: 'Qwen3-TTS (Local GPU)', description: 'RTX 3050 Vulkan · breaths + emotion' },
		{ value: 'kokoro-onnx', label: 'Kokoro ONNX', description: 'Unlimited fast local CPU' },
		{ value: 'edge-tts', label: 'Edge Neural', description: 'Free Microsoft cloud (~0 MB local)' }
	];

	const geminiModelOptions: SelectOption[] = GEMINI_TTS_MODELS.map((m) => ({
		value: m.id,
		label: m.label
	}));

	const qwenModelOptions: SelectOption[] = QWEN_TTS_MODELS.map((m) => ({
		value: m.id,
		label: m.label
	}));

	function getVoiceOptions(engine: TtsEngineId): SelectOption[] {
		return voicesForEngine(engine).map((v) => ({
			value: v.id,
			label: v.id,
			description: v.label.split('—')[1]?.trim() || v.group
		}));
	}

	const fxOptions: SelectOption[] = (Object.keys(VOICE_FX_PRESETS) as VoiceFxPreset[]).map((k) => ({
		value: k,
		label: VOICE_FX_PRESETS[k].label,
		description: VOICE_FX_PRESETS[k].description
	}));

	const whisperOptions: SelectOption[] = [
		{ value: 'tiny.en', label: 'tiny.en (Fastest)' },
		{ value: 'base.en', label: 'base.en (Balanced)' },
		{ value: 'small.en', label: 'small.en (Best accuracy)' }
	];

	const musicModeOptions: SelectOption[] = [
		{ value: 'procedural_groove', label: 'Groove (SoundFont · DSP fallback)' },
		{ value: 'soundfont_cinematic', label: 'Cinematic Strings / E-Piano (SoundFont)' },
		{ value: 'ambient_bed', label: 'Ambient Bed (Brownian + Strings)' },
		{ value: 'none', label: 'No Music' }
	];

	const sfxCategoryOptions: SelectOption[] = [
		{ value: 'impact', label: 'Impact' },
		{ value: 'transition', label: 'Transition' },
		{ value: 'foley', label: 'Foley' },
		{ value: 'ui', label: 'UI / Beep' },
		{ value: 'comedic', label: 'Comedic' },
		{ value: 'sting', label: 'Sting' }
	];

	const fontOptions: SelectOption[] = GIVEMOTION_FONTS.map((f) => ({ value: f, label: f }));

	const cameraOptions: SelectOption[] = [
		{ value: 'static', label: 'Static' },
		{ value: 'push', label: 'Push In' },
		{ value: 'pull', label: 'Pull Out' },
		{ value: 'pan', label: 'Pan' },
		{ value: 'whip', label: 'Whip' },
		{ value: 'shake', label: 'Shake' },
		{ value: 'cut', label: 'Hard Cut' }
	];

	const energyOptions: SelectOption[] = [
		{ value: 'calm', label: 'Calm' },
		{ value: 'brisk', label: 'Brisk' },
		{ value: 'kinetic', label: 'Kinetic' },
		{ value: 'deadpan', label: 'Deadpan' }
	];

	const fpsOptions: SelectOption[] = [
		{ value: '30', label: '30 fps' },
		{ value: '60', label: '60 fps' }
	];

	const captionPosOptions: SelectOption[] = [
		{ value: 'bottom', label: 'Bottom (above UI)' },
		{ value: 'center', label: 'Center' },
		{ value: 'top', label: 'Top' }
	];

	let styleOptions = $derived.by<SelectOption[]>(() => {
		const merged = [...new Set([...allowedStyles, '2d-vector', 'stylized-diagram', 'low-poly-3d', 'ps1-ps2-low-poly'])];
		return merged.map((s) => ({ value: s, label: s }));
	});

	let lineOptions = $derived<SelectOption[]>([
		{ value: '', label: 'Unlinked' },
		...doc.narration.lines.map((l, idx) => ({
			value: l.id,
			label: `#${idx + 1} · S${l.sceneId}`,
			description: l.text.slice(0, 48)
		}))
	]);

	let paletteKeys: Array<{ key: keyof typeof doc.avBlueprint.visual.palette; label: string }> = [
		{ key: 'bg', label: 'Background' },
		{ key: 'surface', label: 'Surface' },
		{ key: 'ink', label: 'Primary Ink' },
		{ key: 'accent', label: 'Accent' },
		{ key: 'secondary', label: 'Secondary' },
		{ key: 'danger', label: 'Alert / Danger' }
	];

	let isBusy = $derived(generatingScope !== null);

	function addSpeaker() {
		doc.avBlueprint.audioEngine.speakers = [
			...doc.avBlueprint.audioEngine.speakers,
			{
				speakerId: `speaker_${doc.avBlueprint.audioEngine.speakers.length + 1}`,
				label: 'New Speaker',
				engine: 'kokoro-onnx',
				voiceId: 'af_heart',
				baseSpeed: 1.12,
				fxPreset: 'clean_warm',
				notes: ''
			}
		];
		onDirty();
	}

	function removeSpeaker(idx: number) {
		doc.avBlueprint.audioEngine.speakers = doc.avBlueprint.audioEngine.speakers.filter((_, i) => i !== idx);
		onDirty();
	}

	function addSfx() {
		doc.avBlueprint.sfx = [
			...doc.avBlueprint.sfx,
			{
				id: `sfx-${Math.random().toString(36).slice(2, 8)}`,
				fileName: `sfx-cue-${doc.avBlueprint.sfx.length + 1}.wav`,
				category: 'impact',
				lineId: doc.narration.lines[0]?.id || null,
				triggerWord: '',
				offsetSec: 0,
				volume: 0.78,
				durationSec: 0.45,
				prompt: ''
			}
		];
		onDirty();
	}

	function removeSfx(idx: number) {
		doc.avBlueprint.sfx = doc.avBlueprint.sfx.filter((_, i) => i !== idx);
		onDirty();
	}

	function addScene() {
		const nextId =
			doc.avBlueprint.visual.scenes.length > 0
				? Math.max(...doc.avBlueprint.visual.scenes.map((s) => s.sceneId)) + 1
				: 1;
		doc.avBlueprint.visual.scenes = [
			...doc.avBlueprint.visual.scenes,
			{
				sceneId: nextId,
				title: `Scene ${nextId}`,
				heroVisual: '',
				layoutAction: '',
				cameraMove: 'push',
				transitionIn: nextId === 1 ? 'cut' : 'push-left 0.35',
				motionEnergy: 'brisk',
				focalWord: '',
				notes: ''
			}
		];
		onDirty();
	}

	function removeScene(idx: number) {
		doc.avBlueprint.visual.scenes = doc.avBlueprint.visual.scenes.filter((_, i) => i !== idx);
		onDirty();
	}
</script>

<div class="flex flex-col gap-6">
	<!-- AI Toolbar -->
	<Card.Root>
		<Card.Content class="flex flex-col gap-4 p-4 lg:flex-row lg:items-end lg:justify-between">
			<div class="flex flex-1 flex-wrap items-end gap-3">
				<div class="w-full min-w-[230px] sm:w-[270px]">
					<Label for="bp-model" class="mb-1.5 block text-xs">AI Model / Combo</Label>
					<Select
						id="bp-model"
						bind:value={selectedModel}
						options={modelOptions}
						disabled={!gatewayReady || isBusy}
						ariaLabel="Model for AV blueprint generation"
					/>
				</div>

				<Button
					variant="default"
					size="sm"
					disabled={!gatewayReady || isBusy || doc.narration.lines.length === 0}
					onclick={onGenerateBlueprint}
				>
					{#if generatingScope === 'blueprint'}
						<Spinner class="size-3.5" />
						Directing AV…
					{:else}
						<Sparkles data-icon="inline-start" aria-hidden="true" />
						{doc.avBlueprint.visual.scenes.length > 0 ? 'Regenerate AV Blueprint' : 'Auto-Generate AV Blueprint'}
					{/if}
				</Button>

				<Button variant="outline" size="sm" onclick={onOpenJson}>
					<Code data-icon="inline-start" aria-hidden="true" />
					View JSON
				</Button>
			</div>

			<div class="flex flex-wrap items-center gap-2">
				<Button
					variant={doc.avBlueprint.locked ? 'secondary' : 'outline'}
					size="sm"
					onclick={onToggleLock}
				>
					{#if doc.avBlueprint.locked}
						<Lock data-icon="inline-start" aria-hidden="true" class="text-success" />
						Blueprint Ready (Unlock)
					{:else}
						<LockOpen data-icon="inline-start" aria-hidden="true" />
						Mark Blueprint Ready
					{/if}
				</Button>
			</div>
		</Card.Content>
	</Card.Root>

	{#if isStale}
		<Alert variant="warning" class="text-xs">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<span>
					<strong>Out of sync:</strong> Script & Narration changed since this AV Blueprint was built. Your voices, music, SFX, and palette are intact — regenerate to re-sync or keep as-is.
				</span>
				<div class="flex shrink-0 flex-wrap items-center gap-2">
					{#if onKeepAsIs}
						<Button variant="outline" size="sm" class="h-7 text-xs" onclick={onKeepAsIs}>
							<Check data-icon="inline-start" aria-hidden="true" />
							Keep Current Blueprint
						</Button>
					{/if}
					<Button
						variant="default"
						size="sm"
						class="h-7 text-xs"
						disabled={!gatewayReady || isBusy || doc.narration.lines.length === 0}
						onclick={onGenerateBlueprint}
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

	{#if doc.narration.lines.length === 0}
		<Alert variant="warning" class="text-xs">
			Draft the Script & Narration in Step 2 first so AI can map voice casting, SFX word triggers, and scene shots directly to your timed lines.
		</Alert>
	{:else if !doc.narration.locked}
		<Alert variant="warning" class="text-xs">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<span>
					Your script isn’t marked ready yet. Locking Step 2 prevents timing and <span class="font-mono">@word</span> SFX triggers from drifting when we generate audio/video later.
				</span>
				{#if onLockScript}
					<Button variant="outline" size="sm" class="h-7 shrink-0 text-xs" onclick={onLockScript}>
						<Lock data-icon="inline-start" aria-hidden="true" />
						Mark Script Ready
					</Button>
				{/if}
			</div>
		</Alert>
	{/if}

	<!-- Voice Casting & Audio Engine -->
	<Card.Root>
		<Card.Header class="flex-row flex-wrap items-center justify-between gap-2 pb-3">
			<div class="flex items-center gap-2">
				<Volume2 aria-hidden="true" class="size-4 text-primary" />
				<div>
					<Card.Title class="text-base">Voice Casting & Audio Engine</Card.Title>
					<Card.Description class="text-xs">
						Priority order: <span class="font-mono">gemini-tts</span> (1-call batch) → <span class="font-mono">qwen3-tts</span> (local RTX 3050) → <span class="font-mono">kokoro-onnx</span> → <span class="font-mono">edge-tts</span>.
					</Card.Description>
				</div>
			</div>
			<Button variant="outline" size="sm" onclick={addSpeaker}>
				<Plus data-icon="inline-start" aria-hidden="true" />
				Add Speaker
			</Button>
		</Card.Header>
		<Card.Content class="flex flex-col gap-4">
			<div class="grid grid-cols-1 gap-3 rounded-lg border border-border/70 bg-muted/25 p-3 sm:grid-cols-3">
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">Master Loudness (LUFS)</Label>
					<Input
						type="number"
						min="-24"
						max="-10"
						value={String(doc.avBlueprint.audioEngine.masterLoudnessLufs)}
						oninput={(e) => {
							doc.avBlueprint.audioEngine.masterLoudnessLufs = Number((e.currentTarget as HTMLInputElement).value) || -16;
							onDirty();
						}}
						class="h-8 font-mono text-xs tabular-nums"
					/>
				</div>
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">Sample Rate (Hz)</Label>
					<Input
						type="number"
						value={String(doc.avBlueprint.audioEngine.sampleRateHz)}
						oninput={(e) => {
							doc.avBlueprint.audioEngine.sampleRateHz = Number((e.currentTarget as HTMLInputElement).value) || 48000;
							onDirty();
						}}
						class="h-8 font-mono text-xs tabular-nums"
					/>
				</div>
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">Whisper Alignment</Label>
					<Select
						value={doc.avBlueprint.audioEngine.whisperModel}
						options={whisperOptions}
						ariaLabel="Whisper alignment model"
						onchange={(v) => {
							doc.avBlueprint.audioEngine.whisperModel = v as 'base.en' | 'small.en' | 'tiny.en';
							onDirty();
						}}
					/>
				</div>
			</div>

			<div class="flex flex-col gap-3">
				{#each doc.avBlueprint.audioEngine.speakers as sp, idx (idx)}
					<div class="rounded-lg border border-border bg-background/50 p-3.5">
						<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-12">
							<div class="xl:col-span-2">
								<Label class="mb-1 block text-[11px] text-muted-foreground">Speaker ID</Label>
								<Input bind:value={sp.speakerId} oninput={onDirty} class="h-9 font-mono text-xs" />
							</div>
							<div class="xl:col-span-2">
								<Label class="mb-1 block text-[11px] text-muted-foreground">TTS Engine</Label>
								<Select
									value={sp.engine}
									options={engineOptions}
									ariaLabel="TTS engine for {sp.speakerId}"
									onchange={(v) => {
										const nextEngine = v as TtsEngineId;
										sp.engine = nextEngine;
										sp.voiceId = defaultVoiceForEngine(nextEngine, sp.speakerId);
										if (nextEngine === 'gemini-tts' && !sp.geminiModel) {
											sp.geminiModel = 'google/gemini-3.8-flash-lite-tts';
										}
										if (nextEngine === 'qwen3-tts' && !sp.qwenModel) {
											sp.qwenModel = 'qwen3-tts-1.7b:q5_k';
										}
										onDirty();
									}}
								/>
							</div>
							<div class="xl:col-span-3">
								<Label class="mb-1 block text-[11px] text-muted-foreground">Voice</Label>
								<Select
									value={sp.voiceId}
									options={getVoiceOptions(sp.engine)}
									ariaLabel="Voice for {sp.speakerId}"
									onchange={(v) => {
										sp.voiceId = v;
										onDirty();
									}}
								/>
							</div>
							<div class="xl:col-span-3">
								<Label class="mb-1 block text-[11px] text-muted-foreground">FX Preset</Label>
								<Select
									value={sp.fxPreset}
									options={fxOptions}
									ariaLabel="FFmpeg FX preset"
									onchange={(v) => {
										sp.fxPreset = v as VoiceFxPreset;
										onDirty();
									}}
								/>
							</div>
							<div class="flex items-end gap-2 sm:col-span-2 xl:col-span-2">
								<div class="flex-1">
									<Label class="mb-1 block text-[11px] text-muted-foreground">Speed</Label>
									<Input
										type="number"
										step="0.02"
										min="0.7"
										max="1.5"
										value={String(sp.baseSpeed)}
										oninput={(e) => {
											sp.baseSpeed = Number((e.currentTarget as HTMLInputElement).value) || 1.14;
											onDirty();
										}}
										class="h-9 font-mono text-xs tabular-nums"
									/>
								</div>
								{#if doc.avBlueprint.audioEngine.speakers.length > 1}
									<Button variant="ghost" size="icon-sm" onclick={() => removeSpeaker(idx)} aria-label="Remove speaker">
										<Trash2 aria-hidden="true" class="size-3.5 text-muted-foreground" />
									</Button>
								{/if}
							</div>
						</div>
						{#if sp.engine === 'gemini-tts'}
							<div class="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
								<div>
									<Label class="mb-1 block text-[11px] text-muted-foreground">Gemini TTS Model</Label>
									<Select
										value={sp.geminiModel || 'google/gemini-3.8-flash-lite-tts'}
										options={geminiModelOptions}
										ariaLabel="Gemini TTS model"
										onchange={(v) => {
											sp.geminiModel = v;
											onDirty();
										}}
									/>
								</div>
								<div>
									<Label class="mb-1 block text-[11px] text-muted-foreground">Role Label / Voice Character</Label>
									<Input bind:value={sp.label} oninput={onDirty} class="h-9 text-xs" />
								</div>
							</div>
						{:else if sp.engine === 'qwen3-tts'}
							<div class="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
								<div>
									<Label class="mb-1 block text-[11px] text-muted-foreground">Qwen3-TTS Local Model (speech.cpp)</Label>
									<Select
										value={sp.qwenModel || 'qwen3-tts-1.7b:q5_k'}
										options={qwenModelOptions}
										ariaLabel="Qwen3-TTS model"
										onchange={(v) => {
											sp.qwenModel = v;
											onDirty();
										}}
									/>
								</div>
								<div>
									<Label class="mb-1 block text-[11px] text-muted-foreground">Role Label / Voice Character</Label>
									<Input bind:value={sp.label} oninput={onDirty} class="h-9 text-xs" />
								</div>
							</div>
						{/if}
						{#if sp.fxPreset === 'custom'}
							<div class="mt-2.5">
								<Label class="mb-1 block text-[11px] text-muted-foreground">Custom FFmpeg <span class="font-mono">-af</span> Filter Graph</Label>
								<Input bind:value={sp.customFfmpegAf} oninput={onDirty} class="h-8 font-mono text-[11px]" placeholder="highpass=f=180,acompressor=...,loudnorm=I=-16:TP=-1.5:LRA=7" />
							</div>
						{:else}
							<p class="mt-2 truncate font-mono text-[10px] text-muted-foreground">
								af: {VOICE_FX_PRESETS[sp.fxPreset]?.filter}
							</p>
						{/if}
					</div>
				{/each}
			</div>
		</Card.Content>
	</Card.Root>

	<!-- Music / Ambience + Silence Drop -->
	<Card.Root>
		<Card.Header class="pb-3">
			<div class="flex items-center gap-2">
				<Music aria-hidden="true" class="size-4 text-primary" />
				<div>
					<Card.Title class="text-base">Music, Ambience & Ducking Plan</Card.Title>
					<Card.Description class="text-xs">
						Audio hierarchy: Voiceover → Key SFX → Ducking Music/Ambience.
					</Card.Description>
				</div>
			</div>
		</Card.Header>
		<Card.Content class="flex flex-col gap-4">
			<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">Bed Mode</Label>
					<Select
						value={doc.avBlueprint.music.mode}
						options={musicModeOptions}
						ariaLabel="Music mode"
						onchange={(v) => {
							doc.avBlueprint.music.mode = v as MusicMode;
							onDirty();
						}}
					/>
				</div>
				<div class="lg:col-span-2">
					<Label class="mb-1 block text-[11px] text-muted-foreground">Mood / Instrumentation</Label>
					<Input bind:value={doc.avBlueprint.music.mood} oninput={onDirty} placeholder="e.g. bouncy medieval Dorian lute groove" />
				</div>
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">BPM</Label>
					<Input
						type="number"
						min="60"
						max="180"
						value={String(doc.avBlueprint.music.bpm)}
						oninput={(e) => {
							doc.avBlueprint.music.bpm = Number((e.currentTarget as HTMLInputElement).value) || 120;
							onDirty();
						}}
						class="font-mono tabular-nums"
					/>
				</div>
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">Key</Label>
					<Input bind:value={doc.avBlueprint.music.musicalKey} oninput={onDirty} placeholder="D minor" />
				</div>
			</div>

			<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
				<div class="lg:col-span-2">
					<Label class="mb-1 block text-[11px] text-muted-foreground">Chord Progression</Label>
					<Input bind:value={doc.avBlueprint.music.chordProgression} oninput={onDirty} placeholder="Dm -> C -> Bb -> A7" class="font-mono text-xs" />
				</div>
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">Base Vol (0–1)</Label>
					<Input
						type="number"
						step="0.02"
						min="0"
						max="1"
						value={String(doc.avBlueprint.music.baseVolume)}
						oninput={(e) => {
							doc.avBlueprint.music.baseVolume = Number((e.currentTarget as HTMLInputElement).value);
							onDirty();
						}}
						class="font-mono text-xs tabular-nums"
					/>
				</div>
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">Duck Ratio</Label>
					<Input
						type="number"
						step="0.05"
						min="0.05"
						max="0.8"
						value={String(doc.avBlueprint.music.duckRatio)}
						oninput={(e) => {
							doc.avBlueprint.music.duckRatio = Number((e.currentTarget as HTMLInputElement).value);
							onDirty();
						}}
						class="font-mono text-xs tabular-nums"
					/>
				</div>
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">Fade In / Out (s)</Label>
					<div class="flex gap-1.5">
						<Input
							type="number"
							step="0.1"
							value={String(doc.avBlueprint.music.fadeInSec)}
							oninput={(e) => {
								doc.avBlueprint.music.fadeInSec = Number((e.currentTarget as HTMLInputElement).value);
								onDirty();
							}}
							class="font-mono text-xs tabular-nums"
							aria-label="Fade in seconds"
						/>
						<Input
							type="number"
							step="0.1"
							value={String(doc.avBlueprint.music.fadeOutSec)}
							oninput={(e) => {
								doc.avBlueprint.music.fadeOutSec = Number((e.currentTarget as HTMLInputElement).value);
								onDirty();
							}}
							class="font-mono text-xs tabular-nums"
							aria-label="Fade out seconds"
						/>
					</div>
				</div>
			</div>

			<div class="rounded-lg border border-border/80 bg-muted/25 p-3.5">
				<div class="mb-3 flex items-center justify-between gap-2">
					<label class="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
						<Checkbox
							bind:checked={doc.avBlueprint.music.pauseCue.enabled}
							onchange={onDirty}
						/>
						Intentional Silence / Music Drop Cue
					</label>
					<span class="text-[11px] text-muted-foreground">Creates comedic or suspense contrast</span>
				</div>
				{#if doc.avBlueprint.music.pauseCue.enabled}
					<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
						<div class="lg:col-span-3">
							<Label class="mb-1 block text-[11px] text-muted-foreground">Target Line</Label>
							<Select
								value={doc.avBlueprint.music.pauseCue.lineId || ''}
								options={lineOptions}
								ariaLabel="Target line for silence drop"
								onchange={(v) => {
									doc.avBlueprint.music.pauseCue.lineId = v || null;
									onDirty();
								}}
							/>
						</div>
						<div class="lg:col-span-2">
							<Label class="mb-1 block text-[11px] text-muted-foreground">Trigger @word</Label>
							<Input bind:value={doc.avBlueprint.music.pauseCue.triggerWord} oninput={onDirty} class="h-8 font-mono text-xs" placeholder="more" />
						</div>
						<div class="lg:col-span-2">
							<Label class="mb-1 block text-[11px] text-muted-foreground">Duration (s)</Label>
							<Input
								type="number"
								step="0.05"
								value={String(doc.avBlueprint.music.pauseCue.durationSec)}
								oninput={(e) => {
									doc.avBlueprint.music.pauseCue.durationSec = Number((e.currentTarget as HTMLInputElement).value);
									onDirty();
								}}
								class="h-8 font-mono text-xs tabular-nums"
							/>
						</div>
						<div class="lg:col-span-5">
							<Label class="mb-1 block text-[11px] text-muted-foreground">Reason</Label>
							<Input bind:value={doc.avBlueprint.music.pauseCue.reason} oninput={onDirty} class="h-8 text-xs" placeholder="Drop beat right before punchline" />
						</div>
					</div>
				{/if}
			</div>
		</Card.Content>
	</Card.Root>

	<!-- SFX Cue Sheet -->
	<Card.Root>
		<Card.Header class="flex-row flex-wrap items-center justify-between gap-2 pb-3">
			<div class="flex items-center gap-2">
				<Sparkle aria-hidden="true" class="size-4 text-primary" />
				<div>
					<Card.Title class="text-base">SFX Cue Sheet ({doc.avBlueprint.sfx.length})</Card.Title>
					<Card.Description class="text-xs">
						Keep lean (4–6 intentional cues). Linked to <span class="font-mono">@word</span> triggers for GiveMotion timing.
					</Card.Description>
				</div>
			</div>
			<Button variant="outline" size="sm" onclick={addSfx}>
				<Plus data-icon="inline-start" aria-hidden="true" />
				Add SFX Cue
			</Button>
		</Card.Header>
		<Card.Content>
			{#if doc.avBlueprint.sfx.length === 0}
				<p class="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
					No SFX cues yet. Auto-generate the blueprint or add cues manually.
				</p>
			{:else}
				<div class="flex flex-col gap-3">
					{#each doc.avBlueprint.sfx as cue, idx (cue.id)}
						<div class="grid grid-cols-1 gap-2.5 rounded-lg border border-border bg-background/50 p-3 md:grid-cols-12">
							<div class="md:col-span-2">
								<Label class="mb-1 block text-[11px] text-muted-foreground">File Name</Label>
								<Input bind:value={cue.fileName} oninput={onDirty} class="h-8 font-mono text-[11px]" />
							</div>
							<div class="md:col-span-2">
								<Label class="mb-1 block text-[11px] text-muted-foreground">Category</Label>
								<Select
									value={cue.category}
									options={sfxCategoryOptions}
									ariaLabel="SFX category"
									onchange={(v) => {
										cue.category = v as SfxCategory;
										onDirty();
									}}
								/>
							</div>
							<div class="md:col-span-2">
								<Label class="mb-1 block text-[11px] text-muted-foreground">Line</Label>
								<Select
									value={cue.lineId || ''}
									options={lineOptions}
									ariaLabel="SFX line link"
									onchange={(v) => {
										cue.lineId = v || null;
										onDirty();
									}}
								/>
							</div>
							<div class="md:col-span-1">
								<Label class="mb-1 block text-[11px] text-muted-foreground">@word</Label>
								<Input bind:value={cue.triggerWord} oninput={onDirty} class="h-8 font-mono text-[11px]" />
							</div>
							<div class="md:col-span-1">
								<Label class="mb-1 block text-[11px] text-muted-foreground">Vol</Label>
								<Input
									type="number"
									step="0.05"
									min="0.1"
									max="1"
									value={String(cue.volume)}
									oninput={(e) => {
										cue.volume = Number((e.currentTarget as HTMLInputElement).value);
										onDirty();
									}}
									class="h-8 font-mono text-[11px] tabular-nums"
								/>
							</div>
							<div class="flex items-end gap-1.5 md:col-span-4">
								<div class="flex-1">
									<Label class="mb-1 block text-[11px] text-muted-foreground">Synthesis Prompt / Description</Label>
									<Input bind:value={cue.prompt} oninput={onDirty} class="h-8 text-xs" placeholder="Crisp brass fail / paper peel / low boom..." />
								</div>
								<Button variant="ghost" size="icon-sm" onclick={() => removeSfx(idx)} aria-label="Delete SFX cue">
									<Trash2 aria-hidden="true" class="size-3.5 text-muted-foreground" />
								</Button>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</Card.Content>
	</Card.Root>

	<!-- Visual Direction & Palette -->
	<Card.Root>
		<Card.Header class="pb-3">
			<div class="flex items-center gap-2">
				<Palette aria-hidden="true" class="size-4 text-primary" />
				<div>
					<Card.Title class="text-base">Visual Direction & Palette (GiveMotion Ready)</Card.Title>
					<Card.Description class="text-xs">
						Subject-matched hex palette + built-in fonts so Stage 5 renders identically with zero network font drift.
					</Card.Description>
				</div>
			</div>
		</Card.Header>
		<Card.Content class="flex flex-col gap-5">
			<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">Visual Style</Label>
					<Select
						value={doc.avBlueprint.visual.style}
						options={styleOptions}
						ariaLabel="Visual style"
						onchange={(v) => {
							doc.avBlueprint.visual.style = v;
							onDirty();
						}}
					/>
				</div>
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">Palette Name</Label>
					<Input bind:value={doc.avBlueprint.visual.paletteName} oninput={onDirty} placeholder="Medieval Parchment & Crimson" />
				</div>
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">FPS (9:16 1080×1920)</Label>
					<Select
						value={String(doc.avBlueprint.visual.fps)}
						options={fpsOptions}
						ariaLabel="Frame rate"
						onchange={(v) => {
							doc.avBlueprint.visual.fps = Number(v) === 60 ? 60 : 30;
							onDirty();
						}}
					/>
				</div>
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">Caption Position</Label>
					<Select
						value={doc.avBlueprint.visual.captions.position}
						options={captionPosOptions}
						ariaLabel="Caption position"
						onchange={(v) => {
							doc.avBlueprint.visual.captions.position = v as 'bottom' | 'center' | 'top';
							onDirty();
						}}
					/>
				</div>
			</div>

			<!-- Color Swatch Strip -->
			<div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
				{#each paletteKeys as p (p.key)}
					<div class="flex flex-col gap-1.5 rounded-lg border border-border bg-background/50 p-2.5">
						<div class="flex items-center justify-between gap-2">
							<span class="text-[11px] font-medium text-foreground">{p.label}</span>
							<input
								type="color"
								aria-label="{p.label} color picker"
								value={doc.avBlueprint.visual.palette[p.key]}
								oninput={(e) => {
									doc.avBlueprint.visual.palette[p.key] = (e.currentTarget as HTMLInputElement).value;
									onDirty();
								}}
								class="size-6 cursor-pointer rounded border-0 bg-transparent p-0"
							/>
						</div>
						<Input
							value={doc.avBlueprint.visual.palette[p.key]}
							oninput={(e) => {
								doc.avBlueprint.visual.palette[p.key] = (e.currentTarget as HTMLInputElement).value;
								onDirty();
							}}
							class="h-7 font-mono text-[11px]"
						/>
					</div>
				{/each}
			</div>

			<!-- Typography & Captions -->
			<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">Display Font</Label>
					<Select
						value={doc.avBlueprint.visual.typography.displayFont}
						options={fontOptions}
						ariaLabel="Display font"
						onchange={(v) => {
							doc.avBlueprint.visual.typography.displayFont = v;
							onDirty();
						}}
					/>
				</div>
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">Body Font</Label>
					<Select
						value={doc.avBlueprint.visual.typography.bodyFont}
						options={fontOptions}
						ariaLabel="Body font"
						onchange={(v) => {
							doc.avBlueprint.visual.typography.bodyFont = v;
							onDirty();
						}}
					/>
				</div>
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">Words / Caption Line</Label>
					<Input
						type="number"
						min="2"
						max="7"
						value={String(doc.avBlueprint.visual.captions.wordsPerLine)}
						oninput={(e) => {
							doc.avBlueprint.visual.captions.wordsPerLine = Number((e.currentTarget as HTMLInputElement).value) || 4;
							onDirty();
						}}
						class="h-9 font-mono text-xs tabular-nums"
					/>
				</div>
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">Bottom Offset (px)</Label>
					<Input
						type="number"
						min="120"
						max="900"
						value={String(doc.avBlueprint.visual.captions.bottomOffsetPx)}
						oninput={(e) => {
							doc.avBlueprint.visual.captions.bottomOffsetPx = Number((e.currentTarget as HTMLInputElement).value) || 410;
							onDirty();
						}}
						class="h-9 font-mono text-xs tabular-nums"
					/>
				</div>
				<div class="flex items-end pb-2">
					<label class="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
						<Checkbox
							bind:checked={doc.avBlueprint.visual.captions.enabled}
							onchange={onDirty}
						/>
						Burned-in captions
					</label>
				</div>
			</div>

			<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">Lighting / Atmosphere Note</Label>
					<Input bind:value={doc.avBlueprint.visual.lightingNote} oninput={onDirty} placeholder="e.g. Flickering overhead fluorescent + wet asphalt reflection" />
				</div>
				<div>
					<Label class="mb-1 block text-[11px] text-muted-foreground">Thumbnail Concept (2–5 words)</Label>
					<Input bind:value={doc.avBlueprint.visual.thumbnailConcept} oninput={onDirty} placeholder="e.g. Crowd silhouette, bold stamp: 'STOP DANCING'" />
				</div>
			</div>
		</Card.Content>
	</Card.Root>

	<!-- Per-Scene Shot List -->
	<Card.Root>
		<Card.Header class="flex-row flex-wrap items-center justify-between gap-2 pb-3">
			<div class="flex items-center gap-2">
				<Film aria-hidden="true" class="size-4 text-primary" />
				<div>
					<Card.Title class="text-base">Per-Scene Shot List ({doc.avBlueprint.visual.scenes.length})</Card.Title>
					<Card.Description class="text-xs">
						Mapped directly to Scene #s from Step 2 with auto-calculated time windows.
					</Card.Description>
				</div>
			</div>
			<Button variant="outline" size="sm" onclick={addScene}>
				<Plus data-icon="inline-start" aria-hidden="true" />
				Add Scene
			</Button>
		</Card.Header>
		<Card.Content>
			{#if doc.avBlueprint.visual.scenes.length === 0}
				<p class="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
					No scene shot briefs yet. Click <span class="font-medium text-foreground">Auto-Generate AV Blueprint</span> above.
				</p>
			{:else}
				<div class="flex flex-col gap-3">
					{#each doc.avBlueprint.visual.scenes as scene, idx (scene.sceneId + '-' + idx)}
						{@const range = metrics.sceneRanges[scene.sceneId]}
						<div class="rounded-lg border border-border bg-background/50 p-3.5">
							<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
								<div class="flex flex-wrap items-center gap-2">
									<Badge variant="outline" class="font-mono">S{scene.sceneId}</Badge>
									{#if range}
										<span class="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
											{formatSec(range.startSec)} → {formatSec(range.endSec)} · {range.lineCount} line{range.lineCount === 1 ? '' : 's'}
										</span>
									{/if}
								</div>
								<Button variant="ghost" size="icon-sm" onclick={() => removeScene(idx)} aria-label="Delete scene">
									<Trash2 aria-hidden="true" class="size-3.5 text-muted-foreground" />
								</Button>
							</div>
							<div class="grid grid-cols-1 gap-3 md:grid-cols-12">
								<div class="md:col-span-4">
									<Label class="mb-1 block text-[11px] text-muted-foreground">Scene Title</Label>
									<Input bind:value={scene.title} oninput={onDirty} class="h-8 text-xs" />
								</div>
								<div class="md:col-span-2">
									<Label class="mb-1 block text-[11px] text-muted-foreground">Camera</Label>
									<Select
										value={scene.cameraMove}
										options={cameraOptions}
										ariaLabel="Camera move"
										onchange={(v) => {
											scene.cameraMove = v as CameraMove;
											onDirty();
										}}
									/>
								</div>
								<div class="md:col-span-2">
									<Label class="mb-1 block text-[11px] text-muted-foreground">Energy</Label>
									<Select
										value={scene.motionEnergy}
										options={energyOptions}
										ariaLabel="Motion energy"
										onchange={(v) => {
											scene.motionEnergy = v as MotionEnergy;
											onDirty();
										}}
									/>
								</div>
								<div class="md:col-span-2">
									<Label class="mb-1 block text-[11px] text-muted-foreground">Transition In</Label>
									<Input bind:value={scene.transitionIn} oninput={onDirty} class="h-8 font-mono text-[11px]" />
								</div>
								<div class="md:col-span-2">
									<Label class="mb-1 block text-[11px] text-muted-foreground">Focal Word</Label>
									<Input bind:value={scene.focalWord} oninput={onDirty} class="h-8 text-xs" />
								</div>
								<div class="md:col-span-6">
									<Label class="mb-1 block text-[11px] text-muted-foreground">Hero Visual / Prop</Label>
									<Textarea rows={2} bind:value={scene.heroVisual} oninput={onDirty} class="text-xs" />
								</div>
								<div class="md:col-span-6">
									<Label class="mb-1 block text-[11px] text-muted-foreground">Layout & Animation Action</Label>
									<Textarea rows={2} bind:value={scene.layoutAction} oninput={onDirty} class="text-xs" />
								</div>
								<div class="md:col-span-12">
									<Label class="mb-1 block text-[11px] text-muted-foreground">GiveMotion Choreography Note</Label>
									<Input bind:value={scene.notes} oninput={onDirty} class="h-8 text-xs" />
								</div>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</Card.Content>
	</Card.Root>

	{#if doc.avBlueprint.skillsUsed.length > 0 || doc.avBlueprint.modelUsed}
		<div class="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
			{#if doc.avBlueprint.modelUsed}
				<span class="font-mono">Model: {doc.avBlueprint.modelUsed}</span>
			{/if}
			{#if doc.avBlueprint.skillsUsed.length > 0}
				<span>· Skills:</span>
				{#each doc.avBlueprint.skillsUsed as sk (sk)}
					<Badge variant="muted" class="font-mono text-[10px] font-normal">{sk}</Badge>
				{/each}
			{/if}
		</div>
	{/if}
</div>
