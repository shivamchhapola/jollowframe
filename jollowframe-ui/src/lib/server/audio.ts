import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'fs-extra';
import path from 'path';
import { getActiveGatewayConfig } from './gateways';
import { BASE_DIR, CHANNELS_DIR, isValidId, resolveSafeChild } from './paths';
import { loadOrCreateProductionDoc, saveProductionDoc } from './production';
import {
	computeAudioPlanHash,
	computeNarrationHash,
	defaultVoiceForEngine,
	VOICE_FX_PRESETS
} from '$lib/production-utils';
import type {
	AudioLineMeta,
	AudioStatusPayload,
	NarrationLine,
	ProductionDocument,
	SpeakerVoiceSpec,
	TimelineManifest,
	TtsEngineId
} from '$lib/types/production';

const execFileAsync = promisify(execFile);
const AUDIO_RUNNER = path.join(BASE_DIR, 'global', 'engine', 'scripts', 'studio_audio.py');

interface RawManifestEntry {
	lineId: string;
	fileName: string;
	engine: TtsEngineId;
	voiceId: string;
	durationSec: number;
	textHash: string;
	generatedAt: string;
	wordCount: number;
}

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

function getProjectDirs(channelId: string, projectId: string) {
	if (!isValidId(channelId) || !isValidId(projectId)) return null;
	const projectDir = resolveSafeChild(CHANNELS_DIR, channelId, 'projects', projectId);
	if (!projectDir) return null;
	const assetsDir = path.join(projectDir, 'assets');
	const linesDir = path.join(assetsDir, 'lines');
	return {
		projectDir,
		assetsDir,
		linesDir,
		manifestPath: path.join(linesDir, 'manifest.json'),
		timelinePath: path.join(projectDir, 'timeline.json'),
		videoJsonPath: path.join(projectDir, 'video.json'),
		wordsJsonPath: path.join(assetsDir, 'words.json')
	};
}

function resolveSpeakerSpec(doc: ProductionDocument, speakerId: string): SpeakerVoiceSpec {
	const found = doc.avBlueprint.audioEngine.speakers.find((s) => s.speakerId === speakerId);
	if (found) return found;
	return (
		doc.avBlueprint.audioEngine.speakers[0] || {
			speakerId: speakerId || 'narrator',
			label: 'Narrator',
			engine: 'gemini-tts',
			voiceId: 'Puck',
			geminiModel: 'google/gemini-3.8-flash-lite-tts',
			baseSpeed: 1.14,
			fxPreset: 'clean_warm'
		}
	);
}

function resolveFfmpegAf(spec: SpeakerVoiceSpec, masterLufs: number): string {
	if (spec.fxPreset === 'custom' && spec.customFfmpegAf?.trim()) {
		return spec.customFfmpegAf.trim();
	}
	const preset = VOICE_FX_PRESETS[spec.fxPreset]?.filter;
	return preset || `loudnorm=I=${masterLufs}:TP=-1.5:LRA=7`;
}

function lineHash(
	line: NarrationLine,
	engine: TtsEngineId,
	voiceId: string,
	fxPreset: string,
	speed: number
): string {
	return crypto
		.createHash('sha1')
		.update(`${line.text.trim()}|${engine}|${voiceId}|${fxPreset}|${speed.toFixed(2)}|${line.delivery}|${line.directionNote || ''}`)
		.digest('hex')
		.slice(0, 10);
}

function buildDeliveryInstructions(
	line: NarrationLine,
	spec: SpeakerVoiceSpec,
	doc?: ProductionDocument
): string {
	const parts: string[] = [];
	if (line.delivery && line.delivery !== 'normal') {
		parts.push(`Delivery style: ${line.delivery}.`);
	}
	const dir = line.directionNote?.trim() || '';
	// Avoid reading hook Frame-0 camera/visual descriptions as vocal acting instructions.
	const isFrameZeroVisual =
		line.role === 'hook' &&
		Boolean(dir) &&
		Boolean(
			doc?.narration.hookVariants?.some(
				(h) => (h.frameZeroVisual || '').trim().toLowerCase() === dir.toLowerCase()
			)
		);
	if (dir && !isFrameZeroVisual) {
		parts.push(`Direction: ${dir}.`);
	}
	if (spec.notes?.trim()) {
		parts.push(`Character voice note: ${spec.notes.trim()}.`);
	}
	return parts.join(' ').trim();
}

