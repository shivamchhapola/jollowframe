import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'fs-extra';
import { renderShotWithFfmpeg, probeVideo, composeFinalVideo } from '../src/lib/server/visual/renderers/ffmpeg';

const syntheticShot: any = {
  shotId: 'shot-test', sceneId: 1, startTime: 0, endTime: 2,
  narrationLineIds: ['ln-test'], narrationText: 'Test narration', visualType: 'diagram',
  templateId: 'scientific_cross_section', visualDescription: 'Test cross-section',
  assetSearchQueries: [],
  assetSourceRequirements: { mediaTypes: ['image'], minWidth: 720, minHeight: 720, preferredProviders: ['wikimedia'], requireVerifiedLicense: true, subjectKeywords: [], geographicTerms: [], rejectGenericStock: true },
  selectedAssets: [],
  composition: { layout: 'centered_diagram', backgroundHex: '#0f172a', surfaceHex: '#1e293b', inkHex: '#f8fafc', accentHex: '#f59e0b', secondaryHex: '#38bdf8' },
  cameraMovement: { type: 'static', intensity: 0 },
  animationInstructions: { enterEffect: 'fade', exitEffect: 'fade', energy: 'calm' },
  textOverlay: { eyebrow: 'TEST', headline: 'Headless output', isIllustrativeBadge: true },
  renderer: 'ffmpeg', fallbackStrategy: { type: 'ffmpeg_editorial_card', templateId: 'scientific_cross_section', reason: 'test', markIllustrative: true },
  usesIllustrativeFallback: true, isRealMedia: false, factCheckRefs: [],
};

test('successful headless FFmpeg shot and final composition', async () => {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'jollowframe-visual-'));
  const shotPath = path.join(work, 'shot.mp4');
  const finalPath = path.join(work, 'final.mp4');

  const rendered = await renderShotWithFfmpeg(syntheticShot, shotPath, { width: 1080, height: 1920, fps: 30 });
  assert.equal(rendered.ok, true);

  const probe = await probeVideo(shotPath);
  assert.equal(probe.valid, true);
  assert.equal(probe.width, 1080);
  assert.equal(probe.height, 1920);

  const timeline: any = { version: 1, projectId: 'test', channelId: 'test', assembledAt: new Date().toISOString(), totalDurationSec: 2, outroHoldSec: 0, sceneCuts: { 1: 0 }, clips: [] };
  const composed = await composeFinalVideo({ shotPaths: [shotPath], outputPath: finalPath, narrationPath: null, musicPath: null, timeline, workDir: work, fps: 30 });
  assert.equal(composed.ok, true);
  const finalProbe = await probeVideo(finalPath);
  assert.equal(finalProbe.valid, true);
  assert.equal(finalProbe.width, 1080);
  assert.equal(finalProbe.height, 1920);
  await fs.remove(work);
});

