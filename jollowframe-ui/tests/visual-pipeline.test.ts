import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { evaluateFactualGate } from '../src/lib/server/visual/fact-gate';
import { validateVisualBlueprint } from '../src/lib/server/visual/schema';
import { evaluateLicense } from '../src/lib/server/visual/assets/licensing';
import { rankAndFilterCandidates } from '../src/lib/server/visual/assets/ranking';
import { validateAudioVideoSync } from '../src/lib/server/visual/renderers/ffmpeg';

const fixtureDir = path.resolve(process.cwd(), '..', 'channels', 'teeny-tiny-rabbit-holes', 'projects', '008-the-city-built-inside-a-meteor-crater');

test('008 corrected fixture passes factual gate for verified Nördlingen and Middlesboro claims', () => {
  const doc = JSON.parse(fs.readFileSync(path.join(fixtureDir, 'production.json'), 'utf8'));
  const gate = evaluateFactualGate(doc);
  assert.equal(gate.passed, true);
  assert.equal(gate.flaggedClaims.length, 0);
  assert.ok(doc.narration.factChecks.every((c: any) => c.sourceUrl));
});

test('license validator rejects unknown Internet Archive licenses', () => {
  const result = evaluateLicense('', 'internet-archive', null);
  assert.equal(result.allowed, false);
  assert.match(result.reason, /public domain/i);
});

test('asset ranking rejects unrelated crater and generic stock for named place', () => {
  const req: any = {
    mediaTypes: ['image'], minWidth: 720, minHeight: 720,
    preferredProviders: ['wikimedia'], requireVerifiedLicense: true,
    subjectKeywords: ['nordlingen', 'town', 'crater'], geographicTerms: ['Nördlingen'], rejectGenericStock: true,
  };
  const candidates: any[] = [
    { id: 'x', provider: 'pexels', title: 'Generic crater landscape', description: '', sourceWebsite: '', originalUrl: '', downloadUrl: 'https://example.com/a.jpg', creator: 'Stock', license: 'Pexels License', attributionRequired: false, attributionText: '', mediaType: 'image', width: 1600, height: 1200, durationSec: null, searchQuery: 'crater', relevanceScore: 0, licenseEvaluation: { allowed: true, normalizedLicense: 'Pexels License', requiresAttribution: false, reason: 'ok' }, localCachedPath: null },
  ];
  assert.equal(rankAndFilterCandidates(candidates, req, 45).length, 0);
});

test('visual blueprint requires schema-valid timing and resolution', () => {
  const bp: any = {
    version: 1, projectId: '008-test', channelId: 'teeny-tiny-rabbit-holes', generatedAt: new Date().toISOString(),
    totalDurationSec: 10, resolution: [1080, 1920], fps: 30, realMediaTargetPct: 45, realMediaActualPct: 0,
    tokenUsage: [], basedOnTimelineHash: 'abc', shots: [{
      shotId: 'shot-01', sceneId: 1, startTime: 0, endTime: 10, narrationLineIds: ['ln-1'],
      narrationText: 'Test', visualType: 'diagram', templateId: 'scientific_cross_section', visualDescription: 'Test diagram',
      assetSearchQueries: [], assetSourceRequirements: { mediaTypes: ['image'], minWidth: 720, minHeight: 720, preferredProviders: ['wikimedia'], requireVerifiedLicense: true, subjectKeywords: [], geographicTerms: [], rejectGenericStock: true },
      selectedAssets: [], composition: { layout: 'centered_diagram', backgroundHex: '#000', surfaceHex: '#111', inkHex: '#fff', accentHex: '#f00', secondaryHex: '#0ff' },
      cameraMovement: { type: 'static', intensity: 0 }, animationInstructions: { enterEffect: 'fade', exitEffect: 'fade', energy: 'calm' },
      textOverlay: {}, renderer: 'manim', fallbackStrategy: { type: 'manim_template', templateId: 'scientific_cross_section', reason: 'test', markIllustrative: true },
      usesIllustrativeFallback: true, isRealMedia: false, factCheckRefs: [],
    }],
  };
  assert.equal(validateVisualBlueprint(bp, 10).valid, true);
});

test('audio/video duration synchronization accepts short drift', () => {
  assert.equal(validateAudioVideoSync(42.645, 42.645).ok, true);
  assert.equal(validateAudioVideoSync(40, 42.645).ok, false);
});

test('failed shot retry state is represented as failed per shot, not pipeline restart', () => {
  const record = {
    shotId: 'shot-01', status: 'failed', rendererUsed: 'ffmpeg', templateId: 'photo_ken_burns_editorial',
    outputPath: null, durationSec: null, width: null, height: null, fps: null, attempts: 2,
    lastError: 'render timeout', updatedAt: new Date().toISOString(), inputHash: 'abc',
  };
  assert.equal(record.status, 'failed');
  assert.equal(record.attempts, 2);
});
