export type ChannelFormat = 'facts_explainer' | 'serialized_interactive' | 'general_shorts';

export type HookFormula =
	| 'curiosity_gap'
	| 'visual_first'
	| 'controversy'
	| 'callout'
	| 'transformation'
	| 'list_tease';

export type BeatRole =
	| 'hook'
	| 'setup'
	| 'escalation'
	| 'pivot'
	| 'twist'
	| 'punchline'
	| 'payoff'
	| 'loop'
	| 'cta_vote';

export type VoiceDelivery = 'normal' | 'deadpan' | 'excited' | 'whisper' | 'ominous' | 'sarcastic';

export type VoiceFxPreset =
	| 'clean_warm'
	| 'whisper_close_mic'
	| 'entity_deep_reverb'
	| 'radio_static'
	| 'custom';

export type MusicMode = 'procedural_groove' | 'soundfont_cinematic' | 'ambient_bed' | 'none';
export type SfxCategory = 'impact' | 'transition' | 'foley' | 'ui' | 'comedic' | 'sting';
export type MotionEnergy = 'calm' | 'brisk' | 'kinetic' | 'deadpan';
export type CameraMove = 'static' | 'push' | 'pull' | 'pan' | 'whip' | 'shake' | 'cut';

export interface HookVariant {
	id: string;
	formula: HookFormula;
	spoken: string;
	onScreenText: string;
	frameZeroVisual: string;
	rationale?: string;
}

export interface NarrationLine {
	id: string;
	sceneId: number;
	role: BeatRole;
	speaker: string;
	delivery: VoiceDelivery;
	text: string;
	onScreenText: string;
	directionNote: string;
	speed: number;
	leadInSec?: number;
	pauseAfterSec: number;
	emphasisWords?: string[];
}

export interface FactSource {
	title: string;
	url: string;
	snippet?: string;
	provider?: string;
	retrievedAt?: string;
	selected: boolean;
}

export interface FactCheckNote {
	claim: string;
	status: 'verified' | 'needs_check' | 'caution';
	note: string;
	sourceUrl?: string;
}

export interface ScriptBrief {
	locked?: boolean;
	title: string;
	subject: string;
	angle: string;
	format: ChannelFormat;
	narratorProfile: string;
	targetDurationSec: number;
	hasHumor: boolean;
	storyId?: string | null;
	winningVote?: string;
	customDirectives: string;
	researchQuery?: string;
	researchResults: FactSource[];
	verifiedSources: string[];
}

export interface NarrationSection {
	locked: boolean;
	basedOnBriefHash?: string | null;
	hookVariants: HookVariant[];
	selectedHookId: string | null;
	lines: NarrationLine[];
	outroHoldSec?: number;
	loopNote: string;
	choices?: { A: string; B: string } | null;
	ctaLine?: string;
	factChecks: FactCheckNote[];
	modelUsed?: string;
	skillsUsed: string[];
	generatedAt?: string | null;
}

export type TtsEngineId = 'gemini-tts' | 'qwen3-tts' | 'kokoro-onnx' | 'edge-tts';

export interface SpeakerVoiceSpec {
	speakerId: string;
	label: string;
	engine: TtsEngineId;
	voiceId: string;
	baseSpeed: number;
	fxPreset: VoiceFxPreset;
	customFfmpegAf?: string;
	geminiModel?: string;
	qwenModel?: string;
	edgePitch?: string;
	edgeRate?: string;
	notes?: string;
}

export interface MusicPauseCue {
	enabled: boolean;
	lineId?: string | null;
	triggerWord: string;
	offsetSec: number;
	durationSec: number;
	duckToVolume: number;
	reason: string;
}

export interface MusicPlan {
	mode: MusicMode;
	mood: string;
	bpm: number;
	musicalKey: string;
	chordProgression: string;
	baseVolume: number;
	duckRatio: number;
	fadeInSec: number;
	fadeOutSec: number;
	pauseCue: MusicPauseCue;
	notes: string;
}

export interface SfxCue {
	id: string;
	fileName: string;
	category: SfxCategory;
	lineId?: string | null;
	triggerWord: string;
	offsetSec: number;
	volume: number;
	durationSec: number;
	prompt: string;
}

export interface SceneShotPlan {
	sceneId: number;
	title: string;
	heroVisual: string;
	layoutAction: string;
	cameraMove: CameraMove;
	transitionIn: string;
	motionEnergy: MotionEnergy;
	focalWord: string;
	notes: string;
}

