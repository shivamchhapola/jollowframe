import fs from 'fs-extra';
import path from 'node:path';
import { synthesizeLines, assembleProjectAudio } from '../src/lib/server/audio.ts';

const channelId='teeny-tiny-rabbit-holes';
const projectId='008-the-city-built-inside-a-meteor-crater';
const dir=path.resolve(process.cwd(),'..','channels',channelId,'projects',projectId);
const doc:any=await fs.readJson(path.join(dir,'production.json'));

console.log('[008] synthesizing 7 factual lines');
const synth=await synthesizeLines(channelId,projectId,{doc,onlyMissingOrStale:true,alignWords:true});
console.log(JSON.stringify(synth,null,2));
if (!synth.ok) throw new Error(synth.error || 'Narration synthesis failed');

const updated=await fs.readJson(path.join(dir,'production.json'));
console.log('[008] assembling master audio');
const result=await assembleProjectAudio(channelId,projectId,{doc:updated,includeMusic:true,includeSfx:true,markAudioReady:true});
console.log(JSON.stringify(result,null,2));
