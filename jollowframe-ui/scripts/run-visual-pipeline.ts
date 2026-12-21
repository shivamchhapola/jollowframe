/**
 * Headless CLI entry point for the Teeny Tiny Rabbit Holes Visual Production Pipeline.
 *
 * Usage (from jollowframe-ui/):
 *   node --experimental-strip-types scripts/run-visual-pipeline.ts \
 *     --channel teeny-tiny-rabbit-holes \
 *     --project 008-the-city-built-inside-a-meteor-crater
 *
 * Flags:
 *   --channel <id>               Channel ID (default: teeny-tiny-rabbit-holes)
 *   --project <id>               Project ID (required)
 *   --skip-assets                Skip live network asset search/download
 *   --force-blueprint            Regenerate Director plan + Visual Blueprint even if cached
 *   --allow-unverified           Override factual gate (VISUAL TEST ONLY; never publish)
 *   --no-llm                     Use the deterministic planner instead of the LLM Director
 *   --retry-shot <shotId>        Retry only a specific shot ID (repeatable)
 */

import { runVisualPipeline } from "../src/lib/server/visual/orchestrator.ts";

function parseArgs(argv: string[]) {
  const out = {
    channel: "teeny-tiny-rabbit-holes",
    project: "",
    skipAssets: false,
    forceBlueprint: false,
    allowUnverified: false,
    useLlm: true,
    retryShots: [] as string[],
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--channel" && argv[i + 1]) out.channel = argv[++i];
    else if (arg === "--project" && argv[i + 1]) out.project = argv[++i];
    else if (arg === "--skip-assets") out.skipAssets = true;
    else if (arg === "--force-blueprint") out.forceBlueprint = true;
    else if (arg === "--allow-unverified") out.allowUnverified = true;
    else if (arg === "--no-llm") out.useLlm = false;
    else if (arg === "--retry-shot" && argv[i + 1])
      out.retryShots.push(argv[++i]);
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.project) {
    console.error("Error: --project <projectId> is required.");
    process.exit(1);
  }

  const result = await runVisualPipeline({
    channelId: args.channel,
    projectId: args.project,
    skipAssetNetwork: args.skipAssets,
    forceRegenerateBlueprint: args.forceBlueprint,
    retryShotIds: args.retryShots,
    config: {
      allowUnverifiedClaims: args.allowUnverified,
      useLlmPlanning: args.useLlm,
    },
    log: (line) => console.log(line),
  });

  if (result.blockedByFactGate) {
    console.error(`\n[BLOCKED] ${result.error}`);
    process.exit(2);
  }
  if (!result.ok) {
    console.error(`\n[FAILED] stage=${result.stageFailed}: ${result.error}`);
    process.exit(1);
  }

  console.log(`\n[SUCCESS] Final video: ${result.finalOutputPath}`);
  console.log(
    `Real media screen time: ${result.attribution?.realMediaScreenTimePct ?? 0}%`,
  );
  console.log(`A/V sync: ${result.audioVideoSync?.reason}`);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
