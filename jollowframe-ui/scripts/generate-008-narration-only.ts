import fs from 'fs-extra';
import path from 'node:path';
import { generateNarrationStage } from '../src/lib/server/production.ts';

const channelId = 'teeny-tiny-rabbit-holes';
const projectId = '008-the-city-built-inside-a-meteor-crater';
const projectDir = path.resolve(process.cwd(), '..', 'channels', channelId, 'projects', projectId);
const doc: any = await fs.readJson(path.join(projectDir, 'production.json'));
const extra = 'Create a factual explainer about the verified inhabited impact structures of Nördlingen, Germany and Middlesboro, Kentucky. Do not mention Zeleny, Siberia, a 1907 impact, crater climate control, water catchment, heat storage, or any causal mechanism unless explicitly attached by a source URL. Mark every claim with status and sourceUrl. Use only the supplied Deccan Herald Nördlingen URL and Appalachian History Middlesboro URL.';
const result = await generateNarrationStage(channelId, projectId, { doc, scope: 'full', extraPrompt: extra });
console.log(JSON.stringify(result, null, 2));
