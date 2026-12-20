import type {
	AvBlueprintSection,
	ChannelFormat,
	ComputedLineTiming,
	ComputedScriptMetrics,
	HookFormula,
	NarrationLine,
	ProductionDocument,
	ScriptLintIssue,
	TtsEngineId,
	VoiceFxPreset
} from '$lib/types/production';

export const INSTALLED_KOKORO_VOICES: Array<{ id: string; label: string; group: string }> = [
	{ id: 'am_michael', label: 'am_michael — Warm Science Host (US M)', group: 'American Male' },
	{ id: 'am_adam', label: 'am_adam — Grounded Casual Clerk (US M)', group: 'American Male' },
	{ id: 'am_onyx', label: 'am_onyx — Deep Resonant / Entity (US M)', group: 'American Male' },
	{ id: 'am_echo', label: 'am_echo — Crisp Explainer (US M)', group: 'American Male' },
	{ id: 'am_eric', label: 'am_eric — Calm Documentary (US M)', group: 'American Male' },
	{ id: 'am_fenrir', label: 'am_fenrir — Dramatic Trailer (US M)', group: 'American Male' },
	{ id: 'am_liam', label: 'am_liam — Young Conversational (US M)', group: 'American Male' },
	{ id: 'am_puck', label: 'am_puck — Witty Energetic (US M)', group: 'American Male' },
	{ id: 'bm_lewis', label: 'bm_lewis — Dry British Deadpan (UK M)', group: 'British Male' },
	{ id: 'bm_george', label: 'bm_george — Classic Narrator (UK M)', group: 'British Male' },
	{ id: 'bm_fable', label: 'bm_fable — Storybook Host (UK M)', group: 'British Male' },
	{ id: 'bm_daniel', label: 'bm_daniel — News/Essay (UK M)', group: 'British Male' },
	{ id: 'af_heart', label: 'af_heart — Warm Friendly (US F)', group: 'American Female' },
	{ id: 'af_bella', label: 'af_bella — Clear Expressive (US F)', group: 'American Female' },
	{ id: 'af_nova', label: 'af_nova — Bright Punchy (US F)', group: 'American Female' },
	{ id: 'af_sarah', label: 'af_sarah — Steady Informative (US F)', group: 'American Female' },
	{ id: 'af_sky', label: 'af_sky — Light Airy (US F)', group: 'American Female' },
	{ id: 'af_nicole', label: 'af_nicole — Soft Whisper-Friendly (US F)', group: 'American Female' },
	{ id: 'af_alloy', label: 'af_alloy — Neutral Clean (US F)', group: 'American Female' },
	{ id: 'af_aoede', label: 'af_aoede — Warm Poetic (US F)', group: 'American Female' },
	{ id: 'af_jessica', label: 'af_jessica — Crisp Direct (US F)', group: 'American Female' },
	{ id: 'af_kore', label: 'af_kore — Sharp Editorial (US F)', group: 'American Female' },
	{ id: 'af_river', label: 'af_river — Smooth Narrative (US F)', group: 'American Female' },
	{ id: 'bf_emma', label: 'bf_emma — Polished Host (UK F)', group: 'British Female' },
	{ id: 'bf_alice', label: 'bf_alice — Crisp Documentary (UK F)', group: 'British Female' },
	{ id: 'bf_isabella', label: 'bf_isabella — Calm Storytelling (UK F)', group: 'British Female' },
	{ id: 'bf_lily', label: 'bf_lily — Dry Playful (UK F)', group: 'British Female' }
];

export const GEMINI_TTS_MODELS: Array<{ id: string; label: string }> = [
	{ id: 'google/gemini-3.8-flash-lite-tts', label: 'Gemini 3.8 Flash-Lite TTS (Supports style instructions)' },
	{ id: 'google/gemini-2.5-flash-preview-tts', label: 'Gemini 2.5 Flash Preview TTS' }
];