async function callGeminiTts(
	text: string,
	voiceId: string,
	model: string,
	instructions: string,
	outPath: string
): Promise<void> {
	const config = await getActiveGatewayConfig();
	const endpoint = `${config.baseUrl.replace(/\/+$/, '')}/audio/speech`;
	const tryOnce = async (withInstructions: boolean) => {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 35000);
		try {
			const payload: Record<string, any> = {
				model: model || 'google/gemini-3.8-flash-lite-tts',
				voice: voiceId || 'Puck',
				input: text,
				response_format: 'wav'
			};
			if (withInstructions && instructions) {
				payload.instructions = instructions;
			}
			return await fetch(endpoint, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {})
				},
				body: JSON.stringify(payload),
				signal: controller.signal
			});
		} finally {
			clearTimeout(timer);
		}
	};

	let res = await tryOnce(Boolean(instructions));
	if (!res.ok && res.status === 400 && instructions) {
		res = await tryOnce(false);
	}
	if (!res.ok) {
		const errText = await res.text().catch(() => '');
		throw new Error(`Gemini TTS HTTP ${res.status}: ${errText.slice(0, 180) || res.statusText}`);
	}
	const buf = Buffer.from(await res.arrayBuffer());
	if (buf.length < 256) {
		throw new Error('Gemini TTS returned an empty audio buffer.');
	}
	await fs.ensureDir(path.dirname(outPath));
	await fs.writeFile(outPath, buf);
}

async function runPythonRunner(subcommand: 'synth-line' | 'slice-batch' | 'assemble', job: Record<string, any>, jobFile: string) {
	await fs.ensureDir(path.dirname(jobFile));
	await fs.writeJson(jobFile, job, { spaces: 2 });
	try {
		const { stdout, stderr } = await execFileAsync('python', [AUDIO_RUNNER, subcommand, jobFile], {
			windowsHide: true,
			timeout: 180000,
			maxBuffer: 8 * 1024 * 1024
		});
		const lines = stdout
			.split(/\r?\n/)
			.map((l) => l.trim())
			.filter(Boolean);
		const lastLine = lines[lines.length - 1];
		if (!lastLine) {
			throw new Error(stderr.trim().slice(0, 240) || 'Audio runner produced no output.');
		}
		const parsed = JSON.parse(lastLine);
		if (!parsed.ok) {
			throw new Error(parsed.error || 'Audio runner failed.');
		}
		return parsed;
	} catch (err: any) {
		const rawOut = String(err?.stdout || '');
		const last = rawOut.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop();
		if (last && last.startsWith('{')) {
			try {
				const parsed = JSON.parse(last);
				if (parsed.error) throw new Error(parsed.error);
			} catch (inner) {
				if (inner instanceof Error && inner.message && !inner.message.includes('JSON')) {
					throw inner;
				}
			}
		}
		throw new Error(err?.message || 'Audio runner failed.');
	} finally {
		await fs.remove(jobFile).catch(() => {});
	}
}

async function readRawManifest(manifestPath: string): Promise<Record<string, RawManifestEntry>> {
	const raw = await fs.readJson(manifestPath).catch(() => null);
	if (!raw) return {};
	if (Array.isArray(raw)) {
		const out: Record<string, RawManifestEntry> = {};
		for (const entry of raw) {
			if (entry?.lineId) out[entry.lineId] = entry;
		}
		return out;
	}
	return typeof raw === 'object' ? raw : {};
}

