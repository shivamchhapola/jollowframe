import fs from 'fs-extra';
import path from 'node:path';

const dir = path.resolve(process.cwd(), '..', 'channels', 'teeny-tiny-rabbit-holes', 'projects', '008-the-city-built-inside-a-meteor-crater');
const productionPath = path.join(dir, 'production.json');
const doc: any = await fs.readJson(productionPath);

const nordUrl = 'https://www.deccanherald.com/dhie/social-studies/2026/10/28/the-city-built-inside-a-meteorite-crater';
const middleUrl = 'https://www.appalachianhistory.net/2016/11/town-built-inside-crater.html';

const lines = [
  { id:'ln-nord-01', sceneId:1, role:'hook', speaker:'narrator', delivery:'normal', text:'Two towns sit inside real meteor craters.', onScreenText:'Town inside a crater', directionNote:'Aerial drone swoops over a circular rim with a town at its center', speed:1.14, leadInSec:0, pauseAfterSec:0.22, emphasisWords:['towns','meteor','craters'] },
  { id:'ln-nord-02', sceneId:2, role:'setup', speaker:'narrator', delivery:'normal', text:'Nördlingen, in southern Germany, looks like any medieval town at street level.', onScreenText:'Medieval German town', directionNote:'Calm, descriptive; slight pause after Germany', speed:1.14, leadInSec:0, pauseAfterSec:0.24, emphasisWords:['Nördlingen','medieval'] },
  { id:'ln-nord-03', sceneId:3, role:'setup', speaker:'narrator', delivery:'normal', text:'From above, the town rests within a circular depression formed by an ancient impact.', onScreenText:'Circular depression', directionNote:'Raised pitch on circular and impact', speed:1.14, leadInSec:0, pauseAfterSec:0.28, emphasisWords:['circular','impact'] },
  { id:'ln-nord-04', sceneId:4, role:'setup', speaker:'narrator', delivery:'normal', text:'Scientists date that impact to about 14.8 million years ago.', onScreenText:'14.8 million years ago', directionNote:'Brief, authoritative tone', speed:1.14, leadInSec:0, pauseAfterSec:0.3, emphasisWords:['14.8','million'] },
  { id:'ln-middle-05', sceneId:5, role:'setup', speaker:'narrator', delivery:'normal', text:'Across the Atlantic, Middlesboro, Kentucky shares the same rare geography.', onScreenText:'Middlesboro, KY', directionNote:'Gentle transition; emphasize rare geography', speed:1.14, leadInSec:0, pauseAfterSec:0.26, emphasisWords:['Atlantic','Middlesboro'] },
  { id:'ln-middle-06', sceneId:6, role:'setup', speaker:'narrator', delivery:'normal', text:'It is the only city in the United States built inside a meteor crater.', onScreenText:'Only US crater city', directionNote:'Assertive tone; pause after United States', speed:1.14, leadInSec:0, pauseAfterSec:0.32, emphasisWords:['only','meteor crater'] },
  { id:'ln-middle-07', sceneId:7, role:'setup', speaker:'narrator', delivery:'normal', text:'Erosion hides the rim, yet aerial views still reveal the crater outline.', onScreenText:'Rim still visible', directionNote:'Soft concluding tone', speed:1.14, leadInSec:0, pauseAfterSec:0.28, emphasisWords:['Erosion','aerial','outline'] },
];

doc.narration = {
  ...doc.narration,
  locked: false,
  basedOnBriefHash: doc.narration.basedOnBriefHash || '9f2cfe43',
  selectedHookId: 'hk-nord-01',
  hookVariants: [
    { id:'hk-nord-01', formula:'curiosity_gap', spoken:lines[0].text, onScreenText:lines[0].onScreenText, frameZeroVisual:lines[0].directionNote, rationale:'Verified two-place crater premise', source:'ai' },
  ],
  lines,
  loopNote:'The final crater outline visually loops back to the opening aerial rim.',
  ctaLine:'Which crater town would you explore first?',
  choices:null,
  factChecks:[
    { claim:'Nördlingen is within a meteor impact crater formed about 14.8 million years ago.', status:'verified', note:'Documented by supplied Deccan Herald research snippet.', sourceUrl:nordUrl },
    { claim:'Middlesboro, Kentucky is built within a meteor impact crater.', status:'verified', note:'Documented by supplied Appalachian History research snippet.', sourceUrl:middleUrl },
    { claim:'Middlesboro is the only city in the United States known to be built within a meteor crater.', status:'verified', note:'Directly stated in supplied research snippet.', sourceUrl:middleUrl },
  ],
  modelUsed:'openai/gpt-oss-120b',
  generatedAt:new Date().toISOString(),
};

doc.avBlueprint = {
  ...doc.avBlueprint,
  locked:false,
  basedOnNarrationHash:null,
  visual:{ ...doc.avBlueprint.visual, scenes:[] },
};
doc.audio = { locked:false, lockedAt:null, basedOnNarrationHash:null, basedOnBlueprintHash:null };
doc.updatedAt = new Date().toISOString();
await fs.writeJson(productionPath, doc, { spaces:2 });
console.log(`Applied verified 008 narration: ${lines.length} lines, ${doc.narration.factChecks.length} fact checks`);
