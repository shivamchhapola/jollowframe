import fs from 'fs-extra';
import path from 'node:path';
import { generateNarrationStage, generateAvBlueprintStage } from '../src/lib/server/production.ts';
import { assembleProjectAudio } from '../src/lib/server/audio.ts';

const channelId = 'teeny-tiny-rabbit-holes';
const projectId = '008-the-city-built-inside-a-meteor-crater';
const projectDir = path.resolve(process.cwd(), '..', 'channels', channelId, 'projects', projectId);
const productionPath = path.join(projectDir, 'production.json');
let doc: any = await fs.readJson(productionPath);

const extra = 'Create a factual explainer about the verified inhabited impact structures of Nördlingen, Germany and Middlesboro, Kentucky. Do not mention Zeleny, Siberia, a 1907 impact, crater climate control, water catchment, heat storage, or any causal mechanism unless it is explicitly attached by a source URL. Mark every factual claim with a status and sourceUrl. Use only the two supplied verified research URLs.';

console.log('[008] generating narration');
const narration = await generateNarrationStage(channelId, projectId, { doc, scope: 'full', extraPrompt: extra });
if (!narration.ok) throw new Error(narration.error || 'Narration generation failed');
if (!narration.doc) throw new Error('Narration generation succeeded but did not return the updated document');
doc = narration.doc;
await fs.writeJson(productionPath, doc, { spaces: 2 });
console.log(`[008] narration: ${doc.narration.lines?.length || 0} lines, ${(doc.narration.factChecks || []).length} fact checks`);

console.log('[008] generating AV blueprint');
const blueprint = await generateAvBlueprintStage(channelId, projectId, { doc, extraPrompt: 'Use verified locations and clearly distinguish map/illustrative shots from photographs. Do not depict unsupported Zeleny claims as established fact.' });
if (!blueprint.ok || !blueprint.doc) throw new Error(blueprint.error || 'AV blueprint generation failed');
doc = blueprint.doc;
await fs.writeJson(productionPath, doc, { spaces: 2 });
console.log(`[008] AV scenes: ${doc.avBlueprint.visual?.scenes?.length || 0}`);

console.log('[008] assembling existing-style audio');
const audio = await assembleProjectAudio(channelId, projectId, { doc, includeMusic: true, includeSfx: true, markAudioReady: true });
if (!audio.ok) throw new Error(audio.error || 'Audio assembly failed');
console.log(`[008] audio duration: ${audio.timeline?.totalDurationSec || 'unknown'}s`);