export const GEMINI_TTS_VOICES: Array<{ id: string; label: string; group: string }> = [
	{ id: 'Puck', label: 'Puck — Upbeat, witty, conversational', group: 'Gemini Expressive' },
	{ id: 'Charon', label: 'Charon — Informative, deep, steady', group: 'Gemini Expressive' },
	{ id: 'Kore', label: 'Kore — Firm, clear narrator', group: 'Gemini Expressive' },
	{ id: 'Fenrir', label: 'Fenrir — Excitable, punchy energy', group: 'Gemini Expressive' },
	{ id: 'Aoede', label: 'Aoede — Breezy, natural storytelling', group: 'Gemini Expressive' },
	{ id: 'Orus', label: 'Orus — Crisp, grounded deadpan', group: 'Gemini Expressive' },
	{ id: 'Zephyr', label: 'Zephyr — Bright, warm host', group: 'Gemini Expressive' },
	{ id: 'Leda', label: 'Leda — Youthful, agile delivery', group: 'Gemini Expressive' },
	{ id: 'Algenib', label: 'Algenib — Gravelly, eerie / monster', group: 'Gemini Expressive' },
	{ id: 'Sulafat', label: 'Sulafat — Warm, smooth documentary', group: 'Gemini Expressive' }
];

export const EDGE_TTS_VOICES: Array<{ id: string; label: string; group: string }> = [
	{ id: 'en-US-AndrewMultilingualNeural', label: 'Andrew (US M) — Natural clerk / host', group: 'Edge Neural' },
	{ id: 'en-US-ChristopherNeural', label: 'Christopher (US M) — Deep / entity', group: 'Edge Neural' },
	{ id: 'en-US-BrianMultilingualNeural', label: 'Brian (US M) — Warm explainer', group: 'Edge Neural' },
	{ id: 'en-US-AvaMultilingualNeural', label: 'Ava (US F) — Expressive host', group: 'Edge Neural' },
	{ id: 'en-US-EmmaMultilingualNeural', label: 'Emma (US F) — Friendly narrator', group: 'Edge Neural' },
	{ id: 'en-GB-RyanNeural', label: 'Ryan (UK M) — Dry British', group: 'Edge Neural' },
	{ id: 'en-GB-SoniaNeural', label: 'Sonia (UK F) — Crisp British', group: 'Edge Neural' }
];

export const QWEN_TTS_MODELS: Array<{ id: string; label: string }> = [
	{ id: 'qwen3-tts-1.7b:q5_k', label: 'Qwen3-TTS 1.7B Q5_K (Local GPU · 1.57 GB · Emotion instructions)' }
];

export const QWEN_TTS_VOICES: Array<{ id: string; label: string; group: string }> = [
	{ id: 'ryan', label: 'ryan — Clear expressive host (EN M)', group: 'Qwen3 Local' },
	{ id: 'aiden', label: 'aiden — Calm conversational (EN M)', group: 'Qwen3 Local' },
	{ id: 'dylan', label: 'dylan — Grounded natural (M)', group: 'Qwen3 Local' },
	{ id: 'eric', label: 'eric — Deep narrative (M)', group: 'Qwen3 Local' },
	{ id: 'serena', label: 'serena — Warm clear host (F)', group: 'Qwen3 Local' },
	{ id: 'vivian', label: 'vivian — Crisp direct (F)', group: 'Qwen3 Local' },
	{ id: 'ono_anna', label: 'ono_anna — Soft character (F)', group: 'Qwen3 Local' },
	{ id: 'sohee', label: 'sohee — Bright expressive (F)', group: 'Qwen3 Local' },
	{ id: 'uncle_fu', label: 'uncle_fu — Older gravelly character (M)', group: 'Qwen3 Local' }
];