export interface VisualDirection {
	style: string;
	paletteName: string;
	palette: {
		bg: string;
		surface: string;
		ink: string;
		accent: string;
		secondary: string;
		danger: string;
	};
	typography: {
		displayFont: string;
		bodyFont: string;
		monoFont: string;
	};
	resolution: [number, number];
	fps: number;
	captions: {
		enabled: boolean;
		wordsPerLine: number;
		position: 'bottom' | 'center' | 'top';
		bottomOffsetPx: number;
		accentHex: string;
	};
	scenes: SceneShotPlan[];
	lightingNote?: string;
	thumbnailConcept?: string;
}

export interface AvBlueprintSection {
	locked: boolean;
	basedOnNarrationHash?: string | null;
	audioEngine: {
		masterLoudnessLufs: number;
		truePeakDb: number;
		sampleRateHz: number;
		whisperModel: 'base.en' | 'small.en' | 'tiny.en';
		speakers: SpeakerVoiceSpec[];
	};
	music: MusicPlan;
	sfx: SfxCue[];
	visual: VisualDirection;
	modelUsed?: string;
	skillsUsed: string[];
	generatedAt?: string | null;
}

export interface ProductionDocument {
	version: 1;
	projectId: string;
	channelId: string;
	updatedAt: string;
	brief: ScriptBrief;
	narration: NarrationSection;
	avBlueprint: AvBlueprintSection;
}

export interface ComputedLineTiming {
	lineId: string;
	index: number;
	startSec: number;
	endSec: number;
	speakDurSec: number;
	pauseAfterSec: number;
	wordCount: number;
}

export interface ComputedScriptMetrics {
	lineTimings: ComputedLineTiming[];
	totalWords: number;
	estimatedDurationSec: number;
	effectiveWpm: number;
	sceneCount: number;
	avgSceneSec: number;
	hookWordCount: number;
	ostCoveragePct: number;
	sceneRanges: Record<number, { startSec: number; endSec: number; lineCount: number }>;
}

export type LintSeverity = 'error' | 'warning' | 'info';

export interface ScriptLintIssue {
	id: string;
	severity: LintSeverity;
	category: 'slop' | 'hook' | 'pacing' | 'facts' | 'captions' | 'ending';
	message: string;
	lineId?: string;
}

export interface AudioLineMeta {
	lineId: string;
	fileName: string;
	url: string;
	engine: TtsEngineId;
	voiceId: string;
	durationSec: number;
	textHash: string;
	generatedAt: string;
	wordCount: number;
	stale: boolean;
}

export interface TimelineClipEntry {
	lineId: string;
	index: number;
	sceneId: number;
	speaker: string;
	role: BeatRole;
	text: string;
	file: string;
	leadInSec: number;
	startSec: number;
	endSec: number;
	durationSec: number;
	pauseAfterSec: number;
	engine: string;
	voiceId: string;
}

export interface TimelineSfxEntry {
	id: string;
	fileName: string;
	category: SfxCategory;
	timeSec: number;
	durationSec: number;
	volume: number;
	lineId?: string | null;
	triggerWord: string;
}

export interface TimelineManifest {
	version: 1;
	projectId: string;
	channelId: string;
	assembledAt: string;
	totalDurationSec: number;
	outroHoldSec: number;
	sceneCuts: Record<string, number>;
	clips: TimelineClipEntry[];
	sfx: TimelineSfxEntry[];
	silenceDrop?: {
		startSec: number;
		endSec: number;
		duckToVolume: number;
		reason: string;
	} | null;
	musicFile?: string | null;
	narrationFile: string;
	wordsFile: string;
}

export interface AudioStatusPayload {
	ok: boolean;
	lines: Record<string, AudioLineMeta>;
	timeline: TimelineManifest | null;
	masterNarrationUrl: string | null;
	musicUrl: string | null;
	musicFileName: string | null;
	sfxFiles: Array<{ fileName: string; url: string }>;
	wordsCount: number;
	hasAudio: boolean;
}

export interface StudioQueueItem {
	channelId: string;
	channelName: string;
	channelAvatarUrl: string | null;
	format: ChannelFormat;
	projectId: string;
	title: string;
	status: string;
	storyId?: string | null;
	hasProductionDoc: boolean;
	hasScript: boolean;
	scriptLocked: boolean;
	hasAvBlueprint: boolean;
	blueprintLocked: boolean;
	hasAudio: boolean;
	hasVideo: boolean;
	hasThumbnail: boolean;
	wordCount: number;
	estimatedDurationSec: number;
	verifiedSourceCount: number;
	youtubeId?: string | null;
	updatedAt?: string | null;
}
