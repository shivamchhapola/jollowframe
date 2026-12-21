import fs from 'fs-extra';
import path from 'node:path';
import crypto from 'node:crypto';
import { assembleProjectAudio } from '../src/lib/server/audio.ts';

const channelId='teeny-tiny-rabbit-holes';
const projectId='008-the-city-built-inside-a-meteor-crater';
const dir=path.resolve(process.cwd(),'..','channels',channelId,'projects',projectId);
const productionPath=path.join(dir,'production.json');
const doc:any=await fs.readJson(productionPath);

const narrHash=crypto.createHash('sha1').update(JSON.stringify(doc.narration.lines)).digest('hex').slice(0,12);
doc.narration.locked=true;
doc.narration.basedOnBriefHash=narrHash;
doc.avBlueprint.locked=true;
doc.avBlueprint.basedOnNarrationHash=narrHash;
await fs.writeJson(productionPath,doc,{spaces:2});

const loaded:any=await fs.readJson(productionPath);
const result=await assembleProjectAudio(channelId,projectId,{doc:loaded,includeMusic:true,includeSfx:true,markAudioReady:true});
console.log(JSON.stringify(result,null,2));
