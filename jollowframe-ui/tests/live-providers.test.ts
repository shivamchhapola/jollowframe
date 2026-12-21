import test from "node:test";
import assert from "node:assert/strict";
import { WikimediaCommonsProvider } from "../src/lib/server/visual/assets/providers/wikimedia";
import { NasaLibraryProvider } from "../src/lib/server/visual/assets/providers/nasa";
import { InternetArchiveProvider } from "../src/lib/server/visual/assets/providers/internet-archive";
import { OpenverseProvider } from "../src/lib/server/visual/assets/providers/openverse";
import { PexelsProvider } from "../src/lib/server/visual/assets/providers/pexels";
import { DEFAULT_LICENSE_POLICY } from "../src/lib/server/visual/assets/licensing";

const LIVE = process.env.RUN_LIVE_PROVIDER_TESTS === "1";

for (const [name, provider, query] of [
  [
    "Wikimedia Commons",
    new WikimediaCommonsProvider(),
    "Nördlingen aerial view",
  ],
  ["NASA", new NasaLibraryProvider(), "meteor crater"],
  ["Internet Archive", new InternetArchiveProvider(), "meteor crater"],
  ["Openverse", new OpenverseProvider(), "meteor crater"],
  ["Pexels", new PexelsProvider(), "meteor crater"],
] as const) {
  test(
    `${name} live provider degrades gracefully`,
    { skip: !LIVE },
    async () => {
      const candidates = await provider.search(query, {
        mediaTypes: ["image"],
        limit: 5,
        policy: DEFAULT_LICENSE_POLICY,
      });
      assert.ok(Array.isArray(candidates));
    },
  );
}
