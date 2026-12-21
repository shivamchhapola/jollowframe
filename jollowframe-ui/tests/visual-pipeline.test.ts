import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'fs-extra';

import { evaluateFactualGate } from '../src/lib/server/visual/fact-gate.ts';
import { validateVisualBlueprint } from '../src/lib/server/visual/schema.ts';
import { generateVisualBlueprint } from '../src/lib/server/visual/blueprint-generator.ts';
import { DEFAULT_LICENSE_POLICY, evaluateLicense } from '../src/lib/server/visual/assets/licensing.ts';
import { rankAndFilterCandidates, scoreAssetCandidate } from '../src/lib/server/visual/assets/ranking.ts';
import { AssetCache } from '../src/lib/server/visual/assets/cache.ts';
import { resolveAssetsForShot } from '../src/lib/server/visual/assets/index.ts';
import { probeVideo, runCommand, validateAudioVideoSync } from '../src/lib/server/visual/renderers/ffmpeg.ts';
import { runVisualPipeline } from '../src/lib/server/visual/orchestrator.ts';
import type { AssetCandidate } from '../src/lib/server/visual/types.ts';
import type { AssetProvider } from '../src/lib/server/visual/assets/providers/wikimedia.ts';

const REPO_ROOT = path.resolve(process.cwd(), '..');
const FIXTURE_008_DIR = path.join(
	REPO_ROOT,
	'channels',
	'teeny-tiny-rabbit-holes',
	'projects',
	'008-the-city-built-inside-a-meteor-crater',
);

test('1. Visual Blueprint schema validation accepts valid generated blueprint and rejects broken one', async () => {
	const prod = await fs.readJson(path.join(FIXTURE_008_DIR, 'production.json'));
	const timeline = await fs.readJson(path.join(FIXTURE_008_DIR, 'timeline.json'));

	const bp = generateVisualBlueprint(prod, timeline);
	const ok = validateVisualBlueprint(bp, timeline.totalDurationSec);
	assert.equal(ok.valid, true, `Expected valid blueprint, got issues: ${JSON.stringify(ok.issues)}`);
	assert.equal(bp.shots.length, Object.keys(timeline.sceneCuts).length);
	assert.equal(bp.shots[0].startTime, 0);

	// Break timing and renderer enum
	const broken = structuredClone(bp);
	broken.shots[0].endTime = broken.shots[0].startTime;
	(broken.shots[1] as any).renderer = 'unknown_renderer';
	const bad = validateVisualBlueprint(broken, timeline.totalDurationSec);
	assert.equal(bad.valid, false);
	assert.ok(bad.issues.length >= 2);
});

test('2. Asset metadata and licensing validation rejects unclear IA & restrictive licenses', () => {
	// Never assume Internet Archive is public domain
	const iaUnknown = evaluateLicense('', 'internet-archive', 'Someone', DEFAULT_LICENSE_POLICY);
	assert.equal(iaUnknown.allowed, false);
	assert.match(iaUnknown.reason, /never assumed public domain/i);

	// Disallow NC and ND by default
	const nc = evaluateLicense('CC BY-NC 4.0', 'wikimedia', 'Author', DEFAULT_LICENSE_POLICY);
	assert.equal(nc.allowed, false);
	const nd = evaluateLicense('CC BY-ND 4.0', 'wikimedia', 'Author', DEFAULT_LICENSE_POLICY);
	assert.equal(nd.allowed, false);

	// Allow Public Domain, CC0, CC-BY-SA, NASA, Pexels
	const pd = evaluateLicense('Public Domain', 'wikimedia', null, DEFAULT_LICENSE_POLICY);
	assert.equal(pd.allowed, true);
	const ccBySa = evaluateLicense('CC BY-SA 4.0', 'wikimedia', 'Photographer', DEFAULT_LICENSE_POLICY);
	assert.equal(ccBySa.allowed, true);
	assert.equal(ccBySa.requiresAttribution, true);
	const nasa = evaluateLicense('', 'nasa', 'NASA', DEFAULT_LICENSE_POLICY);
	assert.equal(nasa.allowed, true);
	const pexels = evaluateLicense('Pexels License', 'pexels', 'Creator', DEFAULT_LICENSE_POLICY);
	assert.equal(pexels.allowed, true);
});

