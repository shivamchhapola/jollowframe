import fs from 'fs-extra';
import path from 'node:path';
import { generateNarrationStage, generateAvBlueprintStage } from '../src/lib/server/production.ts';

const channelId = 'teeny-tiny-rabbit-holes';
const projectId = '008-the-city-built-inside-a-meteor-crater';
const dir = path.resolve(process.cwd(), '..', 'channels', channelId, 'projects', projectId);
const productionPath = path.join(dir, 'production.json');
let doc: any = await fs.readJson(productionPath);

const extra = 'Create a factual explainer about the verified inhabited impact structures of Nördlingen, Germany and Middlesboro, Kentucky. Do not mention Zeleny, Siberia, a 1907 impact, crater climate control, water catchment, heat storage, or any causal mechanism unless explicitly attached by a source URL. Mark every claim with status and sourceUrl. Use only the supplied Deccan Herald Nördlingen URL and Appalachian History Middlesboro URL.';
const narration = await generateNarrationStage(channelId, projectId, { doc, scope: 'full', extraPrompt: extra });
if (!narration.ok || !narration.narration) throw new Error(narration.error || 'Narration generation failed');
doc.narration = narration.narration;

doc.avBlueprint = { ...doc.avBlueprint, locked: false, basedOnNarrationHash: null, visual: { ...doc.avBlueprint.visual, scenes: [] } };
await fs.writeJson(productionPath, doc, { spaces: 2 });

const blueprint = await generateAvBlueprintStage(channelId, projectId, { doc, extraPrompt: 'Use verified Nördlingen and Middlesboro footage/maps. Clearly separate illustration and reconstruction shots. Do not depict unsupported Zeleny claims.' });
if (!blueprint.ok) throw new Error(blueprint.error || 'AV blueprint failed');
console.log(JSON.stringify({ narrationLines: doc.narration.lines.length, factChecks: doc.narration.factChecks.length, avOk: blueprint.ok }, null, 2));
