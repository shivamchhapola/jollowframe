import fs from 'fs-extra';
import path from 'path';
import crypto from 'node:crypto';
import { checkGatewayHealth, getActiveGatewayConfig } from './gateways';
import { CHANNELS_DIR, findProjectThumbnailFile, isValidId, resolveSafeChild } from './paths';
import { formatSkillsPromptBlock, loadSkillsForStage } from './skills';
import { formatResearchContext } from './research';
import { getChannelAvatar } from '$lib/utils';
import { pickStageAutoModel, type GatewayModelStage } from '$lib/gateway-models';
import {
	VIDEO_LOOKS,
	getVideoLook,
	pickDefaultLookId,
	sanitizeCustomLook,
	type CustomLookPayload
} from '$lib/video-looks';
import {
	computeAudioPlanHash,
	computeBlueprintHash,
	computeBriefHash,
	computeNarrationHash,
	computeScriptMetrics,
	createDefaultAvBlueprint,
	defaultVoiceForEngine,
	EDGE_TTS_VOICES,
	flattenNarrationText,
	GEMINI_TTS_VOICES,
	GIVEMOTION_FONTS,
	INSTALLED_KOKORO_VOICES,
	isPlaceholderSource,
	QWEN_TTS_VOICES,
	VOICE_FX_PRESETS,
	voicesForEngine
} from '$lib/production-utils';
import type {
	AiCallRecord,
	AiUsage,
	AvBlueprintSection,
	BeatRole,
	CameraMove,
	ChannelFormat,
	FactCheckNote,
	HookFormula,
	HookVariant,
	MotionEnergy,
	MusicMode,
	NarrationLine,
	NarrationSection,
	ProductionDocument,
	SceneShotPlan,
	SfxCategory,
	SfxCue,
	SpeakerVoiceSpec,
	StudioQueueItem,
	TtsEngineId,
	VoiceDelivery,
	VoiceFxPreset
} from '$lib/types/production';

const TTS_ENGINES: ReadonlySet<TtsEngineId> = new Set([
	'gemini-tts',
	'qwen3-tts',
	'kokoro-onnx',
	'edge-tts'
]);

const STATUS_RANK: Record<string, number> = {
	concept: 0,
	scripted: 1,
	audio_ready: 2,
	code_built: 3,
	rendered: 4,
	qc_passed: 5,
	scheduled: 6,
	published: 7
};

const HOOK_FORMULAS: ReadonlySet<HookFormula> = new Set([
	'curiosity_gap',
	'visual_first',
	'controversy',
	'callout',
	'transformation',
	'list_tease'
]);

const BEAT_ROLES: ReadonlySet<BeatRole> = new Set([
	'hook',
	'setup',
	'escalation',
	'pivot',
	'twist',
	'punchline',
	'payoff',
	'loop',
	'cta_vote'
]);

const DELIVERIES: ReadonlySet<VoiceDelivery> = new Set([
	'normal',
	'deadpan',
	'excited',
	'whisper',
	'ominous',
	'sarcastic'
]);

const FX_PRESETS: ReadonlySet<VoiceFxPreset> = new Set([
	'clean_warm',
	'whisper_close_mic',
	'entity_deep_reverb',
	'radio_static',
	'custom'
]);

const MUSIC_MODES: ReadonlySet<MusicMode> = new Set([
	'procedural_groove',
	'soundfont_cinematic',
	'ambient_bed',
	'none'
]);
const SFX_CATEGORIES: ReadonlySet<SfxCategory> = new Set([
	'impact',
	'transition',
	'foley',
	'ui',
	'comedic',
	'sting'
]);
const CAMERA_MOVES: ReadonlySet<CameraMove> = new Set([
	'static',
	'push',
	'pull',
	'pan',
	'whip',
	'shake',
	'cut'
]);
const MOTION_ENERGIES: ReadonlySet<MotionEnergy> = new Set(['calm', 'brisk', 'kinetic', 'deadpan']);
const VALID_VOICE_IDS = new Set(INSTALLED_KOKORO_VOICES.map((v) => v.id));
const VALID_FONT_SET = new Set<string>(GIVEMOTION_FONTS);

function detectFormat(channelJson: Record<string, any> | null): ChannelFormat {
	if (channelJson?.storyManagement?.structure === 'arc-based') {
		return 'serialized_interactive';
	}
	const desc = `${channelJson?.description || ''} ${channelJson?.defaultNarrator?.profileId || ''}`.toLowerCase();
	if (/(fact|science|history|myster|discover|phenomen|explainer|curious)/.test(desc)) {
		return 'facts_explainer';
	}
	return 'general_shorts';
}

function slugify(input: string): string {
	return (
		input
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 42) || 'untitled'
	);
}

function uid(prefix: string): string {
	return `${prefix}-${crypto.randomUUID().slice(0, 6)}`;
}

function safeHex(input: unknown, fallback: string): string {
	const s = String(input || '').trim();
	return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : fallback;
}

function safeNum(input: unknown, fallback: number, min: number, max: number): number {
	const n = Number(input);
	if (!Number.isFinite(n)) return fallback;
	return Math.max(min, Math.min(max, n));
}

function safeFont(input: unknown, fallback: string): string {
	const s = String(input || '').trim();
	return VALID_FONT_SET.has(s) ? s : fallback;
}

function projectPaths(channelId: string, projectId: string) {
	if (!isValidId(channelId) || !isValidId(projectId)) return null;
	const channelDir = resolveSafeChild(CHANNELS_DIR, channelId);
	const projectDir = resolveSafeChild(CHANNELS_DIR, channelId, 'projects', projectId);
	if (!channelDir || !projectDir) return null;
	return {
		channelDir,
		projectDir,
		channelJson: path.join(channelDir, 'channel.json'),
		manifestJson: path.join(projectDir, 'video.json'),
		productionJson: path.join(projectDir, 'production.json'),
		assetsDir: path.join(projectDir, 'assets'),
		storiesDir: path.join(channelDir, 'stories')
	};
}

export async function readStoryContext(channelId: string, storyId?: string | null) {
	if (!storyId || !isValidId(channelId) || !isValidId(storyId)) return null;
	const storyPath = resolveSafeChild(CHANNELS_DIR, channelId, 'stories', storyId, 'story.json');
	if (!storyPath) return null;
	return fs.readJson(storyPath).catch(() => null);
}

function splitLegacyScriptIntoLines(rawScript: string, format: ChannelFormat): NarrationLine[] {
	const text = (rawScript || '').replace(/\s+/g, ' ').trim();
	if (!text) return [];
	const parts = text
		.split(/(?<=[.!?])\s+/)
		.map((p) => p.trim())
		.filter(Boolean);

	const total = parts.length;
	const defaultSpeaker = format === 'serialized_interactive' ? 'clerk' : 'narrator';
	return parts.map((chunk, i) => {
		let role: BeatRole = 'setup';
		if (i === 0) role = 'hook';
		else if (i === total - 1) role = format === 'serialized_interactive' ? 'cta_vote' : 'loop';
		else if (i >= total - 2) role = 'payoff';
		else if (i >= Math.floor(total / 2)) role = 'escalation';
		const sceneId = Math.min(6, Math.floor((i * Math.min(5, total)) / Math.max(1, total)) + 1);
		return {
			id: uid('ln'),
			sceneId,
			role,
			speaker: defaultSpeaker,
			delivery: 'normal',
			text: chunk,
			onScreenText: '',
			directionNote: '',
			speed: 1.14,
			pauseAfterSec: i === total - 1 ? 0.5 : 0.24
		};
	});
}

function buildSpeakersFromStory(story: Record<string, any> | null, format: ChannelFormat, narratorProfile: string): SpeakerVoiceSpec[] {
	if (story?.voiceRegistry && typeof story.voiceRegistry === 'object') {
		const list: SpeakerVoiceSpec[] = [];
		for (const [id, spec] of Object.entries<any>(story.voiceRegistry)) {
			if (id.endsWith('_reserved')) continue;
			const rawVoice = String(spec?.kokoroFallback || spec?.kokoroVoice || spec?.voice || '');
			const voiceId = VALID_VOICE_IDS.has(rawVoice)
				? rawVoice
				: id.includes('entity')
					? 'am_onyx'
					: 'am_adam';
			const fxPreset: VoiceFxPreset = id.includes('entity')
				? 'entity_deep_reverb'
				: id.includes('whisper')
					? 'whisper_close_mic'
					: 'clean_warm';
			list.push({
				speakerId: id,
				label: String(spec?.name || id),
				engine: 'kokoro-onnx',
				voiceId,
				baseSpeed: id.includes('entity') ? 0.9 : 1.14,
				fxPreset,
				notes: String(spec?.role || '')
			});
		}
		if (list.length > 0) {
			// Ensure whisper variant exists if protagonist clerk is present
			if (list.some((s) => s.speakerId === 'clerk') && !list.some((s) => s.speakerId === 'clerk_whisper')) {
				const clerk = list.find((s) => s.speakerId === 'clerk')!;
				list.push({
					speakerId: 'clerk_whisper',
					label: `${clerk.label} (Whisper)`,
					engine: 'kokoro-onnx',
					voiceId: clerk.voiceId,
					baseSpeed: 1.1,
					fxPreset: 'whisper_close_mic',
					notes: 'Close-mic tense aside'
				});
			}
			return list;
		}
	}
	return createDefaultAvBlueprint(format, narratorProfile).audioEngine.speakers;
}

