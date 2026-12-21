import fs from 'fs-extra';
import path from 'node:path';
import { generateAvBlueprintStage } from '../src/lib/server/production.ts';

const channelId='teeny-tiny-rabbit-holes';
const projectId='008-the-city-built-inside-a-meteor-crater';
const dir=path.resolve(process.cwd(),'..','channels',channelId,'projects',projectId);
const doc:any=await fs.readJson(path.join(dir,'production.json'));
const result=await generateAvBlueprintStage(channelId,projectId,{doc,extraPrompt:'Use only verified Nördlingen and Middlesboro locations. Separate real aerial/map assets from clearly labeled illustrations. Do not include Zeleny or 1907 claims.'});
console.log(JSON.stringify(result,null,2));