export async function getAudioStatus(channelId: string, projectId: string): Promise<AudioStatusPayload> {
	const dirs = getProjectDirs(channelId, projectId);
	if (!dirs) {
		return {
			ok: false,
			lines: {},
			timeline: null,
			masterNarrationUrl: null,
			musicUrl: null,
			musicFileName: null,
			sfxFiles: [],
			wordsCount: 0,
			hasAudio: false
		};
	}

	const [loaded, rawManifest, timeline, assetFiles, wordsData] = await Promise.all([
		loadOrCreateProductionDoc(channelId, projectId),
		readRawManifest(dirs.manifestPath),
		fs.readJson(dirs.timelinePath).catch(() => null) as Promise<TimelineManifest | null>,
		fs.readdir(dirs.assetsDir).catch(() => []),
		fs.readJson(dirs.wordsJsonPath).catch(() => null)
	]);

	const doc = loaded?.doc;
	const linesOut: Record<string, AudioLineMeta> = {};

	if (doc) {
		const cacheBust = Date.now();
		for (const line of doc.narration.lines) {
			const entry = rawManifest[line.id];
			if (!entry) continue;
			const clipPath = path.join(dirs.linesDir, entry.fileName || `${line.id}.wav`);
			if (!(await fs.pathExists(clipPath))) continue;
			const sp = resolveSpeakerSpec(doc, line.speaker);
			const expectedHash = lineHash(line, entry.engine || sp.engine, entry.voiceId || sp.voiceId, sp.fxPreset, line.speed || sp.baseSpeed);
			linesOut[line.id] = {
				...entry,
				url: `/static/channels/${channelId}/projects/${projectId}/assets/lines/${entry.fileName}?v=${encodeURIComponent(entry.generatedAt || String(cacheBust))}`,
				stale: entry.textHash !== expectedHash
			};
		}
	}

	const masterNarrationFile = assetFiles.find((f) => /^narration\.(mp3|wav)$/i.test(f) && !f.startsWith('_'));
	const musicFileName = assetFiles.find((f) => /^(music|ambience)\.(mp3|wav)$/i.test(f)) || null;
	const sfxFiles = assetFiles
		.filter((f) => /^sfx-.*\.(wav|mp3)$/i.test(f))
		.sort()
		.map((fileName) => ({
			fileName,
			url: `/static/channels/${channelId}/projects/${projectId}/assets/${fileName}`
		}));

	return {
		ok: true,
		lines: linesOut,
		timeline,
		masterNarrationUrl: masterNarrationFile
			? `/static/channels/${channelId}/projects/${projectId}/assets/${masterNarrationFile}?v=${encodeURIComponent(timeline?.assembledAt || '1')}`
			: null,
		musicUrl: musicFileName
			? `/static/channels/${channelId}/projects/${projectId}/assets/${musicFileName}?v=${encodeURIComponent(timeline?.assembledAt || '1')}`
			: null,
		musicFileName,
		sfxFiles,
		wordsCount: Array.isArray(wordsData) ? wordsData.length : 0,
		hasAudio: Boolean(masterNarrationFile)
	};
}

async function clearAssembledOutputs(dirs: NonNullable<ReturnType<typeof getProjectDirs>>): Promise<string | undefined> {
	const oldTimeline = await fs.readJson(dirs.timelinePath).catch(() => null);
	const filesToRemove = [
		dirs.timelinePath,
		dirs.wordsJsonPath,
		path.join(dirs.assetsDir, 'narration.wav'),
		path.join(dirs.assetsDir, 'narration.mp3'),
		path.join(dirs.assetsDir, 'music.mp3'),
		path.join(dirs.assetsDir, 'ambience.mp3')
	];
	if (Array.isArray(oldTimeline?.sfx)) {
		for (const cue of oldTimeline.sfx) {
			if (cue?.fileName && !String(cue.fileName).includes('..')) {
				filesToRemove.push(path.join(dirs.assetsDir, path.basename(String(cue.fileName))));
			}
		}
	}
	await Promise.all(filesToRemove.map((p) => fs.remove(p).catch(() => {})));

	// Re-assembling is required: drop Audio/Video ready locks so Publish stays gated until redone.
	const prodPath = path.join(dirs.projectDir, 'production.json');
	const prod = await fs.readJson(prodPath).catch(() => null);
	if (prod && (prod.audio?.locked || prod.video?.locked)) {
		await fs.writeJson(
			prodPath,
			{
				...prod,
				updatedAt: new Date().toISOString(),
				audio: { ...(prod.audio || {}), locked: false, lockedAt: null },
				video: { ...(prod.video || {}), locked: false, lockedAt: null }
			},
			{ spaces: 2 }
		);
	}

	const videoJson = await fs.readJson(dirs.videoJsonPath).catch(() => null);
	if (videoJson) {
		const curStatus = String(videoJson?.status || 'scripted');
		if (curStatus === 'audio_ready') {
			const nextStatus = 'scripted';
			await fs.writeJson(dirs.videoJsonPath, { ...videoJson, status: nextStatus }, { spaces: 2 });
			return nextStatus;
		}
		return curStatus;
	}
	return undefined;
}