export async function getStudioQueue(): Promise<StudioQueueItem[]> {
	const channelEntries = await fs.readdir(CHANNELS_DIR, { withFileTypes: true }).catch(() => []);
	const items: StudioQueueItem[] = [];

	for (const ch of channelEntries) {
		if (!ch.isDirectory() || ch.name.startsWith('.') || !isValidId(ch.name)) continue;
		const channelDir = path.join(CHANNELS_DIR, ch.name);
		const channelJson = await fs.readJson(path.join(channelDir, 'channel.json')).catch(() => null);
		if (!channelJson) continue;
		const format = detectFormat(channelJson);
		const projectsDir = path.join(channelDir, 'projects');
		const projectEntries = await fs.readdir(projectsDir, { withFileTypes: true }).catch(() => []);

		for (const p of projectEntries) {
			if (!p.isDirectory() || !isValidId(p.name)) continue;
			const projectDir = path.join(projectsDir, p.name);
			const manifest = await fs.readJson(path.join(projectDir, 'video.json')).catch(() => null);
			if (!manifest) continue;

			const [prod, rootFiles, assetFiles, pipelineFiles] = await Promise.all([
				fs.readJson(path.join(projectDir, 'production.json')).catch(() => null) as Promise<ProductionDocument | null>,
				fs.readdir(projectDir).catch(() => []),
				fs.readdir(path.join(projectDir, 'assets')).catch(() => []),
				fs.readdir(path.join(projectDir, 'visual-pipeline')).catch(() => [])
			]);

			const hasAudio = assetFiles.some((f) => /^narration\.(mp3|wav|m4a)$/i.test(f));
			const hasVideo =
				rootFiles.some((f) => f.endsWith('.mp4')) ||
				assetFiles.some((f) => f.endsWith('.mp4')) ||
				pipelineFiles.some((f) => f.endsWith('.mp4'));
			const hasThumbnail = Boolean(findProjectThumbnailFile(assetFiles, p.name) || manifest.upload?.youtube_thumbnail_url);

			const lines = Array.isArray(prod?.narration?.lines) ? prod!.narration.lines : [];
			const metrics = lines.length > 0 ? computeScriptMetrics(lines) : null;
			const legacyScript = String(manifest.content?.script || '').trim();
			const legacyWords = legacyScript ? legacyScript.split(/\s+/).filter(Boolean).length : 0;

			items.push({
				channelId: ch.name,
				channelName: String(channelJson.name || ch.name),
				channelAvatarUrl: getChannelAvatar(ch.name),
				format,
				projectId: p.name,
				title: String(prod?.brief?.title || manifest.topic?.title_working || manifest.upload?.title || p.name),
				status: String(manifest.status || 'concept'),
				storyId: prod?.brief?.storyId || manifest.topic?.story_id || null,
				hasProductionDoc: Boolean(prod),
				hasScript: lines.length > 0 || legacyWords > 0,
				scriptLocked: Boolean(prod?.narration?.locked),
				hasAvBlueprint: Boolean(prod?.avBlueprint?.visual?.scenes?.length || prod?.avBlueprint?.sfx?.length),
				blueprintLocked: Boolean(prod?.avBlueprint?.locked),
				hasAudio,
				hasVideo,
				hasThumbnail,
				wordCount: metrics ? metrics.totalWords : legacyWords,
				estimatedDurationSec: metrics
					? metrics.estimatedDurationSec
					: Number(manifest.content?.target_duration_sec || 0),
				verifiedSourceCount: Array.isArray(prod?.brief?.verifiedSources)
					? prod!.brief.verifiedSources.filter(Boolean).length
					: Array.isArray(manifest.topic?.verified_sources)
						? manifest.topic.verified_sources.filter(Boolean).length
						: 0,
				youtubeId: manifest.upload?.youtube_id || null,
				updatedAt: prod?.updatedAt || null
			});
		}
	}

	return items.sort((a, b) => {
		const ra = STATUS_RANK[a.status] ?? 0;
		const rb = STATUS_RANK[b.status] ?? 0;
		if (ra !== rb) return ra - rb;
		return b.projectId.localeCompare(a.projectId);
	});
}

export async function loadOrCreateProductionDoc(channelId: string, projectId: string) {
	const paths = projectPaths(channelId, projectId);
	if (!paths) return null;

	const [manifest, channelJson, existingProd, assetFiles, rootFiles, pipelineFiles] = await Promise.all([
		fs.readJson(paths.manifestJson).catch(() => null),
		fs.readJson(paths.channelJson).catch(() => null),
		fs.readJson(paths.productionJson).catch(() => null) as Promise<ProductionDocument | null>,
		fs.readdir(paths.assetsDir).catch(() => []),
		fs.readdir(paths.projectDir).catch(() => []),
		fs.readdir(path.join(paths.projectDir, 'visual-pipeline')).catch(() => [])
	]);

	if (!manifest) return null;

	const format = detectFormat(channelJson);
	const storyId = existingProd?.brief?.storyId || manifest.topic?.story_id || null;
	const story = await readStoryContext(channelId, storyId);
	const narratorProfile =
		existingProd?.brief?.narratorProfile ||
		manifest.topic?.narrator ||
		channelJson?.defaultNarrator?.profileId ||
		(format === 'serialized_interactive' ? 'cast' : 'curious-science-host');

	let doc: ProductionDocument;
	if (existingProd && existingProd.version === 1) {
		doc = {
			...existingProd,
			audio: existingProd.audio ?? { locked: false, lockedAt: null },
			video: existingProd.video ?? { locked: false, lockedAt: null }
		};
	} else {
		const seededLines = splitLegacyScriptIntoLines(String(manifest.content?.script || ''), format);
		const av = createDefaultAvBlueprint(
			format,
			narratorProfile,
			Array.isArray(manifest.technical?.resolution) && manifest.technical.resolution.length === 2
				? [Number(manifest.technical.resolution[0]), Number(manifest.technical.resolution[1])]
				: [1080, 1920],
			Number(manifest.technical?.fps || 30)
		);
		av.audioEngine.speakers = buildSpeakersFromStory(story, format, narratorProfile);
		if (story?.visualStyle?.era) av.visual.style = String(story.visualStyle.era);
		if (story?.visualStyle?.lighting) av.visual.lightingNote = String(story.visualStyle.lighting);

		const initialSources: string[] = Array.isArray(manifest.topic?.verified_sources)
			? manifest.topic.verified_sources.map(String).filter(Boolean)
			: [];
		const hasRealInitialSources = initialSources.some((s) => !isPlaceholderSource(s));

		doc = {
			version: 1,
			projectId,
			channelId,
			updatedAt: new Date().toISOString(),
			brief: {
				locked: format !== 'facts_explainer' || hasRealInitialSources,
				title: String(manifest.topic?.title_working || manifest.upload?.title || projectId),
				subject: String(manifest.topic?.subject || ''),
				angle: String(manifest.topic?.angle || ''),
				format,
				narratorProfile,
				targetDurationSec: Number(manifest.content?.target_duration_sec || (format === 'serialized_interactive' ? 42 : 38)),
				hasHumor: typeof manifest.content?.has_humor === 'boolean' ? manifest.content.has_humor : true,
				storyId,
				winningVote: '',
				customDirectives: '',
				researchQuery: String(manifest.topic?.title_working || ''),
				researchResults: [],
				verifiedSources: initialSources
			},
			narration: {
				locked: (STATUS_RANK[String(manifest.status)] ?? 0) >= STATUS_RANK.scripted && seededLines.length > 0,
				hookVariants: manifest.topic?.hook
					? [
							{
								id: uid('hk'),
								formula: 'curiosity_gap',
								spoken: String(manifest.topic.hook),
								onScreenText: '',
								frameZeroVisual: 'Open mid-motion on the core visual subject.',
								source: 'concept'
							}
						]
					: [],
				selectedHookId: null,
				lines: seededLines,
				loopNote: '',
				choices: format === 'serialized_interactive' ? { A: '', B: '' } : null,
				ctaLine: '',
				factChecks: [],
				skillsUsed: [],
				generatedAt: null
			},
			avBlueprint: av,
			audio: { locked: false, lockedAt: null },
			video: { locked: false, lockedAt: null }
		};
	}

	const hasAudio = assetFiles.some((f) => /^narration\.(mp3|wav|m4a)$/i.test(f));
	const hasVideo =
		rootFiles.some((f) => f.endsWith('.mp4')) ||
		assetFiles.some((f) => f.endsWith('.mp4')) ||
		pipelineFiles.some((f) => f.endsWith('.mp4'));
	const thumbFile = findProjectThumbnailFile(assetFiles, projectId);

	return {
		doc,
		hasProductionDoc: Boolean(existingProd),
		channel: {
			id: channelId,
			name: String(channelJson?.name || channelId),
			description: String(channelJson?.description || ''),
			avatarUrl: getChannelAvatar(channelId),
			format,
			allowedStyles: Array.isArray(channelJson?.visualDefaults?.allowedStyles)
				? channelJson.visualDefaults.allowedStyles.map(String)
				: ['2d-vector', 'stylized-diagram', 'low-poly-3d'],
			narratorTone: String(channelJson?.defaultNarrator?.tone || '')
		},
		story: story
			? {
					storyId: String(story.storyId || storyId),
					title: String(story.title || storyId),
					premise: String(story.premise || ''),
					location: String(story.visualStyle?.location || ''),
					rulesDiscovered: Array.isArray(story.continuity?.rulesDiscovered)
						? story.continuity.rulesDiscovered.map(String)
						: [],
					inventory: Array.isArray(story.continuity?.inventory)
						? story.continuity.inventory.map(String)
						: [],
					openingChoices: story.openingChoices || null
				}
			: null,
		project: {
			id: projectId,
			status: String(manifest.status || 'concept'),
			hasAudio,
			hasVideo,
			youtubeId: manifest.upload?.youtube_id || null,
			thumbnailUrl: thumbFile
				? `/static/channels/${channelId}/projects/${projectId}/assets/${thumbFile}`
				: manifest.upload?.youtube_thumbnail_url || null,
			assetFiles: assetFiles.sort()
		}
	};
}