export function voicesForEngine(engine: TtsEngineId): Array<{ id: string; label: string; group: string }> {
	if (engine === 'gemini-tts') return GEMINI_TTS_VOICES;
	if (engine === 'qwen3-tts') return QWEN_TTS_VOICES;
	if (engine === 'edge-tts') return EDGE_TTS_VOICES;
	return INSTALLED_KOKORO_VOICES;
}

export function defaultVoiceForEngine(engine: TtsEngineId, speakerId = ''): string {
	const isEntity = speakerId.toLowerCase().includes('entity');
	if (engine === 'gemini-tts') return isEntity ? 'Algenib' : 'Puck';
	if (engine === 'qwen3-tts') return isEntity ? 'eric' : 'ryan';
	if (engine === 'edge-tts') return isEntity ? 'en-US-ChristopherNeural' : 'en-US-AndrewMultilingualNeural';
	return isEntity ? 'am_onyx' : 'am_michael';
}

export const VOICE_FX_PRESETS: Record<VoiceFxPreset, { label: string; filter: string; description: string }> = {
	clean_warm: {
		label: 'Clean Warm (-16 LUFS)',
		filter: 'loudnorm=I=-16:TP=-1.5:LRA=7',
		description: 'Normalized single-host explainer voice.'
	},
	whisper_close_mic: {
		label: 'Whisper Close-Mic',
		filter: 'highpass=f=180,acompressor=threshold=-22dB:ratio=3:attack=5:release=60,volume=0.86',
		description: 'Tight close-mic compression for tense whisper beats.'
	},
	entity_deep_reverb: {
		label: 'Entity Deep + Cavern Reverb',
		filter: 'apad=pad_dur=0.35,asetrate=24000*0.84,aresample=24000,atempo=1.12,lowpass=f=2600,aecho=0.85:0.75:42|88:0.30|0.18,loudnorm=I=-16:TP=-1.5:LRA=7',
		description: 'Pitched-down low-pass voice with cavernous echo.'
	},
	radio_static: {
		label: 'Radio / Intercom Bandpass',
		filter: 'highpass=f=320,lowpass=f=3200,acompressor=threshold=-20dB:ratio=4,volume=0.92',
		description: 'Hotline, walkie-talkie, or intercom speaker effect.'
	},
	custom: {
		label: 'Custom FFmpeg Chain',
		filter: '',
		description: 'Provide a custom -af filter graph.'
	}
};

export const GIVEMOTION_FONTS = [
	'Space Grotesk',
	'Inter',
	'Bebas Neue',
	'Playfair Display',
	'JetBrains Mono',
	'Nunito',
	'Caveat'
] as const;

export const HOOK_FORMULA_LABELS: Record<HookFormula, string> = {
	curiosity_gap: 'Curiosity Gap',
	visual_first: 'Visual-First',
	controversy: 'Controversy',
	callout: 'Callout',
	transformation: 'Transformation',
	list_tease: 'List Tease'
};

export function countWords(text: string): number {
	const cleaned = (text || '').replace(/[—–…]/g, ' ').trim();
	if (!cleaned) return 0;
	return cleaned.split(/\s+/).filter(Boolean).length;
}

export function flattenNarrationText(lines: NarrationLine[]): string {
	return lines
		.map((l) => l.text.trim())
		.filter(Boolean)
		.join(' ');
}