export async function synthesizeLines(
	channelId: string,
	projectId: string,
	options: {
		doc: ProductionDocument;
		lineIds?: string[];
		onlyMissingOrStale?: boolean;
		engineOverride?: TtsEngineId;
		voiceOverride?: string;
		alignWords?: boolean;
	}
): Promise<{
	ok: boolean;
	synthesizedCount?: number;
	batchedCalls?: number;
	clearedAssembled?: boolean;
	projectStatus?: string;
	errors?: Array<{ lineId: string; error: string }>;
	status?: AudioStatusPayload;
	error?: string;
}> {
	const dirs = getProjectDirs(channelId, projectId);
	if (!dirs) return { ok: false, error: 'Invalid channel or project ID.' };

	const doc = options.doc;
	if (!doc.narration.lines.length) {
		return { ok: false, error: 'No narration lines to synthesize.' };
	}

	// Persist latest script edits before recording clips
	await saveProductionDoc(channelId, projectId, doc);
	await fs.ensureDir(dirs.linesDir);

	const manifest = await readRawManifest(dirs.manifestPath);
	const targetSet = options.lineIds?.length ? new Set(options.lineIds) : null;
	const errors: Array<{ lineId: string; error: string }> = [];
	let synthesizedCount = 0;
	let batchedCalls = 0;
	const masterLufs = doc.avBlueprint.audioEngine.masterLoudnessLufs || -16;
	const whisperModel = doc.avBlueprint.audioEngine.whisperModel || 'base.en';

	// Collect pending work items first so Gemini TTS lines with the same voice/model batch into 1 RPD!
	interface PendingItem {
		line: NarrationLine;
		spec: SpeakerVoiceSpec;
		engine: TtsEngineId;
		voiceId: string;
		speed: number;
		expectedHash: string;
	}

	const pending: PendingItem[] = [];
	for (const line of doc.narration.lines) {
		if (targetSet && !targetSet.has(line.id)) continue;
		if (!line.text.trim()) continue;
		const spec = resolveSpeakerSpec(doc, line.speaker);
		const engine: TtsEngineId = options.engineOverride || spec.engine || 'gemini-tts';
		const voiceId =
			options.voiceOverride ||
			(options.engineOverride && options.engineOverride !== spec.engine
				? defaultVoiceForEngine(engine, spec.speakerId)
				: spec.voiceId || defaultVoiceForEngine(engine, spec.speakerId));
		const speed = Number(line.speed || spec.baseSpeed || 1.14);
		const expectedHash = lineHash(line, engine, voiceId, spec.fxPreset, speed);
		const existing = manifest[line.id];
		const clipPath = path.join(dirs.linesDir, `${line.id}.wav`);
		if (
			options.onlyMissingOrStale &&
			existing &&
			existing.textHash === expectedHash &&
			(await fs.pathExists(clipPath))
		) {
			continue;
		}
		pending.push({ line, spec, engine, voiceId, speed, expectedHash });
	}

	// Group 2+ Gemini TTS items with matching model+voice into a single 1-RPD request + Whisper slice-batch
	const geminiGroups = new Map<string, PendingItem[]>();
	const singleItems: PendingItem[] = [];
	for (const item of pending) {
		if (item.engine === 'gemini-tts') {
			const model = item.spec.geminiModel || 'google/gemini-3.8-flash-lite-tts';
			const key = `${model}|${item.voiceId}`;
			const arr = geminiGroups.get(key) || [];
			arr.push(item);
			geminiGroups.set(key, arr);
		} else {
			singleItems.push(item);
		}
	}

	for (const [groupKey, items] of geminiGroups.entries()) {
		if (items.length === 1) {
			singleItems.push(items[0]);
			continue;
		}
		const [model, voiceId] = groupKey.split('|');
		const batchRaw = path.join(dirs.linesDir, `_gemini_batch_${Date.now()}.wav`);
		const jobFile = path.join(dirs.linesDir, `_slice_job_${Date.now()}.json`);
		try {
			const combinedText = items
				.map((it) => {
					const t = it.line.text.trim();
					return /[.!?]$/.test(t) ? t : `${t}.`;
				})
				.join('\n\n');
			const toneNotes = [...new Set(items.map((it) => buildDeliveryInstructions(it.line, it.spec, doc)).filter(Boolean))];
			const instructions = [
				'Read each paragraph naturally with a clear 0.7 second silent pause between paragraphs. Do not rush across paragraph breaks, and let the final word of each paragraph finish completely.',
				...toneNotes
			]
				.join(' ')
				.trim();

			await callGeminiTts(combinedText, voiceId, model, instructions, batchRaw);
			batchedCalls += 1;

			const sliceRes = await runPythonRunner(
				'slice-batch',
				{
					masterRawPath: batchRaw,
					linesDir: dirs.linesDir,
					whisperModel,
					masterLoudnessLufs: masterLufs,
					lines: items.map((it) => ({
						lineId: it.line.id,
						text: it.line.text.trim(),
						ffmpegAf: resolveFfmpegAf(it.spec, masterLufs)
					}))
				},
				jobFile
			);

			const clipsArr: Array<{ lineId: string; fileName: string; durationSec: number; wordCount: number }> =
				Array.isArray(sliceRes?.clips) ? sliceRes.clips : [];
			const byId = new Map(clipsArr.map((c) => [c.lineId, c]));
			const nowIso = new Date().toISOString();
			for (const it of items) {
				const c = byId.get(it.line.id);
				if (!c) {
					errors.push({ lineId: it.line.id, error: 'Missing sliced clip from batch.' });
					continue;
				}
				manifest[it.line.id] = {
					lineId: it.line.id,
					fileName: c.fileName,
					engine: 'gemini-tts',
					voiceId,
					durationSec: Number(c.durationSec || 0),
					textHash: it.expectedHash,
					generatedAt: nowIso,
					wordCount: Number(c.wordCount || 0)
				};
				synthesizedCount += 1;
			}
		} catch (err) {
			const msg = err instanceof Error ? err.message : 'Batched Gemini TTS failed.';
			for (const it of items) {
				errors.push({ lineId: it.line.id, error: msg });
			}
		} finally {
			await fs.remove(batchRaw).catch(() => {});
		}
	}

	// Process individual lines (Qwen3-TTS local GPU, Kokoro local CPU, Edge cloud, or 1-line Gemini retake)
	for (const item of singleItems) {
		const { line, spec, engine, voiceId, speed, expectedHash } = item;
		const jobFile = path.join(dirs.linesDir, `_job_${line.id}.json`);
		const geminiTmp = path.join(dirs.linesDir, `_gemini_${line.id}.wav`);
		try {
			const instructions = buildDeliveryInstructions(line, spec, doc);
			let runnerEngine: string = engine;
			let rawAudioPath: string | undefined;
			if (engine === 'gemini-tts') {
				await callGeminiTts(
					line.text.trim(),
					voiceId,
					spec.geminiModel || 'google/gemini-3.8-flash-lite-tts',
					instructions,
					geminiTmp
				);
				runnerEngine = 'raw_file';
				rawAudioPath = geminiTmp;
			}

			const result = await runPythonRunner(
				'synth-line',
				{
					lineId: line.id,
					text: line.text.trim(),
					engine: runnerEngine,
					rawAudioPath,
					voiceId,
					speed,
					qwenModel: spec.qwenModel || 'qwen3-tts-1.7b:q5_k',
					instructions,
					edgeRate: spec.edgeRate,
					edgePitch: spec.edgePitch,
					ffmpegAf: resolveFfmpegAf(spec, masterLufs),
					masterLoudnessLufs: masterLufs,
					whisperModel,
					alignWords: options.alignWords !== false,
					linesDir: dirs.linesDir
				},
				jobFile
			);

			manifest[line.id] = {
				lineId: line.id,
				fileName: result.fileName || `${line.id}.wav`,
				engine,
				voiceId,
				durationSec: Number(result.durationSec || 0),
				textHash: expectedHash,
				generatedAt: new Date().toISOString(),
				wordCount: Number(result.wordCount || 0)
			};
			synthesizedCount += 1;
		} catch (err) {
			errors.push({
				lineId: line.id,
				error: err instanceof Error ? err.message : 'Synthesis failed.'
			});
		} finally {
			await fs.remove(geminiTmp).catch(() => {});
		}
	}

	// On full force-regenerate, prune stale manifest entries & orphaned clips from deleted lines
	const activeLineIds = new Set(doc.narration.lines.map((l) => l.id));
	if (!targetSet && !options.onlyMissingOrStale) {
		for (const key of Object.keys(manifest)) {
			if (!activeLineIds.has(key)) {
				const oldFile = manifest[key]?.fileName;
				if (oldFile) await fs.remove(path.join(dirs.linesDir, path.basename(oldFile))).catch(() => {});
				await fs.remove(path.join(dirs.linesDir, `${key}.words.json`)).catch(() => {});
				delete manifest[key];
			}
		}
	}

	await fs.writeJson(dirs.manifestPath, manifest, { spaces: 2 });

	// Clear stale assembled master/music/SFX/timeline whenever line clips change so stats match fresh recordings
	let clearedAssembled = false;
	let projectStatus: string | undefined;
	if (synthesizedCount > 0) {
		projectStatus = await clearAssembledOutputs(dirs);
		clearedAssembled = true;
	}

	const status = await getAudioStatus(channelId, projectId);
	return {
		ok: synthesizedCount > 0 || errors.length === 0,
		synthesizedCount,
		batchedCalls,
		clearedAssembled,
		projectStatus,
		errors,
		status,
		error: errors.length > 0 && synthesizedCount === 0 ? errors[0].error : undefined
	};
}