export async function saveProductionDoc(
	channelId: string,
	projectId: string,
	incoming: ProductionDocument
): Promise<{ ok: boolean; doc?: ProductionDocument; status?: string; error?: string }> {
	const paths = projectPaths(channelId, projectId);
	if (!paths) return { ok: false, error: 'Invalid channel or project ID.' };

	const manifest = await fs.readJson(paths.manifestJson).catch(() => null);
	if (!manifest) return { ok: false, error: 'Project video.json not found.' };

	const metrics = computeScriptMetrics(incoming.narration.lines || []);
	const curBriefHash = computeBriefHash(incoming.brief);
	const curNarrHash = computeNarrationHash(incoming.narration);

	// Non-destructive invalidation: if upstream hash changed, auto-unlock downstream (never delete data!)
	const narrationStale =
		incoming.narration.lines.length > 0 &&
		Boolean(incoming.narration.basedOnBriefHash) &&
		incoming.narration.basedOnBriefHash !== curBriefHash;
	const blueprintStale =
		incoming.avBlueprint.visual.scenes.length > 0 &&
		Boolean(incoming.avBlueprint.basedOnNarrationHash) &&
		incoming.avBlueprint.basedOnNarrationHash !== curNarrHash;
	const curAudioPlanHash = computeAudioPlanHash(incoming.avBlueprint);
	const curBlueprintHash = computeBlueprintHash(incoming.avBlueprint);
	const audioHashStale = Boolean(
		incoming.audio?.locked &&
			((incoming.audio.basedOnNarrationHash &&
				incoming.audio.basedOnNarrationHash !== curNarrHash) ||
				(incoming.audio.basedOnBlueprintHash &&
					incoming.audio.basedOnBlueprintHash !== curAudioPlanHash))
	);
	const videoHashStale = Boolean(
		incoming.video?.locked &&
			((incoming.video.basedOnNarrationHash &&
				incoming.video.basedOnNarrationHash !== curNarrHash) ||
				(incoming.video.basedOnBlueprintHash &&
					incoming.video.basedOnBlueprintHash !== curBlueprintHash))
	);

	const nextDoc: ProductionDocument = {
		...incoming,
		version: 1,
		channelId,
		projectId,
		updatedAt: new Date().toISOString(),
		narration: narrationStale
			? { ...incoming.narration, locked: false }
			: incoming.narration,
		avBlueprint: blueprintStale
			? { ...incoming.avBlueprint, locked: false }
			: incoming.avBlueprint,
		audio: audioHashStale
			? { ...(incoming.audio || { locked: false }), locked: false }
			: (incoming.audio ?? { locked: false, lockedAt: null }),
		video: videoHashStale
			? { ...(incoming.video || { locked: false }), locked: false }
			: (incoming.video ?? { locked: false, lockedAt: null })
	};

	await fs.writeJson(paths.productionJson, nextDoc, { spaces: 2 });

	// Sync key lightweight fields back to video.json (never regress higher pipeline statuses)
	const currentStatus = String(manifest.status || 'concept');
	const currentRank = STATUS_RANK[currentStatus] ?? 0;
	let nextStatus = currentStatus;
	if (nextDoc.narration.locked && currentRank < STATUS_RANK.scripted) {
		nextStatus = 'scripted';
	} else if (!nextDoc.narration.locked && currentStatus === 'scripted' && !nextDoc.narration.lines.length) {
		nextStatus = 'concept';
	}

	const nextManifest = {
		...manifest,
		status: nextStatus,
		topic: {
			...(manifest.topic || {}),
			title_working: nextDoc.brief.title || manifest.topic?.title_working,
			subject: nextDoc.brief.subject || manifest.topic?.subject,
			angle: nextDoc.brief.angle || manifest.topic?.angle,
			narrator: nextDoc.brief.narratorProfile || manifest.topic?.narrator,
			genre_or_style: nextDoc.avBlueprint.visual.style || manifest.topic?.genre_or_style,
			verified_sources: nextDoc.brief.verifiedSources.filter(Boolean)
		},
		content: {
			...(manifest.content || {}),
			script: flattenNarrationText(nextDoc.narration.lines || []),
			target_duration_sec:
				metrics.estimatedDurationSec > 0
					? metrics.estimatedDurationSec
					: nextDoc.brief.targetDurationSec || 40,
			has_humor: Boolean(nextDoc.brief.hasHumor)
		},
		technical: {
			...(manifest.technical || {}),
			engine: 'givemotion',
			resolution: nextDoc.avBlueprint.visual.resolution || [1080, 1920],
			fps: nextDoc.avBlueprint.visual.fps || 30
		}
	};

	await fs.writeJson(paths.manifestJson, nextManifest, { spaces: 2 });
	return { ok: true, doc: nextDoc, status: nextStatus };
}

export async function createNewStudioProject(
	channelId: string,
	input: {
		title: string;
		subject?: string;
		angle?: string;
		targetDurationSec?: number;
		hasHumor?: boolean;
		storyId?: string | null;
	}
): Promise<{ ok: boolean; projectId?: string; error?: string }> {
	if (!isValidId(channelId)) return { ok: false, error: 'Invalid channel ID.' };
	const title = String(input.title || '').trim();
	if (!title) return { ok: false, error: 'Title is required.' };

	const channelDir = resolveSafeChild(CHANNELS_DIR, channelId);
	if (!channelDir) return { ok: false, error: 'Invalid channel path.' };
	const channelJson = await fs.readJson(path.join(channelDir, 'channel.json')).catch(() => null);
	if (!channelJson) return { ok: false, error: 'Channel not found.' };

	const projectsDir = path.join(channelDir, 'projects');
	await fs.ensureDir(projectsDir);
	const existing = await fs.readdir(projectsDir).catch(() => []);
	let maxNum = 0;
	for (const d of existing) {
		const m = /^(\d+)-/.exec(d);
		if (m) maxNum = Math.max(maxNum, Number(m[1]));
	}

	const projectId = `${String(maxNum + 1).padStart(3, '0')}-${slugify(title)}`;
	const manifestPath = path.join(projectsDir, projectId, 'video.json');
	await fs.ensureDir(path.dirname(manifestPath));
	await fs.writeJson(
		manifestPath,
		{
			id: projectId,
			channel: channelId,
			status: 'concept',
			topic: {
				title_working: title,
				subject: String(input.subject || '').trim(),
				angle: String(input.angle || '').trim() || undefined,
				narrator: channelJson?.defaultNarrator?.profileId || undefined,
				story_id: input.storyId || undefined,
				verified_sources: []
			},
			content: {
				script: '',
				target_duration_sec: safeNum(input.targetDurationSec, 40, 15, 180),
				has_humor: Boolean(input.hasHumor ?? true)
			},
			technical: {
				engine: 'givemotion',
				resolution: channelJson?.visualDefaults?.resolution || [1080, 1920],
				fps: 30
			},
			upload: {
				title,
				description: '',
				tags: ['shorts'],
				privacy: 'private',
				scheduled_time_utc: null,
				youtube_id: null
			}
		},
		{ spaces: 2 }
	);

	return { ok: true, projectId };
}

