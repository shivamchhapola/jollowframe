import { runVisualPipeline } from '../src/lib/server/visual/pipeline.ts';

const [channelId, projectId] = process.argv.slice(2);
if (!channelId || !projectId) {
  console.error('Usage: npm run visual -- <channelId> <projectId>');
  process.exit(2);
}

const result = await runVisualPipeline(channelId, projectId, {
  log: (message) => console.log(message),
});

console.log(JSON.stringify({
  ok: result.ok,
  blocked: result.blocked,
  finalOutput: result.finalOutput,
  factGateSummary: result.factGate?.summary,
}, null, 2));

if (!result.ok) process.exit(1);
