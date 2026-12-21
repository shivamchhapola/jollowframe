import fs from 'fs-extra';
import path from 'node:path';

const dir = path.resolve(process.cwd(), '..', 'channels', 'teeny-tiny-rabbit-holes', 'projects', '008-the-city-built-inside-a-meteor-crater');
const productionPath = path.join(dir, 'production.json');
const doc: any = await fs.readJson(productionPath);

const sourceNordlingen = 'https://www.deccanherald.com/dhie/social-studies/2026/10/28/the-city-built-inside-a-meteorite-crater';
const sourceMiddlesboro = 'https://www.appalachianhistory.net/2016/11/town-built-inside-crater.html';

doc.brief = {
  ...doc.brief,
  locked: true,
  title: 'The Real Towns Built Inside Meteor Craters',
  subject: 'Nördlingen, Germany and Middlesboro, Kentucky are two towns documented as lying inside meteor impact structures. The script focuses only on those verified facts and does not claim that Zeleny, Siberia or an additional 1907 impact is verified.',
  angle: 'Verified inhabited impact craters',
  customDirectives: 'Do not mention Zeleny, Siberia or a 1907 impact. Describe Nördlingen and Middlesboro only. Use separate, clearly labeled map or aerial shots. Any crater mechanism beyond existence must be marked illustrative and not presented as measured local data.',
  targetDurationSec: 40,
  researchQuery: 'inhabited meteor impact craters Nördlingen Middlesboro',
  verifiedSources: [sourceNordlingen, sourceMiddlesboro],
};

doc.narration = {
  ...doc.narration,
  locked: false,
  lines: [],
  selectedHookId: null,
  hookVariants: [],
  factChecks: [],
  loopNote: 'Ends by contrasting two documented inhabited craters.',
  ctaLine: 'Follow for more hidden-world wonders.',
};

doc.avBlueprint = {
  ...doc.avBlueprint,
  locked: false,
  basedOnNarrationHash: null,
  visual: {
    ...doc.avBlueprint.visual,
    scenes: [],
  },
};
doc.audio = { locked: false, lockedAt: null, basedOnNarrationHash: null, basedOnBlueprintHash: null };
doc.video = { ...(doc.video || {}), locked: false, lockedAt: null };

doc.updatedAt = new Date().toISOString();
await fs.writeJson(productionPath, doc, { spaces: 2 });

console.log(`Reset 008 concept/narration/AV/audio state while preserving projectId and existing source facts: ${dir}`);