export function formatSec(sec: number): string {
	const safe = Math.max(0, sec);
	const mins = Math.floor(safe / 60);
	const rem = safe - mins * 60;
	return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export function computeScriptMetrics(lines: NarrationLine[], outroHoldSec = 0.6): ComputedScriptMetrics {
	const BASE_WPM = 152; // Kokoro ONNX measured baseline at speed=1.0
	const LEAD_IN_SEC = 0.18;
	const TAIL_SEC = Math.max(0.1, Math.min(8, Number(outroHoldSec) || 0.6));

	let cursor = LEAD_IN_SEC;
	let totalWords = 0;
	let totalSpeakSec = 0;
	let ostCovered = 0;
	const lineTimings: ComputedLineTiming[] = [];
	const sceneRanges: Record<number, { startSec: number; endSec: number; lineCount: number }> = {};

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const wc = countWords(line.text);
		const speed = Math.max(0.65, Math.min(1.6, Number(line.speed) || 1.14));
		const leadIn = Math.max(0, Math.min(6, Number(line.leadInSec ?? 0)));
		const pause = Math.max(0, Math.min(6, Number(line.pauseAfterSec ?? 0.24)));
		const speakDurSec = wc > 0 ? Math.max(0.45, (wc / ((BASE_WPM * speed) / 60))) : 0;

		cursor += leadIn;
		const startSec = Number(cursor.toFixed(2));
		const endSec = Number((cursor + speakDurSec).toFixed(2));
		cursor = endSec + pause;

		totalWords += wc;
		totalSpeakSec += speakDurSec;
		if (line.onScreenText?.trim()) ostCovered += 1;

		lineTimings.push({
			lineId: line.id,
			index: i,
			startSec,
			endSec,
			speakDurSec: Number(speakDurSec.toFixed(2)),
			pauseAfterSec: pause,
			wordCount: wc
		});

		const sid = Number(line.sceneId) || 1;
		if (!sceneRanges[sid]) {
			sceneRanges[sid] = { startSec, endSec: Number((endSec + pause).toFixed(2)), lineCount: 1 };
		} else {
			sceneRanges[sid].endSec = Number((endSec + pause).toFixed(2));
			sceneRanges[sid].lineCount += 1;
		}
	}

	const sceneIds = Object.keys(sceneRanges).map(Number);
	const estimatedDurationSec =
		lines.length > 0 ? Number((cursor + TAIL_SEC).toFixed(1)) : 0;
	const effectiveWpm =
		totalSpeakSec > 0 ? Math.round((totalWords / totalSpeakSec) * 60) : 0;
	const avgSceneSec =
		sceneIds.length > 0 ? Number((estimatedDurationSec / sceneIds.length).toFixed(1)) : 0;
	const hookWordCount = lines.length > 0 ? countWords(lines[0].text) : 0;
	const ostCoveragePct =
		lines.length > 0 ? Math.round((ostCovered / lines.length) * 100) : 0;

	return {
		lineTimings,
		totalWords,
		estimatedDurationSec,
		effectiveWpm,
		sceneCount: sceneIds.length,
		avgSceneSec,
		hookWordCount,
		ostCoveragePct,
		sceneRanges
	};
}

const SLOP_WORDS = [
	'delve',
	'tapestry',
	'testament',
	'realm',
	'embark',
	'beacon',
	'multifaceted',
	'paradigm',
	'myriad',
	'plethora',
	'meticulous',
	'intricate',
	'interplay',
	'seamless',
	'effortless',
	'cutting-edge',
	'revolutionary',
	'transformative',
	'game-changer',
	'game-changing',
	'unleash',
	'unlock',
	'elevate',
	'empower',
	'harness',
	'supercharge',
	'turbocharge',
	'leverage',
	'robust',
	'nestled',
	'unparalleled',
	'unrivalled'
];

const SLOP_PHRASES = [
	'did you know',
	'hey guys',
	'in this video',
	"here's the thing",
	'let that sink in',
	'little did they know',
	"in today's fast-paced world",
	'unlock the power of',
	'say goodbye to',
	'like and subscribe',
	'smash that like'
];

const BANNED_NAMES = ['priya', 'marcus', 'lena', 'elara', 'acme', 'northwind', 'kestrel', 'halcyon', 'fieldnote'];

export const PLACEHOLDER_SOURCES = new Set([
	'peer-reviewed journal',
	'museum archive',
	'noaa',
	'nasa',
	'noaa / nasa / peer-reviewed journal / museum archive'
]);

export function isPlaceholderSource(source: string): boolean {
	return PLACEHOLDER_SOURCES.has((source || '').trim().toLowerCase());
}