test('3. Asset relevance ranking prefers exact geographic match and falls back when none qualify', async () => {
	const req = {
		mediaTypes: ['image' as const],
		minWidth: 720,
		minHeight: 720,
		preferredProviders: ['wikimedia' as const, 'nasa' as const],
		requireVerifiedLicense: true,
		subjectKeywords: ['nordlingen', 'crater', 'aerial', 'town'],
		geographicTerms: ['Nördlingen'],
		rejectGenericStock: true,
	};

	const base: Omit<AssetCandidate, 'id' | 'title' | 'description' | 'provider' | 'relevanceScore'> = {
		sourceWebsite: 'https://commons.wikimedia.org',
		originalUrl: 'https://commons.wikimedia.org/wiki/File:Test.jpg',
		downloadUrl: 'https://upload.wikimedia.org/test.jpg',
		creator: 'Test Author',
		license: 'CC BY-SA 4.0',
		attributionRequired: true,
		attributionText: 'Test attribution',
		mediaType: 'image',
		width: 1600,
		height: 1200,
		durationSec: null,
		searchQuery: 'Nördlingen aerial view Ries crater',
		licenseEvaluation: {
			allowed: true,
			normalizedLicense: 'CC BY-SA 4.0',
			requiresAttribution: true,
			reason: 'ok',
		},
		localCachedPath: null,
	};

	const nordlingen = scoreAssetCandidate(
		{ ...base, id: '1', provider: 'wikimedia', title: 'Nordlingen aerial view crater town', description: 'Ries impact crater Germany', relevanceScore: 0 },
		req,
	);
	const genericCrater = scoreAssetCandidate(
		{ ...base, id: '2', provider: 'pexels', title: 'Random desert crater', description: 'Generic wallpaper texture', relevanceScore: 0 },
		req,
	);

	assert.ok(nordlingen.relevanceScore > genericCrater.relevanceScore);
	const ranked = rankAndFilterCandidates([genericCrater, nordlingen], req, 45);
	assert.equal(ranked.length, 1);
	assert.equal(ranked[0].id, '1');

	// Verify fallback ladder when provider returns only irrelevant candidates
	const tmpCacheDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ttrh-cache-'));
	try {
		const fakeProvider: AssetProvider = {
			id: 'wikimedia',
			label: 'Mock Wikimedia',
			isAvailable: () => true,
			async search() {
				return [genericCrater];
			},
		};
		const prod = await fs.readJson(path.join(FIXTURE_008_DIR, 'production.json'));
		const timeline = await fs.readJson(path.join(FIXTURE_008_DIR, 'timeline.json'));
		const bp = generateVisualBlueprint(prod, timeline);
		const photoShot = {
			...bp.shots[1],
			visualType: 'photo' as const,
			assetSourceRequirements: req,
			assetSearchQueries: ['Nördlingen aerial view Ries crater'],
		};
		const resolved = await resolveAssetsForShot(photoShot, {
			providers: [fakeProvider],
			cache: new AssetCache(tmpCacheDir),
			download: false,
		});
		assert.equal(resolved.usesIllustrativeFallback, true);
		assert.equal(resolved.isRealMedia, false);
		assert.equal(resolved.selectedAssets.length, 0);
	} finally {
		await fs.remove(tmpCacheDir);
	}
});

test('4. Audio/video duration synchronization validation catches drift', () => {
	const ok = validateAudioVideoSync(42.5, 42.645, 0.35);
	assert.equal(ok.ok, true);

	const bad = validateAudioVideoSync(38.0, 42.645, 0.35);
	assert.equal(bad.ok, false);
	assert.ok(bad.driftSec > 4);
});