export async function assembleProjectAudio(
	channelId: string,
	projectId: string,
	options: {
		doc: ProductionDocument;
		includeMusic?: boolean;
		includeSfx?: boolean;
		markAudioReady?: boolean;
	}
): Promise<{
	ok: boolean;
	status?: AudioStatusPayload;
	projectStatus?: string;
	error?: string;
}> {
	const dirs = getProjectDirs(channelId, projectId);
	if (!dirs) return { ok: false, error: 'Invalid channel or project ID.' };

	const doc = options.doc;
	await saveProductionDoc(channelId, projectId, doc);

	const manifest = await readRawManifest(dirs.manifestPath);
	const linesSpec = doc.narration.lines.map((l) => {
		const sp = resolveSpeakerSpec(doc, l.speaker);
		const m = manifest[l.id];
		return {
			lineId: l.id,
			sceneId: l.sceneId,
			speaker: l.speaker,
			role: l.role,
			text: l.text,
			leadInSec: Number(l.leadInSec ?? 0),
			pauseAfterSec: Number(l.pauseAfterSec ?? 0.24),
			engine: m?.engine || sp.engine,
			voiceId: m?.voiceId || sp.voiceId
		};
	});

	const jobFile = path.join(dirs.assetsDir, '_assemble_job.json');
	const result = await runPythonRunner(
		'assemble',
		{
			projectId,
			channelId,
			projectDir: dirs.projectDir,
			outroHoldSec: Number(doc.narration.outroHoldSec ?? 0.6),
			masterLoudnessLufs: doc.avBlueprint.audioEngine.masterLoudnessLufs || -16,
			includeMusic: options.includeMusic !== false,
			includeSfx: options.includeSfx !== false,
			music: doc.avBlueprint.music,
			sfx: doc.avBlueprint.sfx,
			lines: linesSpec
		},
		jobFile
	);

	// Mark Audio Ready with content hashes so later script/blueprint edits flag it stale and unlock it.
	const assembledAt = new Date().toISOString();
	const markReady = options.markAudioReady !== false;
	doc.audio = {
		locked: markReady,
		lockedAt: markReady ? assembledAt : null,
		basedOnNarrationHash: computeNarrationHash(doc.narration),
		basedOnBlueprintHash: computeAudioPlanHash(doc.avBlueprint)
	};
	if (doc.video?.locked) {
		doc.video = { ...doc.video, locked: false, lockedAt: null };
	}
	await saveProductionDoc(channelId, projectId, doc);

	// Sync exact measured duration + optionally advance video.json status -> audio_ready
	const videoJson = await fs.readJson(dirs.videoJsonPath).catch(() => null);
	let nextStatus = String(videoJson?.status || 'scripted');
	if (videoJson) {
		const curRank = STATUS_RANK[nextStatus] ?? 0;
		if (options.markAudioReady !== false && curRank < STATUS_RANK.audio_ready) {
			nextStatus = 'audio_ready';
		}
		await fs.writeJson(
			dirs.videoJsonPath,
			{
				...videoJson,
				status: nextStatus,
				content: {
					...(videoJson.content || {}),
					target_duration_sec: Number(result.totalDurationSec || videoJson.content?.target_duration_sec || 40)
				}
			},
			{ spaces: 2 }
		);
	}

	const status = await getAudioStatus(channelId, projectId);
	return { ok: true, status, projectStatus: nextStatus };
}