function shortStableHash(input: string): string {
	// Deterministic 32-bit FNV-1a hex hash (isomorphic for browser + Node)
	let h = 0x811c9dc5;
	for (let i = 0; i < input.length; i++) {
		h ^= input.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return (h >>> 0).toString(16).padStart(8, '0');
}

export function computeBriefHash(brief: ProductionDocument['brief']): string {
	const sources = [...(brief.verifiedSources || [])]
		.map((s) => s.trim())
		.filter(Boolean)
		.sort();
	return shortStableHash(
		JSON.stringify({
			title: (brief.title || '').trim(),
			subject: (brief.subject || '').trim(),
			angle: (brief.angle || '').trim(),
			format: brief.format,
			targetDurationSec: Number(brief.targetDurationSec || 40),
			hasHumor: Boolean(brief.hasHumor),
			winningVote: (brief.winningVote || '').trim(),
			customDirectives: (brief.customDirectives || '').trim(),
			verifiedSources: sources
		})
	);
}

export function computeNarrationHash(narration: ProductionDocument['narration']): string {
	return shortStableHash(
		JSON.stringify(
			(narration.lines || []).map((l) => ({
				id: l.id,
				sceneId: Number(l.sceneId || 1),
				role: l.role,
				speaker: l.speaker,
				delivery: l.delivery,
				text: (l.text || '').trim(),
				onScreenText: (l.onScreenText || '').trim(),
				speed: Number(l.speed || 1.14).toFixed(2),
				leadInSec: Number(l.leadInSec ?? 0).toFixed(2),
				pauseAfterSec: Number(l.pauseAfterSec ?? 0.24).toFixed(2)
			}))
		)
	);
}

export function computeAudioPlanHash(avBlueprint: ProductionDocument['avBlueprint']): string {
	const audio = avBlueprint.audioEngine || ({} as ProductionDocument['avBlueprint']['audioEngine']);
	return shortStableHash(
		JSON.stringify({
			masterLoudnessLufs: Number(audio.masterLoudnessLufs ?? -16),
			sampleRateHz: Number(audio.sampleRateHz ?? 48000),
			whisperModel: audio.whisperModel || 'base.en',
			speakers: (audio.speakers || []).map((s) => ({
				speakerId: s.speakerId,
				engine: s.engine,
				voiceId: s.voiceId,
				baseSpeed: Number(s.baseSpeed || 1.14).toFixed(2),
				fxPreset: s.fxPreset,
				customFfmpegAf: s.customFfmpegAf || '',
				geminiModel: s.geminiModel || '',
				qwenModel: s.qwenModel || ''
			})),
			music: avBlueprint.music || null,
			sfx: (avBlueprint.sfx || []).map((c) => ({
				id: c.id,
				fileName: c.fileName,
				category: c.category,
				lineId: c.lineId || null,
				triggerWord: c.triggerWord || '',
				offsetSec: Number(c.offsetSec || 0),
				volume: Number(c.volume || 0),
				durationSec: Number(c.durationSec || 0),
				prompt: c.prompt || ''
			}))
		})
	);
}

export function computeBlueprintHash(avBlueprint: ProductionDocument['avBlueprint']): string {
	const {
		modelUsed: _modelUsed,
		skillsUsed: _skillsUsed,
		generatedAt: _generatedAt,
		locked: _locked,
		basedOnNarrationHash: _basedOnNarrationHash,
		lastAiUsage: _lastAiUsage,
		...rest
	} = avBlueprint as ProductionDocument['avBlueprint'] & Record<string, unknown>;
	return shortStableHash(JSON.stringify(rest));
}

export function isNarrationStale(doc: ProductionDocument): boolean {
	if (!doc.narration.lines.length) return false;
	if (!doc.narration.basedOnBriefHash) return false;
	return doc.narration.basedOnBriefHash !== computeBriefHash(doc.brief);
}

export function isAvBlueprintStale(doc: ProductionDocument): boolean {
	if (!doc.avBlueprint.visual.scenes.length) return false;
	if (!doc.avBlueprint.basedOnNarrationHash) return false;
	return doc.avBlueprint.basedOnNarrationHash !== computeNarrationHash(doc.narration);
}

export function lintNarration(
	doc: ProductionDocument,
	metrics?: ComputedScriptMetrics
): ScriptLintIssue[] {
	const issues: ScriptLintIssue[] = [];
	const m = metrics || computeScriptMetrics(doc.narration.lines);
	const lines = doc.narration.lines;

	// Fact-grounding checks apply even before script generation so placeholder sources get caught immediately
	if (doc.brief.format === 'facts_explainer') {
		const placeholderHits = doc.brief.verifiedSources.filter((s) => isPlaceholderSource(s));
		if (placeholderHits.length > 0) {
			issues.push({
				id: 'placeholder-sources',
				severity: 'error',
				category: 'facts',
				message: `Placeholder source label(s) found (${placeholderHits.join(', ')}). Run Web Fact-Check to replace with real citations.`
			});
		}
	}

	if (lines.length === 0) {
		issues.push({
			id: 'empty-script',
			severity: 'info',
			category: 'pacing',
			message: 'No narration lines yet. Auto-generate with AI or add lines manually.'
		});
		return issues;
	}

	// Hook checks
	const firstLine = lines[0];
	const hookWc = countWords(firstLine.text);
	if (hookWc > 14) {
		issues.push({
			id: 'hook-length',
			severity: 'warning',
			category: 'hook',
			lineId: firstLine.id,
			message: `Opening line is ${hookWc} words. Keep spoken hooks under 12 words to clear the 0–3s window.`
		});
	}
	if (!firstLine.onScreenText?.trim()) {
		issues.push({
			id: 'hook-ost',
			severity: 'warning',
			category: 'captions',
			lineId: firstLine.id,
			message: 'Opening line is missing muted-first on-screen text (OST). ~80% of Shorts start on mute.'
		});
	} else if (countWords(firstLine.onScreenText) > 8) {
		issues.push({
			id: 'hook-ost-long',
			severity: 'warning',
			category: 'captions',
			lineId: firstLine.id,
			message: `Opening OST is ${countWords(firstLine.onScreenText)} words. Target 3–7 punchy words.`
		});
	}

	// Per-line anti-slop & cliché checks
	let emDashCount = 0;
	for (const line of lines) {
		const lower = line.text.toLowerCase();
		emDashCount += (line.text.match(/—/g) || []).length;

		for (const word of SLOP_WORDS) {
			const re = new RegExp(`\\b${word}\\b`, 'i');
			if (re.test(lower)) {
				issues.push({
					id: `slop-${line.id}-${word}`,
					severity: 'error',
					category: 'slop',
					lineId: line.id,
					message: `AI tell word "${word}" in line "${line.text.slice(0, 44)}…". Replace with a concrete noun or plain verb.`
				});
			}
		}

		for (const phrase of SLOP_PHRASES) {
			if (lower.includes(phrase)) {
				issues.push({
					id: `phrase-${line.id}-${phrase}`,
					severity: 'error',
					category: 'slop',
					lineId: line.id,
					message: `Cliché phrase "${phrase}" detected. Cut throat-clearing and open directly on signal.`
				});
			}
		}

		for (const name of BANNED_NAMES) {
			const re = new RegExp(`\\b${name}\\b`, 'i');
			if (re.test(lower)) {
				issues.push({
					id: `name-${line.id}-${name}`,
					severity: 'warning',
					category: 'slop',
					lineId: line.id,
					message: `Overused AI cast name "${name}". Swap for a grounded, less generic name.`
				});
			}
		}

		if (line.onScreenText && countWords(line.onScreenText) > 9) {
			issues.push({
				id: `ost-long-${line.id}`,
				severity: 'info',
				category: 'captions',
				lineId: line.id,
				message: `OST line has ${countWords(line.onScreenText)} words; short overlay beats read faster on mobile.`
			});
		}
	}

	if (emDashCount > 3) {
		issues.push({
			id: 'em-dash-density',
			severity: 'warning',
			category: 'slop',
			message: `Heavy em-dash usage (${emDashCount} across script). Mix colons, periods, or shorter sentences.`
		});
	}

	// Duration & pacing checks
	const target = doc.brief.targetDurationSec || 40;
	if (m.estimatedDurationSec > target + 12) {
		issues.push({
			id: 'runtime-over',
			severity: 'warning',
			category: 'pacing',
			message: `Estimated runtime (${m.estimatedDurationSec}s) runs ${Math.round(m.estimatedDurationSec - target)}s over your ${target}s target. Trim filler lines or raise speed.`
		});
	} else if (m.estimatedDurationSec < Math.max(15, target - 16)) {
		issues.push({
			id: 'runtime-under',
			severity: 'info',
			category: 'pacing',
			message: `Estimated runtime (${m.estimatedDurationSec}s) is well under your ${target}s target. Fine for high-completion Shorts if the payoff lands.`
		});
	}

	if (m.avgSceneSec > 7.5 && m.sceneCount > 0) {
		issues.push({
			id: 'scene-hold-long',
			severity: 'warning',
			category: 'pacing',
			message: `Average scene lasts ${m.avgSceneSec}s. Plan sub-beats/camera shifts every 2–4s to prevent retention cliffs.`
		});
	}

	if (m.ostCoveragePct < 60) {
		issues.push({
			id: 'ost-coverage-low',
			severity: 'info',
			category: 'captions',
			message: `Only ${m.ostCoveragePct}% of lines have muted-first on-screen text overlays.`
		});
	}

	// Fact-grounding checks for non-fiction channels (placeholder hits already checked above)
	if (doc.brief.format === 'facts_explainer') {
		const realSources = doc.brief.verifiedSources.filter(
			(s) => s.trim() && !isPlaceholderSource(s)
		);
		const placeholderHits = doc.brief.verifiedSources.filter((s) => isPlaceholderSource(s));
		if (placeholderHits.length === 0 && realSources.length === 0) {
			issues.push({
				id: 'missing-sources',
				severity: 'warning',
				category: 'facts',
				message: 'No verified web sources attached yet. Run Web Fact-Check before locking a facts explainer.'
			});
		}
		const cautionCount = doc.narration.factChecks.filter((f) => f.status !== 'verified').length;
		if (cautionCount > 0) {
			issues.push({
				id: 'unverified-claims',
				severity: 'warning',
				category: 'facts',
				message: `${cautionCount} claim(s) flagged for manual fact-check before recording.`
			});
		}
	}

	// Serialized ending check
	if (doc.brief.format === 'serialized_interactive') {
		const hasChoices = Boolean(doc.narration.choices?.A?.trim() && doc.narration.choices?.B?.trim());
		if (!hasChoices) {
			issues.push({
				id: 'missing-ab-choices',
				severity: 'warning',
				category: 'ending',
				message: 'Interactive episodes need two equally chaotic A and B viewer vote options.'
			});
		}
	}

	return issues;
}

export function createDefaultAvBlueprint(
	format: ChannelFormat,
	narratorProfile = 'curious-science-host',
	resolution: [number, number] = [1080, 1920],
	fps = 30
): AvBlueprintSection {
	const isSerialized = format === 'serialized_interactive';
	return {
		locked: false,
		audioEngine: {
			masterLoudnessLufs: -16,
			truePeakDb: -1.5,
			sampleRateHz: 48000,
			whisperModel: 'base.en',
			speakers: isSerialized
				? [
						{
							speakerId: 'clerk',
							label: 'Protagonist / Clerk',
							engine: 'gemini-tts',
							voiceId: 'Puck',
							geminiModel: 'google/gemini-3.8-flash-lite-tts',
							baseSpeed: 1.14,
							fxPreset: 'clean_warm',
							notes: 'Deadpan relatable tension'
						},
						{
							speakerId: 'clerk_whisper',
							label: 'Protagonist (Whisper)',
							engine: 'gemini-tts',
							voiceId: 'Puck',
							geminiModel: 'google/gemini-3.8-flash-lite-tts',
							baseSpeed: 1.1,
							fxPreset: 'whisper_close_mic',
							notes: 'Panicked aside'
						},
						{
							speakerId: 'entity',
							label: 'Entity / Threat',
							engine: 'gemini-tts',
							voiceId: 'Algenib',
							geminiModel: 'google/gemini-3.8-flash-lite-tts',
							baseSpeed: 0.9,
							fxPreset: 'entity_deep_reverb',
							notes: 'Calm, eerie, low register'
						}
					]
				: [
						{
							speakerId: 'narrator',
							label: narratorProfile || 'Host Narrator',
							engine: 'gemini-tts',
							voiceId: 'Puck',
							geminiModel: 'google/gemini-3.8-flash-lite-tts',
							baseSpeed: 1.15,
							fxPreset: 'clean_warm',
							notes: 'Crisp, curious, slightly witty pacing'
						}
					]
		},
		music: {
			mode: isSerialized ? 'ambient_bed' : 'procedural_groove',
			mood: isSerialized ? 'tense low fluorescent hum + rain drone' : 'curious rhythmic pluck',
			bpm: isSerialized ? 92 : 120,
			musicalKey: isSerialized ? 'D minor' : 'A minor',
			chordProgression: isSerialized ? 'drone on D1/A1' : 'Am -> G -> F -> E7',
			baseVolume: isSerialized ? 0.24 : 0.28,
			duckRatio: 0.25,
			fadeInSec: 0.2,
			fadeOutSec: 1.0,
			pauseCue: {
				enabled: true,
				lineId: null,
				triggerWord: '',
				offsetSec: -0.25,
				durationSec: 0.85,
				duckToVolume: 0.08,
				reason: 'Brief silence drop right before the twist or punchline.'
			},
			notes: ''
		},
		sfx: [],
		visual: {
			style: isSerialized ? 'ps1-ps2-low-poly' : '2d-vector',
			lookId: isSerialized ? 'bold-pop' : 'editorial',
			motion: isSerialized
				? 'punchy: back.out(1.8), fast cover/push transitions on beats, pop and elastic landings'
				: 'calm and confident: out-quart 0.8-1.0s, mask-up lines, wipe/push transitions, slow camera push',
			paletteName: isSerialized ? 'Bold Pop' : 'Editorial',
			palette: isSerialized
				? {
						bg: '#fff7e8',
						surface: '#ffe8c2',
						ink: '#1a1a2e',
						accent: '#e11d74',
						secondary: '#2a6df4',
						danger: '#d62828'
					}
				: {
						bg: '#f3eee4',
						surface: '#fffaf0',
						ink: '#1b1a17',
						accent: '#c2410c',
						secondary: '#1e40af',
						danger: '#b91c1c'
					},
			typography: {
				displayFont: isSerialized ? 'Bebas Neue' : 'Playfair Display',
				bodyFont: 'Inter',
				monoFont: 'JetBrains Mono'
			},
			resolution,
			fps,
			captions: {
				enabled: true,
				wordsPerLine: 4,
				position: 'bottom',
				bottomOffsetPx: 410,
				accentHex: isSerialized ? '#e11d74' : '#c2410c'
			},
			scenes: [],
			lightingNote: '',
			thumbnailConcept: ''
		},
		skillsUsed: [],
		generatedAt: null
	};
}