test('5. Unsupported factual claims block render (Zeleny 1907 fixture) without touching locked files', async () => {
	const channelId = 'teeny-tiny-rabbit-holes';
	const projectId = '__test-ttrh-unverified-008';
	const projectDir = path.join(REPO_ROOT, 'channels', channelId, 'projects', projectId);
	await fs.remove(projectDir);
	await fs.ensureDir(projectDir);

	try {
		const baseTimeline = await fs.readJson(path.join(FIXTURE_008_DIR, 'timeline.json'));
		const unverifiedDoc = {
			version: 1,
			projectId,
			channelId,
			updatedAt: new Date().toISOString(),
			brief: {
				locked: true,
				title: 'The City Built Inside a Meteor Crater',
				subject: 'In Siberia, the settlement of Zeleny occupies the rim of a 1907 meteor impact.',
				angle: 'Living inside a giant scar',
				format: 'facts_explainer',
				narratorProfile: 'curious-science-host',
				targetDurationSec: 40,
				hasHumor: true,
				customDirectives: '',
				researchResults: [],
				verifiedSources: [],
			},
			narration: {
				locked: true,
				hookVariants: [],
				selectedHookId: null,
				lines: [
					{ id: 'ln-z1', sceneId: 1, role: 'setup', speaker: 'narrator', delivery: 'normal', text: 'Zeleny, Siberia, hugs the rim of a 1907 meteor impact.', onScreenText: 'Zeleny 1907', directionNote: '', speed: 1, pauseAfterSec: 0.2 },
					{ id: 'ln-z2', sceneId: 2, role: 'setup', speaker: 'narrator', delivery: 'normal', text: 'In winter, the crater stores heat, reducing frost in the town below.', onScreenText: 'Winter heat', directionNote: '', speed: 1, pauseAfterSec: 0.2 },
				],
				loopNote: '',
				factChecks: [
					{ claim: 'Zeleny, Siberia, hugs the rim of a 1907 meteor impact.', status: 'caution', note: 'No source confirms a Siberian settlement named Zeleny on a 1907 crater.' },
					{ claim: 'In winter, the crater stores heat, reducing frost in the town below.', status: 'caution', note: 'Thermal regulation claim not sourced for Zeleny.' },
					{ claim: 'Nördlingen is built inside a meteor crater.', status: 'verified', note: 'Confirmed by sources.', sourceUrl: 'https://example.org/nordlingen' },
				],
				skillsUsed: [],
			},
			avBlueprint: {
				locked: true,
				audioEngine: { masterLoudnessLufs: -16, truePeakDb: -1.5, sampleRateHz: 48000, whisperModel: 'base.en', speakers: [] },
				music: { mode: 'none', mood: '', bpm: 120, musicalKey: 'C', chordProgression: '', baseVolume: 0, duckRatio: 0.25, fadeInSec: 0.2, fadeOutSec: 0.2, pauseCue: { enabled: false, triggerWord: '', offsetSec: 0, durationSec: 0, duckToVolume: 0, reason: '' }, notes: '' },
				sfx: [],
				visual: {
					style: 'editorial', paletteName: 'midnight',
					palette: { bg: '#0f172a', surface: '#1e293b', ink: '#f8fafc', accent: '#f59e0b', secondary: '#38bdf8', danger: '#ef4444' },
					typography: { displayFont: 'Space Grotesk', bodyFont: 'Inter', monoFont: 'JetBrains Mono' },
					resolution: [1080, 1920], fps: 30,
					captions: { enabled: true, wordsPerLine: 4, position: 'bottom', bottomOffsetPx: 360, accentHex: '#f59e0b' },
					scenes: [],
				},
				skillsUsed: [],
			},
		};
		const prodPath = path.join(projectDir, 'production.json');
		await fs.writeJson(prodPath, unverifiedDoc, { spaces: 2 });
		await fs.writeJson(path.join(projectDir, 'timeline.json'), { ...baseTimeline, projectId, channelId }, { spaces: 2 });
		const prodBefore = await fs.readFile(prodPath, 'utf8');

		const gate = evaluateFactualGate(unverifiedDoc as any);
		assert.equal(gate.passed, false);
		assert.ok(gate.flaggedCount >= 2, `Expected >= 2 flagged claims, got ${gate.flaggedCount}`);
		assert.ok(gate.flaggedClaims.some((c) => /zeleny/i.test(c.claim)));
		assert.ok(gate.flaggedClaims.some((c) => /winter|heat|frost/i.test(c.claim)));

		const res = await runVisualPipeline({ channelId, projectId, skipAssetNetwork: true });
		assert.equal(res.ok, false);
		assert.equal(res.blockedByFactGate, true);
		assert.equal(res.stageFailed, 'fact_gate');
		assert.equal(res.finalOutputPath, null);

		const prodAfter = await fs.readFile(prodPath, 'utf8');
		assert.equal(prodAfter, prodBefore);

		// Also verify the corrected 008 production.json (all verified) passes the gate
		const prod008 = await fs.readJson(path.join(FIXTURE_008_DIR, 'production.json'));
		const gate008 = evaluateFactualGate(prod008);
		assert.equal(gate008.passed, true);
	} finally {
		await fs.remove(projectDir);
	}
});