function extractJsonObject(rawText: string): Record<string, any> {
	// Strip <think>...</think> blocks emitted by reasoning models
	const cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

	try {
		const parsed = JSON.parse(cleaned);
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
	} catch {}

	const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned);
	if (fenced) {
		try {
			const parsed = JSON.parse(fenced[1].trim());
			if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
		} catch {}
	}

	const start = cleaned.indexOf('{');
	const end = cleaned.lastIndexOf('}');
	if (start >= 0 && end > start) {
		const parsed = JSON.parse(cleaned.slice(start, end + 1));
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
	}

	throw new Error('The model did not return a valid JSON object. Retry or choose another model.');
}

export async function callGatewayContent(
	system: string,
	user: string,
	options: {
		model?: string;
		stage?: GatewayModelStage;
		temperature?: number;
		maxTokens?: number;
		timeoutMs?: number;
		/** When set, sent as the assistant turn so the model can continue its previous output. */
		assistantPrefix?: string;
	} = {}
): Promise<{
	ok: boolean;
	content?: string;
	modelUsed?: string;
	finishReason?: string;
	usage?: AiUsage;
	error?: string;
}> {
	const config = await getActiveGatewayConfig();
	const health = await checkGatewayHealth(config.baseUrl, config.apiKey, true, config.label);
	if (!health.reachable) {
		return { ok: false, error: `${config.label} is not reachable. Start it in Settings first.` };
	}
	if (health.needsKey) {
		return { ok: false, error: `${config.label} rejected the API key. Check Settings.` };
	}

	const available = health.models || [];
	const preferredAuto = pickStageAutoModel(options.stage || 'narration', available);
	const requested = options.model?.trim();
	const modelToUse = requested && requested !== 'auto' ? requested : preferredAuto;

	const endpoint = `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 95000);
	const startedMs = Date.now();
	const toTokenCount = (value: unknown): number | undefined => {
		const n = Number(value);
		return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
	};

	try {
		const res = await fetch(endpoint, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {})
			},
			body: JSON.stringify({
				model: modelToUse,
				temperature: options.temperature ?? 0.65,
				max_tokens: options.maxTokens ?? 4096,
				messages: [
					{ role: 'system', content: system },
					{ role: 'user', content: user },
					...(options.assistantPrefix
						? [{ role: 'assistant', content: options.assistantPrefix }]
						: [])
				]
			}),
			signal: controller.signal
		});

		if (!res.ok) {
			const errText = await res.text().catch(() => '');
			return {
				ok: false,
				error: `${config.label} returned HTTP ${res.status}: ${errText.slice(0, 220) || res.statusText}`
			};
		}

		const payload = await res.json();
		const rawContent = payload?.choices?.[0]?.message?.content;
		const content =
			typeof rawContent === 'string'
				? rawContent
				: Array.isArray(rawContent)
					? rawContent
							.map((part: any) => (typeof part === 'string' ? part : String(part?.text || '')))
							.join('')
					: '';
		const modelUsed = String(payload?.model || modelToUse);
		const finishReason = payload?.choices?.[0]?.finish_reason
			? String(payload.choices[0].finish_reason)
			: undefined;
		const rawUsage = payload?.usage || {};
		const promptTokens = toTokenCount(rawUsage.prompt_tokens ?? rawUsage.input_tokens);
		const completionTokens = toTokenCount(rawUsage.completion_tokens ?? rawUsage.output_tokens);
		const totalTokens =
			toTokenCount(rawUsage.total_tokens) ??
			(promptTokens != null || completionTokens != null
				? (promptTokens || 0) + (completionTokens || 0)
				: undefined);
		const reasoningTokens = toTokenCount(
			rawUsage.completion_tokens_details?.reasoning_tokens ??
				rawUsage.output_tokens_details?.reasoning_tokens ??
				rawUsage.reasoning_tokens
		);
		const usage: AiUsage = {
			model: modelUsed,
			requestedModel: modelToUse,
			promptTokens,
			completionTokens,
			totalTokens,
			reasoningTokens,
			durationMs: Date.now() - startedMs
		};
		if (!content.trim()) {
			const upstreamErr = payload?.error?.message || payload?.error || payload?.message;
			const errText = upstreamErr
				? typeof upstreamErr === 'string'
					? upstreamErr
					: JSON.stringify(upstreamErr)
				: '';
			const detail = [
				finishReason ? `finish_reason: ${finishReason}` : '',
				errText ? errText.slice(0, 260) : ''
			]
				.filter(Boolean)
				.join(' - ');
			return {
				ok: false,
				modelUsed,
				finishReason,
				usage,
				error: `Model returned an empty response${detail ? ` (${detail})` : ''}.`
			};
		}
		return { ok: true, content, modelUsed, finishReason, usage };
	} catch (err) {
		return {
			ok: false,
			error:
				err instanceof Error && err.name === 'AbortError'
					? 'Generation timed out. Try again or pick a faster model.'
					: err instanceof Error
						? err.message
						: 'AI request failed.'
		};
	} finally {
		clearTimeout(timer);
	}
}

export async function callGatewayJson(
	system: string,
	user: string,
	options: {
		model?: string;
		stage?: GatewayModelStage;
		temperature?: number;
		maxTokens?: number;
		timeoutMs?: number;
	} = {}
): Promise<{
	ok: boolean;
	data?: Record<string, any>;
	modelUsed?: string;
	usage?: AiUsage;
	error?: string;
}> {
	const res = await callGatewayContent(system, user, options);
	if (!res.ok || !res.content) return { ok: false, error: res.error, usage: res.usage };
	try {
		const parsed = extractJsonObject(res.content);
		return { ok: true, data: parsed, modelUsed: res.modelUsed, usage: res.usage };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'AI returned invalid JSON.',
			usage: res.usage
		};
	}
}

export async function generateNarrationStage(
	channelId: string,
	projectId: string,
	options: {
		doc: ProductionDocument;
		scope?: 'full' | 'hooks' | 'ending';
		model?: string;
		extraPrompt?: string;
	}
): Promise<{
	ok: boolean;
	narration?: NarrationSection;
	modelUsed?: string;
	skillsUsed?: string[];
	usage?: AiUsage;
	error?: string;
}> {
	const loaded = await loadOrCreateProductionDoc(channelId, projectId);
	if (!loaded) return { ok: false, error: 'Project not found.' };

	const doc = options.doc;
	const scope = options.scope || 'full';
	const extraPrompt = options.extraPrompt?.trim().slice(0, 800) || '';
	const extraPromptBlock = extraPrompt
		? `USER EXTRA INSTRUCTION FOR THIS RUN (HIGH PRIORITY — follow this closely): "${extraPrompt}"`
		: '';
	const skills = await loadSkillsForStage('narration', channelId, doc.brief.format);
	const skillsBlock = formatSkillsPromptBlock(skills);
	const skillIds = skills.map((s) => s.id);

	const researchBlock = formatResearchContext(doc.brief.researchResults);
	const speakerIds = (doc.avBlueprint?.audioEngine?.speakers || []).map((s) => s.speakerId);
	const defaultSpeaker = speakerIds[0] || (doc.brief.format === 'serialized_interactive' ? 'clerk' : 'narrator');
	const storyBlock = loaded.story
		? [
				`Story arc: ${loaded.story.title} (${loaded.story.storyId})`,
				loaded.story.location ? `Location: ${loaded.story.location}` : '',
				loaded.story.premise ? `Premise: ${loaded.story.premise}` : '',
				loaded.story.rulesDiscovered.length
					? `Established rules:\n${loaded.story.rulesDiscovered.map((r: string) => `- ${r}`).join('\n')}`
					: '',
				loaded.story.inventory.length
					? `Inventory/props:\n${loaded.story.inventory.map((i: string) => `- ${i}`).join('\n')}`
					: '',
				doc.brief.winningVote?.trim()
					? `WINNING VIEWER VOTE to honor at the start: "${doc.brief.winningVote.trim()}"`
					: ''
			]
				.filter(Boolean)
				.join('\n')
		: '';

	const system = [
		`You are the lead Shorts scriptwriter & retention editor inside Jollowframe Studio for channel "${loaded.channel.name}".`,
		`Format: ${doc.brief.format}. Target runtime: ~${doc.brief.targetDurationSec}s. Humor: ${doc.brief.hasHumor ? 'yes, sharp & dry (no cheesiness)' : 'minimal/straight'}.`,
		loaded.channel.narratorTone ? `Channel voice tone: ${loaded.channel.narratorTone}.` : '',
		`Strict anti-slop rules: NEVER use delve, tapestry, testament, realm, embark, beacon, seamless, game-changer, unleash, unlock, elevate, "Did you know", "Hey guys", "In this video", "Here's the thing", "Let that sink in", or AI names Priya/Marcus/Lena/Elara/Acme.`,
		doc.brief.format === 'facts_explainer'
			? `STRICT FACT RULE: Do NOT invent statistics, species names, towns, places, dates, studies or causal mechanisms. Use ONLY claims supported by the provided brief or attached verified research snippets. If the specific place/person/date/mechanism is not explicitly supported, mark it caution/needs_check and do not present it as established fact. Never infer Zeleny from Nördlingen or Middlesboro. Never infer a 1907 impact, crater climate, or water-catchment mechanism from unrelated crater footage. If evidence conflicts with the subject, describe the documented place(s) rather than preserving the premise.`
			: `SERIALIZED RULE: Play dread straight so comedy hits harder. End with TWO equally disastrous, funny viewer vote choices A and B.`,
		skillsBlock ? `Active engine skills:\n\n${skillsBlock}` : '',
		`Respond with ONLY a valid JSON object (no markdown commentary outside JSON).`
	]
		.filter(Boolean)
		.join('\n\n');

	let user = '';
	if (scope === 'hooks') {
		const existingHooks = (doc.narration.hookVariants || []).map((h) => `- "${h.spoken}" (${h.formula})`);
		const wantCount = existingHooks.length > 0 ? 1 : 3;
		user = [
			existingHooks.length > 0
				? `Generate exactly 1 NEW distinct opening hook variant (different formula and wording from the existing ones below).`
				: `Generate 3 distinct opening hook variants using different formulas.`,
			`Rules: <=12 spoken words each, 3–7 word muted-first OST that complements rather than repeats the line, plus a concrete moving Frame 0 visual description.`,
			existingHooks.length > 0 ? `Existing hooks to avoid repeating:\n${existingHooks.join('\n')}` : '',
			`Title: ${doc.brief.title}`,
			`Subject/premise: ${doc.brief.subject}`,
			doc.brief.angle ? `Angle: ${doc.brief.angle}` : '',
			doc.brief.customDirectives ? `Custom directives: ${doc.brief.customDirectives}` : '',
			extraPromptBlock,
			researchBlock ? `Verified web research:\n${researchBlock}` : '',
			`Return JSON with ${wantCount} item${wantCount === 1 ? '' : 's'}: {"hookVariants":[{"formula":"curiosity_gap|visual_first|controversy|callout|transformation|list_tease","spoken":"...","onScreenText":"...","frameZeroVisual":"...","rationale":"..."}]}`
		]
			.filter(Boolean)
			.join('\n\n');
	} else if (scope === 'ending') {
		const existingText = doc.narration.lines.map((l, i) => `${i + 1}. [${l.speaker}] ${l.text}`).join('\n');
		user = [
			`Write a sharper ending / loop-back payoff for this Short (last 1–3 lines).`,
			doc.brief.format === 'serialized_interactive'
				? `Include two equally disastrous, hilarious A and B choices plus a 1-line CTA prompt.`
				: `Make the final line connect seamlessly back to Line 1 for replay loops.`,
			`Current script:\n${existingText || doc.brief.subject}`,
			doc.brief.customDirectives ? `Custom directives: ${doc.brief.customDirectives}` : '',
			extraPromptBlock,
			`Return JSON: {"endingLines":[{"sceneId":5,"role":"payoff|loop|cta_vote","speaker":"${defaultSpeaker}","delivery":"normal|deadpan|ominous|whisper|sarcastic|excited","text":"...","onScreenText":"...","directionNote":"...","speed":1.1,"pauseAfterSec":0.45}],"loopNote":"...","ctaLine":"...","choices":${doc.brief.format === 'serialized_interactive' ? '{"A":"...","B":"..."}' : 'null'}}`
		]
			.filter(Boolean)
			.join('\n\n');
	} else {
		const targetWords = Math.round((doc.brief.targetDurationSec || 40) * 2.75);
		user = [
			`Write a complete, shoot-ready narration script package for this Short.`,
			`Title: ${doc.brief.title}`,
			`Subject / premise: ${doc.brief.subject}`,
			doc.brief.angle ? `Angle: ${doc.brief.angle}` : '',
			storyBlock,
			`Target word count: ~${targetWords} words across 8–12 crisp spoken lines (grouped into 5–7 scenes numbered 1..N so visuals shift every ~2–5s).`,
			`IMPORTANT: Generate exactly 3 distinct hookVariants using different formulas, and make lines[0] use hookVariants[0] verbatim (same spoken line, same onScreenText, and same frameZeroVisual as directionNote).`,
			`AUDIO DISCIPLINE: Keep spoken "text" clean — NEVER put SSML (<break>) or inline stage tags ([laugh], (whisper)) inside "text". Put vocal acting cues (tone, emphasis, breath/pacing) in "delivery" and "directionNote" (for lines 2+), and use "leadInSec" (usually 0; 0.3–1.2s only when a visual beat must breathe before speech) and "pauseAfterSec" (0.14–0.32s normal, 0.4–0.7s before twists/punchlines).`,
			`Allowed speaker IDs: ${speakerIds.length > 0 ? speakerIds.join(', ') : defaultSpeaker}`,
			doc.brief.customDirectives ? `User creative directives: ${doc.brief.customDirectives}` : '',
			extraPromptBlock,
			researchBlock
				? `Verified web research snippets (ground all factual claims in these):\n${researchBlock}`
				: doc.brief.format === 'facts_explainer'
					? `Note: No web search snippets attached yet. Stick to widely verified facts and flag anything uncertain in factChecks.`
					: '',
			`Return ONLY this JSON object shape:`,
			JSON.stringify({
				hookVariants: [
					{
						formula: 'curiosity_gap',
						spoken: 'Under 12 words',
						onScreenText: '3-7 muted-first words',
						frameZeroVisual: 'Concrete moving first frame',
						rationale: 'Why this formula fits'
					}
				],
				lines: [
					{
						sceneId: 1,
						role: 'hook',
						speaker: defaultSpeaker,
						delivery: 'normal',
						text: 'Exact spoken line',
						onScreenText: 'Punchy overlay text',
						directionNote: 'Vocal acting / emphasis cue for TTS (keep short; lines 2+)',
						speed: 1.14,
						leadInSec: 0,
						pauseAfterSec: 0.22,
						emphasisWords: ['key']
					}
				],
				loopNote: 'How the ending loops back to Line 1 (or hooks Part 2)',
				ctaLine: 'One fitting ~2s CTA',
				choices: doc.brief.format === 'serialized_interactive' ? { A: 'Chaotic option A', B: 'Chaotic option B' } : null,
				factChecks: [
					{
						claim: 'Specific claim used',
						status: 'verified',
						note: 'Grounded in snippet or flagged cautiously',
						sourceUrl: ''
					}
				]
			})
		]
			.filter(Boolean)
			.join('\n\n');
	}

	const res = await callGatewayJson(system, user, {
		model: options.model,
		stage: 'narration',
		temperature: 0.72,
		maxTokens: 4096
	});
	if (!res.ok || !res.data) {
		return { ok: false, error: res.error || 'Narration generation failed.' };
	}

	const normalizeHooks = (arr: any): HookVariant[] =>
		(Array.isArray(arr) ? arr : [])
			.map((h: any): HookVariant | null => {
				const spoken = String(h?.spoken || '').trim();
				if (!spoken) return null;
				const rawF = String(h?.formula || 'curiosity_gap').toLowerCase() as HookFormula;
				return {
					id: uid('hk'),
					formula: HOOK_FORMULAS.has(rawF) ? rawF : 'curiosity_gap',
					spoken,
					onScreenText: String(h?.onScreenText || '').trim(),
					frameZeroVisual: String(h?.frameZeroVisual || '').trim(),
					rationale: String(h?.rationale || '').trim() || undefined,
					source: 'ai'
				};
			})
			.filter((x): x is HookVariant => x !== null)
			.slice(0, 6);

	const normalizeLines = (arr: any): NarrationLine[] =>
		(Array.isArray(arr) ? arr : [])
			.map((l: any, idx: number): NarrationLine | null => {
				const text = String(l?.text || '').trim();
				if (!text) return null;
				const rawRole = String(l?.role || (idx === 0 ? 'hook' : 'setup')).toLowerCase() as BeatRole;
				const rawDel = String(l?.delivery || 'normal').toLowerCase() as VoiceDelivery;
				const speaker = speakerIds.includes(String(l?.speaker || ''))
					? String(l.speaker)
					: defaultSpeaker;
				return {
					id: uid('ln'),
					sceneId: Math.max(1, Math.min(12, Math.round(Number(l?.sceneId) || 1))),
					role: BEAT_ROLES.has(rawRole) ? rawRole : 'setup',
					speaker,
					delivery: DELIVERIES.has(rawDel) ? rawDel : 'normal',
					text,
					onScreenText: String(l?.onScreenText || '').trim(),
					directionNote: String(l?.directionNote || '').trim(),
					speed: safeNum(l?.speed, 1.14, 0.75, 1.45),
					leadInSec: l?.leadInSec !== undefined ? safeNum(l.leadInSec, 0, 0, 6) : undefined,
					pauseAfterSec: safeNum(l?.pauseAfterSec, 0.24, 0.05, 1.6),
					emphasisWords: Array.isArray(l?.emphasisWords)
						? l.emphasisWords.map((w: unknown) => String(w).trim()).filter(Boolean).slice(0, 4)
						: undefined
				};
			})
			.filter((x): x is NarrationLine => x !== null);

	const now = new Date().toISOString();
	let nextNarration: NarrationSection;

	if (scope === 'hooks') {
		const fresh = normalizeHooks(res.data.hookVariants);
		if (fresh.length === 0) {
			return { ok: false, error: 'Model returned no usable hook variants.' };
		}
		const existing = doc.narration.hookVariants || [];
		const seen = new Set(existing.map((h) => h.spoken.toLowerCase()));
		const dedupedNew = fresh
			.filter((h) => !seen.has(h.spoken.toLowerCase()))
			.slice(0, existing.length > 0 ? 1 : 3);
		const hookVariants = [...existing, ...dedupedNew];
		nextNarration = {
			...doc.narration,
			hookVariants,
			selectedHookId: doc.narration.selectedHookId || hookVariants[0]?.id || null,
			modelUsed: res.modelUsed,
			skillsUsed: skillIds,
			generatedAt: now
		};
	} else if (scope === 'ending') {
		const endingLines = normalizeLines(res.data.endingLines || res.data.lines);
		const kept =
			doc.narration.lines.length > 2
				? doc.narration.lines.slice(0, Math.max(1, doc.narration.lines.length - Math.min(2, endingLines.length || 1)))
				: doc.narration.lines;
		const choices =
			res.data.choices && (res.data.choices.A || res.data.choices.B)
				? { A: String(res.data.choices.A || '').trim(), B: String(res.data.choices.B || '').trim() }
				: doc.narration.choices;
		nextNarration = {
			...doc.narration,
			lines: endingLines.length > 0 ? [...kept, ...endingLines] : doc.narration.lines,
			loopNote: String(res.data.loopNote || doc.narration.loopNote || '').trim(),
			ctaLine: String(res.data.ctaLine || doc.narration.ctaLine || '').trim(),
			choices,
			modelUsed: res.modelUsed,
			skillsUsed: skillIds,
			generatedAt: now
		};
	} else {
		const lines = normalizeLines(res.data.lines);
		if (lines.length === 0) {
			return { ok: false, error: 'Model returned no usable narration lines.' };
		}
		// Normalize sceneIds sequentially (1, 2, 3...) so Scene never jumps ahead of line count or leaves gaps
		const sceneMap = new Map<number, number>();
		let nextSceneNum = 1;
		for (let i = 0; i < lines.length; i++) {
			const rawSid = lines[i].sceneId;
			if (!sceneMap.has(rawSid)) {
				sceneMap.set(rawSid, nextSceneNum++);
			}
			lines[i] = { ...lines[i], sceneId: sceneMap.get(rawSid)! };
		}
		const hookVariants = normalizeHooks(res.data.hookVariants).slice(0, 3);
		// Single source of truth: guarantee Line 1 matches the default selected hook verbatim
		if (hookVariants.length > 0 && lines.length > 0) {
			lines[0] = {
				...lines[0],
				sceneId: 1,
				role: 'hook',
				text: hookVariants[0].spoken,
				onScreenText: hookVariants[0].onScreenText || lines[0].onScreenText,
				directionNote: hookVariants[0].frameZeroVisual || lines[0].directionNote
			};
		}
		const factChecks: FactCheckNote[] = (Array.isArray(res.data.factChecks) ? res.data.factChecks : [])
			.map((f: any): FactCheckNote | null => {
				const claim = String(f?.claim || '').trim();
				if (!claim) return null;
				const st = String(f?.status || 'needs_check').toLowerCase();
				return {
					claim,
					status: st === 'verified' ? 'verified' : st === 'caution' ? 'caution' : 'needs_check',
					note: String(f?.note || '').trim(),
					sourceUrl: f?.sourceUrl ? String(f.sourceUrl).trim() : undefined
				};
			})
			.filter((x): x is FactCheckNote => x !== null)
			.slice(0, 10);

		const choices =
			res.data.choices && (res.data.choices.A || res.data.choices.B)
				? { A: String(res.data.choices.A || '').trim(), B: String(res.data.choices.B || '').trim() }
				: doc.brief.format === 'serialized_interactive'
					? { A: '', B: '' }
					: null;

		nextNarration = {
			locked: false,
			basedOnBriefHash: computeBriefHash(doc.brief),
			hookVariants,
			selectedHookId: hookVariants[0]?.id || null,
			lines,
			loopNote: String(res.data.loopNote || '').trim(),
			ctaLine: String(res.data.ctaLine || '').trim(),
			choices,
			factChecks,
			modelUsed: res.modelUsed,
			skillsUsed: skillIds,
			generatedAt: now
		};
	}

	const lastAiUsage: AiCallRecord = {
		...(res.usage || {}),
		model: res.modelUsed || res.usage?.model,
		action: `narration.${scope}`,
		calls: 1,
		skillsUsed: skillIds,
		at: now
	};
	nextNarration = { ...nextNarration, lastAiUsage };

	const nextDoc: ProductionDocument = {
		...doc,
		narration: nextNarration
	};
	await saveProductionDoc(channelId, projectId, nextDoc);

	return {
		ok: true,
		narration: nextNarration,
		modelUsed: res.modelUsed,
		skillsUsed: skillIds,
		usage: res.usage
	};
}

export async function generateAvBlueprintStage(
	channelId: string,
	projectId: string,
	options: {
		doc: ProductionDocument;
		model?: string;
		extraPrompt?: string;
		/** Curated look id; 'auto' or omitted picks a deterministic subject-fit look. */
		lookId?: string;
		/** Generated custom look applied from the Look Generator (lookId = 'custom' or custom-...). */
		customLook?: unknown;
	}
): Promise<{
	ok: boolean;
	avBlueprint?: AvBlueprintSection;
	modelUsed?: string;
	skillsUsed?: string[];
	usage?: AiUsage;
	error?: string;
}> {
	const loaded = await loadOrCreateProductionDoc(channelId, projectId);
	if (!loaded) return { ok: false, error: 'Project not found.' };

	const doc = options.doc;
	if (!doc.narration.lines.length) {
		return { ok: false, error: 'Write or generate the Narration script first before building the AV Blueprint.' };
	}
	const extraPrompt = options.extraPrompt?.trim().slice(0, 800) || '';
	const extraPromptBlock = extraPrompt
		? `USER EXTRA INSTRUCTION FOR THIS RUN (HIGH PRIORITY - follow this closely): "${extraPrompt}"`
		: '';
	const customLook = sanitizeCustomLook(options.customLook);
	const chosenLook =
		customLook ||
		getVideoLook(options.lookId) ||
		getVideoLook(
			pickDefaultLookId(
				doc.brief.format,
				doc.brief.title,
				doc.brief.subject,
				doc.avBlueprint.visual.style
			)
		) ||
		VIDEO_LOOKS[0];
	const lookBlock = [
		`VISUAL LOOK LOCK (${chosenLook.id} - ${chosenLook.name}): use these exact palette and typography tokens; do not invent colors or fonts.`,
		`Palette: bg ${chosenLook.palette.bg}, surface ${chosenLook.palette.surface}, ink ${chosenLook.palette.ink}, accent ${chosenLook.palette.accent}, secondary ${chosenLook.palette.secondary}, danger ${chosenLook.palette.danger}.`,
		`Typography: display ${chosenLook.typography.displayFont}, body ${chosenLook.typography.bodyFont}, mono ${chosenLook.typography.monoFont}.`,
		`Motion personality: ${chosenLook.motion}.`,
		chosenLook.bestFor ? `Look is best for: ${chosenLook.bestFor}.` : ''
	]
		.filter(Boolean)
		.join('\n');

	const skills = await loadSkillsForStage('av_blueprint', channelId, doc.brief.format);
	const skillsBlock = formatSkillsPromptBlock(skills);
	const skillIds = skills.map((s) => s.id);

	const metrics = computeScriptMetrics(doc.narration.lines);
	const uniqueSpeakers = [...new Set(doc.narration.lines.map((l) => l.speaker))];
	const uniqueScenes = [...new Set(doc.narration.lines.map((l) => l.sceneId))].sort((a, b) => a - b);

	const scriptSummary = doc.narration.lines
		.map((l, i) => {
			const t = metrics.lineTimings[i];
			return `[${l.id}] S${l.sceneId} ${t.startSec.toFixed(1)}s–${t.endSec.toFixed(1)}s (${l.speaker}/${l.delivery}/${l.role}): "${l.text}"${l.onScreenText ? ` | OST: "${l.onScreenText}"` : ''}`;
		})
		.join('\n');

	const system = [
		`You are the Audio Director & GiveMotion Visual Director for Jollowframe Studio channel "${loaded.channel.name}".`,
		`Turn the locked narration script into a concrete, machine-readable AV production blueprint ready for our multi-engine TTS stack + FFmpeg + GiveMotion.`,
		`Palette rule: NEVER default to generic dark navy/blue or muddy low-contrast themes. Use the VISUAL LOOK LOCK tokens below exactly; the palette has been chosen from a curated, contrast-checked library.`,
		lookBlock,
		`TTS engines in priority order (pick the best fit; prefer "gemini-tts" as #1 default because lines sharing engine+voice are batched into 1 call/video, or "qwen3-tts" as #2 local RTX 3050 GPU expressive engine):`,
		`- "gemini-tts" (#1 Cloud Expressive, supports emotion instructions): ${GEMINI_TTS_VOICES.map((v) => v.id).join(', ')}.`,
		`- "qwen3-tts" (#2 Local GPU qwen3-tts-1.7b:q5_k, supports emotion instructions): ${QWEN_TTS_VOICES.map((v) => v.id).join(', ')}.`,
		`- "kokoro-onnx" (#3 Fast Local CPU, no emotion instructions): ${INSTALLED_KOKORO_VOICES.map((v) => v.id).join(', ')}.`,
		`- "edge-tts" (#4 Free Cloud Backup): ${EDGE_TTS_VOICES.map((v) => v.id).join(', ')}.`,
		`Allowed FFmpeg FX presets: ${Object.keys(VOICE_FX_PRESETS).join(', ')}.`,
		`Music modes (local GeneralUser-GS.sf2 SoundFont + SciPy DSP reverb): "procedural_groove" (default rhythmic groove), "soundfont_cinematic" (dark/dramatic strings + e-piano), "ambient_bed" (Brownian rain + hum + soft strings), "none". Supply concrete mood + chordProgression (e.g. "Dm -> C -> Bb -> A7").`,
		`SFX library: 89 local CC0 WAV/OGG cues matched by keyword in prompt/fileName (door, creak, book, page, glass, metal, wood, punch, footstep, cloth, bell, click, switch, glitch, confirmation, scroll, whoosh, pluck, scratch) — use concrete nouns so the right sample loads.`,
		`Built-in GiveMotion fonts (use ONLY these): ${GIVEMOTION_FONTS.join(', ')}.`,
		`Allowed channel visual styles: ${loaded.channel.allowedStyles.join(', ')}${doc.brief.format === 'serialized_interactive' ? ', ps1-ps2-low-poly' : ''}.`,
		skillsBlock ? `Active engine skills:\n\n${skillsBlock}` : '',
		`Respond with ONLY a valid JSON object.`
	]
		.filter(Boolean)
		.join('\n\n');

	const user = [
		`Design the complete AV Production Blueprint for:`,
		`Title: ${doc.brief.title}`,
		`Subject: ${doc.brief.subject}`,
		`Format: ${doc.brief.format} | Est duration: ${metrics.estimatedDurationSec}s | Scenes: ${uniqueScenes.join(', ')}`,
		`Speakers appearing in script: ${uniqueSpeakers.join(', ')}`,
		doc.brief.customDirectives ? `Custom directives: ${doc.brief.customDirectives}` : '',
		extraPromptBlock,
		`Timed Script Lines:\n${scriptSummary}`,
		`Return ONLY JSON matching this exact structure (include one speakers entry per speaker ID above, 4–6 lean SFX cues referencing valid lineId values, and one scenes entry per sceneId [${uniqueScenes.join(', ')}]):`,
		JSON.stringify({
			audioEngine: {
				masterLoudnessLufs: -16,
				whisperModel: 'base.en',
				speakers: [
					{
						speakerId: uniqueSpeakers[0] || 'narrator',
						label: 'Host',
						engine: 'gemini-tts',
						voiceId: 'Puck',
						baseSpeed: 1.14,
						fxPreset: 'clean_warm',
						notes: 'Delivery rationale'
					}
				]
			},
			music: {
				mode: 'procedural_groove',
				mood: 'specific subject-matched mood',
				bpm: 120,
				musicalKey: 'D minor',
				chordProgression: 'Dm -> C -> Bb -> A7',
				baseVolume: 0.28,
				duckRatio: 0.25,
				fadeInSec: 0.2,
				fadeOutSec: 1.0,
				pauseCue: {
					enabled: true,
					lineId: doc.narration.lines[Math.floor(doc.narration.lines.length / 2)]?.id || '',
					triggerWord: 'word',
					offsetSec: -0.25,
					durationSec: 0.85,
					duckToVolume: 0.08,
					reason: 'Why silence lands here'
				},
				notes: 'Instrumentation notes for procedural synthesis'
			},
			sfx: [
				{
					fileName: 'sfx-impact.wav',
					category: 'impact',
					lineId: doc.narration.lines[0]?.id || '',
					triggerWord: 'first',
					offsetSec: 0,
					volume: 0.8,
					durationSec: 0.45,
					prompt: 'Concrete sound synthesis description'
				}
			],
			visual: {
				style: loaded.channel.allowedStyles[0] || '2d-vector',
				lookId: chosenLook.id,
				paletteName: chosenLook.name,
				palette: chosenLook.palette,
				typography: chosenLook.typography,
				fps: 30,
				captions: {
					enabled: true,
					wordsPerLine: 4,
					position: 'bottom',
					bottomOffsetPx: 410,
					accentHex: chosenLook.palette.accent
				},
				lightingNote: 'Lighting / mood cue',
				thumbnailConcept: 'Bold 2-4 word frame idea for thumbnail',
				scenes: uniqueScenes.map((sid) => ({
					sceneId: sid,
					title: `Scene ${sid} title`,
					heroVisual: 'Single focal visual/prop',
					layoutAction: 'What animates on screen',
					cameraMove: 'push',
					transitionIn: 'push-left 0.35',
					motionEnergy: 'brisk',
					focalWord: 'keyword',
					notes: 'GiveMotion choreography tip'
				}))
			}
		})
	]
		.filter(Boolean)
		.join('\n\n');

	const res = await callGatewayJson(system, user, {
		model: options.model,
		stage: 'av_blueprint',
		temperature: 0.55,
		maxTokens: 4096
	});
	if (!res.ok || !res.data) {
		return { ok: false, error: res.error || 'AV Blueprint generation failed.' };
	}

	const raw = res.data;
	const fallback = createDefaultAvBlueprint(
		doc.brief.format,
		doc.brief.narratorProfile,
		doc.avBlueprint.visual.resolution,
		doc.avBlueprint.visual.fps
	);
	const validLineIds = new Set(doc.narration.lines.map((l) => l.id));

	const speakersIn: SpeakerVoiceSpec[] = (Array.isArray(raw?.audioEngine?.speakers) ? raw.audioEngine.speakers : [])
		.map((s: any): SpeakerVoiceSpec | null => {
			const sid = String(s?.speakerId || '').trim();
			if (!sid) return null;
			const rawEngine = String(s?.engine || 'gemini-tts').trim() as TtsEngineId;
			const engine: TtsEngineId = TTS_ENGINES.has(rawEngine) ? rawEngine : 'gemini-tts';
			const allowedVoices = new Set(voicesForEngine(engine).map((v) => v.id));
			const requestedVoice = String(s?.voiceId || '').trim();
			const voiceId = allowedVoices.has(requestedVoice)
				? requestedVoice
				: defaultVoiceForEngine(engine, sid);
			const rawFx = String(s?.fxPreset || 'clean_warm') as VoiceFxPreset;
			return {
				speakerId: sid,
				label: String(s?.label || sid),
				engine,
				voiceId,
				...(engine === 'gemini-tts' ? { geminiModel: 'google/gemini-3.8-flash-lite-tts' } : {}),
				...(engine === 'qwen3-tts' ? { qwenModel: 'qwen3-tts-1.7b:q5_k' } : {}),
				baseSpeed: safeNum(s?.baseSpeed, 1.14, 0.75, 1.45),
				fxPreset: FX_PRESETS.has(rawFx) ? rawFx : 'clean_warm',
				notes: String(s?.notes || '').trim()
			};
		})
		.filter((x: SpeakerVoiceSpec | null): x is SpeakerVoiceSpec => x !== null);

	// Guarantee every speaker present in the script has a voice spec
	for (const sid of uniqueSpeakers) {
		if (!speakersIn.some((s) => s.speakerId === sid)) {
			const existing = doc.avBlueprint.audioEngine.speakers.find((s) => s.speakerId === sid);
			speakersIn.push(
				existing || {
					speakerId: sid,
					label: sid,
					engine: 'gemini-tts',
					voiceId: defaultVoiceForEngine('gemini-tts', sid),
					geminiModel: 'google/gemini-3.8-flash-lite-tts',
					baseSpeed: sid.includes('entity') ? 0.9 : 1.14,
					fxPreset: sid.includes('entity') ? 'entity_deep_reverb' : 'clean_warm',
					notes: ''
				}
			);
		}
	}

	const rawMode = String(raw?.music?.mode || fallback.music.mode) as MusicMode;
	const sfx: SfxCue[] = (Array.isArray(raw?.sfx) ? raw.sfx : [])
		.map((c: any, idx: number): SfxCue | null => {
			const prompt = String(c?.prompt || '').trim();
			const rawFile = String(c?.fileName || `sfx-cue-${idx + 1}.wav`).trim();
			if (!prompt && !rawFile) return null;
			const cat = String(c?.category || 'impact').toLowerCase() as SfxCategory;
			const lineId = validLineIds.has(String(c?.lineId || '')) ? String(c.lineId) : null;
			return {
				id: uid('sfx'),
				fileName: rawFile.endsWith('.wav') || rawFile.endsWith('.mp3') ? rawFile : `${slugify(rawFile)}.wav`,
				category: SFX_CATEGORIES.has(cat) ? cat : 'impact',
				lineId,
				triggerWord: String(c?.triggerWord || '').trim().replace(/^@/, ''),
				offsetSec: safeNum(c?.offsetSec, 0, -2, 2),
				volume: safeNum(c?.volume, 0.75, 0.1, 1.0),
				durationSec: safeNum(c?.durationSec, 0.45, 0.1, 5.0),
				prompt
			};
		})
		.filter((x): x is SfxCue => x !== null)
		.slice(0, 12);

	const rawScenes: SceneShotPlan[] = Array.isArray(raw?.visual?.scenes)
		? raw.visual.scenes.map((sc: any, i: number) => {
				const cam = String(sc?.cameraMove || 'push').toLowerCase() as CameraMove;
				const en = String(sc?.motionEnergy || 'brisk').toLowerCase() as MotionEnergy;
				return {
					sceneId: Math.max(1, Math.round(Number(sc?.sceneId) || uniqueScenes[i] || i + 1)),
					title: String(sc?.title || `Scene ${i + 1}`).trim(),
					heroVisual: String(sc?.heroVisual || '').trim(),
					layoutAction: String(sc?.layoutAction || '').trim(),
					cameraMove: CAMERA_MOVES.has(cam) ? cam : 'push',
					transitionIn: String(sc?.transitionIn || (i === 0 ? 'cut' : 'push-left 0.35')).trim(),
					motionEnergy: MOTION_ENERGIES.has(en) ? en : 'brisk',
					focalWord: String(sc?.focalWord || '').trim(),
					notes: String(sc?.notes || '').trim()
				};
			})
		: [];

	// Ensure every scene referenced by script lines exists in shot list
	for (const sid of uniqueScenes) {
		if (!rawScenes.some((s) => s.sceneId === sid)) {
			rawScenes.push({
				sceneId: sid,
				title: `Scene ${sid}`,
				heroVisual: '',
				layoutAction: '',
				cameraMove: 'push',
				transitionIn: sid === 1 ? 'cut' : 'push-left 0.35',
				motionEnergy: 'brisk',
				focalWord: '',
				notes: ''
			});
		}
	}
	rawScenes.sort((a, b) => a.sceneId - b.sceneId);

	const rawPauseLine = String(raw?.music?.pauseCue?.lineId || '');
	const avBlueprint: AvBlueprintSection = {
		locked: false,
		basedOnNarrationHash: computeNarrationHash(doc.narration),
		audioEngine: {
			masterLoudnessLufs: safeNum(raw?.audioEngine?.masterLoudnessLufs, -16, -24, -10),
			truePeakDb: -1.5,
			sampleRateHz: 48000,
			whisperModel: 'base.en',
			speakers: speakersIn
		},
		music: {
			mode: MUSIC_MODES.has(rawMode) ? rawMode : fallback.music.mode,
			mood: String(raw?.music?.mood || fallback.music.mood).trim(),
			bpm: Math.round(safeNum(raw?.music?.bpm, fallback.music.bpm, 60, 180)),
			musicalKey: String(raw?.music?.musicalKey || fallback.music.musicalKey).trim(),
			chordProgression: String(raw?.music?.chordProgression || fallback.music.chordProgression).trim(),
			baseVolume: safeNum(raw?.music?.baseVolume, fallback.music.baseVolume, 0, 1),
			duckRatio: safeNum(raw?.music?.duckRatio, fallback.music.duckRatio, 0.05, 0.8),
			fadeInSec: safeNum(raw?.music?.fadeInSec, 0.2, 0, 4),
			fadeOutSec: safeNum(raw?.music?.fadeOutSec, 1.0, 0, 4),
			pauseCue: {
				enabled: Boolean(raw?.music?.pauseCue?.enabled ?? true),
				lineId: validLineIds.has(rawPauseLine) ? rawPauseLine : null,
				triggerWord: String(raw?.music?.pauseCue?.triggerWord || '').trim().replace(/^@/, ''),
				offsetSec: safeNum(raw?.music?.pauseCue?.offsetSec, -0.25, -2, 2),
				durationSec: safeNum(raw?.music?.pauseCue?.durationSec, 0.85, 0.1, 3),
				duckToVolume: safeNum(raw?.music?.pauseCue?.duckToVolume, 0.08, 0, 0.5),
				reason: String(raw?.music?.pauseCue?.reason || '').trim()
			},
			notes: String(raw?.music?.notes || '').trim()
		},
		sfx,
		visual: {
			style: String(raw?.visual?.style || doc.avBlueprint.visual.style || fallback.visual.style).trim(),
			lookId: chosenLook.id,
			motion: chosenLook.motion,
			paletteName: chosenLook.paletteName || chosenLook.name,
			palette: { ...chosenLook.palette },
			typography: { ...chosenLook.typography },
			resolution: doc.avBlueprint.visual.resolution || [1080, 1920],
			fps: Number(raw?.visual?.fps) === 60 ? 60 : 30,
			captions: {
				enabled: Boolean(raw?.visual?.captions?.enabled ?? true),
				wordsPerLine: Math.round(safeNum(raw?.visual?.captions?.wordsPerLine, 4, 2, 7)),
				position:
					raw?.visual?.captions?.position === 'center' || raw?.visual?.captions?.position === 'top'
						? raw.visual.captions.position
						: 'bottom',
				bottomOffsetPx: Math.round(safeNum(raw?.visual?.captions?.bottomOffsetPx, 410, 120, 900)),
				accentHex: chosenLook.palette.accent
			},
			scenes: rawScenes,
			lightingNote: String(raw?.visual?.lightingNote || '').trim(),
			thumbnailConcept: String(raw?.visual?.thumbnailConcept || '').trim()
		},
		modelUsed: res.modelUsed,
		skillsUsed: skillIds,
		generatedAt: new Date().toISOString(),
		lastAiUsage: {
			...(res.usage || {}),
			model: res.modelUsed || res.usage?.model,
			action: 'blueprint.generate',
			calls: 1,
			skillsUsed: skillIds,
			at: new Date().toISOString()
		}
	};

	const nextDoc: ProductionDocument = {
		...doc,
		avBlueprint
	};
	await saveProductionDoc(channelId, projectId, nextDoc);

	return {
		ok: true,
		avBlueprint,
		modelUsed: res.modelUsed,
		skillsUsed: skillIds,
		usage: res.usage
	};
}