test('6 & 7. Resumable failed-shot retry + real headless FFmpeg 1080x1920 30fps output', async () => {
	const channelId = 'teeny-tiny-rabbit-holes';
	const projectId = '__test-ttrh-pipeline-fixture';
	const projectDir = path.join(REPO_ROOT, 'channels', channelId, 'projects', projectId);

	await fs.remove(projectDir);
	await fs.ensureDir(path.join(projectDir, 'assets'));

	try {
		// Create a real 4-second silent audio file with FFmpeg
		const narrationPath = path.join(projectDir, 'assets', 'narration.mp3');
		const audioGen = await runCommand('ffmpeg', [
			'-y',
			'-f', 'lavfi',
			'-i', 'anullsrc=r=48000:cl=mono',
			'-t', '4',
			'-q:a', '9',
			'-acodec', 'libmp3lame',
			narrationPath,
		]);
		assert.equal(audioGen.code, 0, `Failed to generate test narration: ${audioGen.stderr}`);

		const words = [
			{ word: 'Nordlingen', start: 0.1, end: 0.8, lineId: 'ln-1', sceneId: 1 },
			{ word: 'sits', start: 0.85, end: 1.3, lineId: 'ln-1', sceneId: 1 },
			{ word: 'inside', start: 1.35, end: 1.9, lineId: 'ln-1', sceneId: 1 },
			{ word: 'Ries.', start: 2.1, end: 3.4, lineId: 'ln-2', sceneId: 2 },
		];
		await fs.writeJson(path.join(projectDir, 'assets', 'words.json'), words);

		await fs.writeJson(path.join(projectDir, 'production.json'), {
			version: 1,
			projectId,
			channelId,
			updatedAt: new Date().toISOString(),
			brief: {
				locked: true,
				title: 'Test Verified Crater Short',
				subject: 'Nördlingen sits inside the Nördlinger Ries impact crater.',
				angle: 'Verified test fixture',
				format: 'facts_explainer',
				narratorProfile: 'curious-science-host',
				targetDurationSec: 4,
				hasHumor: false,
				customDirectives: '',
				researchResults: [],
				verifiedSources: ['https://example.org/ries'],
			},
			narration: {
				locked: true,
				hookVariants: [],
				selectedHookId: null,
				lines: [
					{
						id: 'ln-1',
						sceneId: 1,
						role: 'hook',
						speaker: 'narrator',
						delivery: 'normal',
						text: 'Nordlingen sits inside a meteor crater.',
						onScreenText: 'Nordlingen Crater',
						directionNote: '',
						speed: 1,
						pauseAfterSec: 0.2,
					},
					{
						id: 'ln-2',
						sceneId: 2,
						role: 'setup',
						speaker: 'narrator',
						delivery: 'normal',
						text: 'Geologists call it the Ries impact structure.',
						onScreenText: 'Ries Structure',
						directionNote: '',
						speed: 1,
						pauseAfterSec: 0.2,
					},
				],
				loopNote: '',
				factChecks: [
					{
						claim: 'Nordlingen sits inside the Ries impact crater.',
						status: 'verified',
						note: 'Confirmed test fixture.',
						sourceUrl: 'https://example.org/ries',
					},
				],
				skillsUsed: [],
			},
			avBlueprint: {
				locked: true,
				audioEngine: {
					masterLoudnessLufs: -16,
					truePeakDb: -1.5,
					sampleRateHz: 48000,
					whisperModel: 'base.en',
					speakers: [],
				},
				music: {
					mode: 'none',
					mood: 'none',
					bpm: 120,
					musicalKey: 'C',
					chordProgression: '',
					baseVolume: 0,
					duckRatio: 0.25,
					fadeInSec: 0.2,
					fadeOutSec: 0.2,
					pauseCue: { enabled: false, triggerWord: '', offsetSec: 0, durationSec: 0, duckToVolume: 0, reason: '' },
					notes: '',
				},
				sfx: [],
				visual: {
					style: 'editorial',
					paletteName: 'midnight',
					palette: {
						bg: '#0f172a',
						surface: '#1e293b',
						ink: '#f8fafc',
						accent: '#f59e0b',
						secondary: '#38bdf8',
						danger: '#ef4444',
					},
					typography: { displayFont: 'Space Grotesk', bodyFont: 'Inter', monoFont: 'JetBrains Mono' },
					resolution: [1080, 1920],
					fps: 30,
					captions: { enabled: true, wordsPerLine: 4, position: 'bottom', bottomOffsetPx: 360, accentHex: '#f59e0b' },
					scenes: [
						{ sceneId: 1, title: 'Hook', heroVisual: 'Title card', layoutAction: '', cameraMove: 'static', transitionIn: 'fade', motionEnergy: 'calm', focalWord: 'crater', notes: '' },
						{ sceneId: 2, title: 'Diagram', heroVisual: 'Cross section', layoutAction: '', cameraMove: 'static', transitionIn: 'fade', motionEnergy: 'calm', focalWord: 'Ries', notes: '' },
					],
				},
				skillsUsed: [],
			},
		});

		await fs.writeJson(path.join(projectDir, 'timeline.json'), {
			version: 1,
			projectId,
			channelId,
			assembledAt: new Date().toISOString(),
			totalDurationSec: 4,
			outroHoldSec: 0.2,
			sceneCuts: { '1': 0, '2': 2 },
			clips: [
				{ lineId: 'ln-1', index: 0, sceneId: 1, speaker: 'narrator', role: 'hook', text: 'Nordlingen sits inside a meteor crater.', file: 'assets/lines/ln-1.wav', leadInSec: 0, startSec: 0, endSec: 1.8, durationSec: 1.8, pauseAfterSec: 0.2, engine: 'test', voiceId: 'test' },
				{ lineId: 'ln-2', index: 1, sceneId: 2, speaker: 'narrator', role: 'setup', text: 'Geologists call it the Ries impact structure.', file: 'assets/lines/ln-2.wav', leadInSec: 0, startSec: 2, endSec: 3.8, durationSec: 1.8, pauseAfterSec: 0.2, engine: 'test', voiceId: 'test' },
			],
			sfx: [],
			musicFile: null,
			narrationFile: 'assets/narration.mp3',
			wordsFile: 'assets/words.json',
		});

		// First run: fail shot-02 intentionally after rendering shot-01
		const callsRun1: string[] = [];
		const run1 = await runVisualPipeline({
			channelId,
			projectId,
			skipAssetNetwork: true,
			config: { maxShotRetries: 0 },
			customShotRenderer: async (shot, outputPath, _workDir, opts) => {
				callsRun1.push(shot.shotId);
				if (shot.shotId === 'shot-02') {
					return { ok: false, rendererUsed: 'ffmpeg', error: 'Simulated transient error' };
				}
				const r = await runCommand('ffmpeg', [
					'-y',
					'-f', 'lavfi',
					'-i', `color=c=0x0f172a:s=${opts.width}x${opts.height}:r=${opts.fps}:d=${shot.endTime - shot.startTime}`,
					'-c:v', 'libx264',
					'-preset', 'ultrafast',
					'-pix_fmt', 'yuv420p',
					'-an',
					outputPath,
				]);
				return { ok: r.code === 0, rendererUsed: 'ffmpeg', error: r.stderr };
			},
		});
		assert.equal(run1.ok, false);
		assert.equal(run1.stageFailed, 'render_shots');
		assert.deepEqual(callsRun1, ['shot-01', 'shot-02']);

		// Second run: must REUSE shot-01 and ONLY render shot-02!
		const callsRun2: string[] = [];
		const run2 = await runVisualPipeline({
			channelId,
			projectId,
			skipAssetNetwork: true,
			config: { maxShotRetries: 0 },
			customShotRenderer: async (shot, outputPath, _workDir, opts) => {
				callsRun2.push(shot.shotId);
				const r = await runCommand('ffmpeg', [
					'-y',
					'-f', 'lavfi',
					'-i', `color=c=0x1e293b:s=${opts.width}x${opts.height}:r=${opts.fps}:d=${shot.endTime - shot.startTime}`,
					'-c:v', 'libx264',
					'-preset', 'ultrafast',
					'-pix_fmt', 'yuv420p',
					'-an',
					outputPath,
				]);
				return { ok: r.code === 0, rendererUsed: 'ffmpeg', error: r.stderr };
			},
		});
		assert.equal(run2.ok, true, `Expected resumed run to succeed, got: ${run2.error}`);
		assert.deepEqual(callsRun2, ['shot-02'], 'Expected only failed shot-02 to be re-rendered');
		assert.equal(run2.state.shots['shot-01'].status, 'skipped_cached');
		assert.ok(run2.finalOutputPath && (await fs.pathExists(run2.finalOutputPath)));
		assert.ok(run2.captionsSrtPath && (await fs.pathExists(run2.captionsSrtPath)));
		assert.ok(run2.attribution);

		const probe = await probeVideo(run2.finalOutputPath!);
		assert.equal(probe.valid, true);
		assert.equal(probe.width, 1080);
		assert.equal(probe.height, 1920);
		assert.equal(probe.fps, 30);
		assert.equal(probe.hasAudio, true);
		assert.equal(run2.audioVideoSync?.ok, true);
	} finally {
		await fs.remove(projectDir);
	}
});
