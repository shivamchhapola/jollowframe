import type {
  FactCheckNote,
  NarrationLine,
  ProductionDocument,
} from "../../types/production";
import type { FactualGateReport, FlaggedClaim } from "./types";

const BLOCKING_STATUSES = new Set([
  "caution",
  "needs_check",
  "unsupported",
  "unverified",
]);

function normalizeWords(text: string): string[] {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4);
}

/**
 * Find narration lines whose text strongly overlaps with a flagged claim.
 * Purely deterministic so no LLM tokens are spent linking claims to lines.
 */
export function findRelatedLineIds(
  claim: string,
  lines: NarrationLine[],
): string[] {
  const claimWords = new Set(normalizeWords(claim));
  if (claimWords.size === 0) return [];
  const matches: string[] = [];
  for (const line of lines) {
    const lineWords = normalizeWords(line.text);
    if (lineWords.length === 0) continue;
    let overlap = 0;
    for (const w of lineWords) {
      if (claimWords.has(w)) overlap++;
    }
    const ratio =
      overlap / Math.min(claimWords.size, Math.max(1, lineWords.length));
    if (overlap >= 2 || ratio >= 0.45) {
      matches.push(line.id);
    }
  }
  return matches;
}

function classifyMissingEvidence(fc: FactCheckNote): string {
  const note = (fc.note || "").trim();
  if (note) return note;
  if (!fc.sourceUrl) {
    return "No verified source URL is attached to this claim.";
  }
  return `Claim status is "${fc.status}" and requires editorial verification before rendering documentary visuals.`;
}

/**
 * Deterministic factual integrity gate.
 *
 * Refuses to proceed to documentary visual rendering when any fact-check entry
 * is marked caution, needs_check, unsupported, or unverified — or when a locked
 * script has zero verified fact-checks at all.
 *
 * Never mutates locked narration, research, or audio.
 */
export function evaluateFactualGate(
  doc: ProductionDocument,
): FactualGateReport {
  const factChecks = Array.isArray(doc.narration?.factChecks)
    ? doc.narration.factChecks
    : [];
  const lines = Array.isArray(doc.narration?.lines) ? doc.narration.lines : [];
  const flaggedClaims: FlaggedClaim[] = [];
  let verifiedCount = 0;

  // Hard safety rules for known unsupported premise markers. These are independent
  // of source snippets and prevent stale or partial scripts from being rendered.
  const narrationText = lines
    .map((line) => line.text || "")
    .join(" ")
    .toLowerCase();
  const unsupportedMarkers: Array<{ pattern: RegExp; claim: string }> = [
    {
      pattern: /zeleny|zelyony|siberia/i,
      claim: "Zeleny/Siberia meteor-impact premise",
    },
    {
      pattern: /1907.*(?:impact|crater|meteor)|(?:impact|crater|meteor).*1907/i,
      claim: "1907 impact/crater premise",
    },
  ];
  for (const marker of unsupportedMarkers) {
    if (marker.pattern.test(narrationText)) {
      flaggedClaims.push({
        claim: marker.claim,
        status: "unsupported",
        note: "The supplied script contains a known unsupported premise.",
        missingEvidence:
          "Remove or separately verify this claim before documentary visual rendering.",
        relatedLineIds: findRelatedLineIds(marker.claim, lines),
      });
    }
  }

  for (const fc of factChecks) {
    const status = String(fc.status || "unverified")
      .toLowerCase()
      .trim();
    if (status === "verified") {
      verifiedCount++;
      continue;
    }
    if (BLOCKING_STATUSES.has(status) || status !== "verified") {
      flaggedClaims.push({
        claim: fc.claim,
        status: (status as FlaggedClaim["status"]) || "unverified",
        note: fc.note || "",
        missingEvidence: classifyMissingEvidence(fc),
        relatedLineIds: findRelatedLineIds(fc.claim, lines),
        sourceUrl: fc.sourceUrl,
      });
    }
  }

  // If no fact-checks exist at all on a project, block by default so unverified
  // scripts can never slip silently into documentary visuals.
  if (factChecks.length === 0) {
    flaggedClaims.push({
      claim: doc.brief?.subject || doc.brief?.title || "Project script",
      status: "unverified",
      note: "No fact-check records were found in production.json.",
      missingEvidence:
        "Complete fact-checking and mark claims as verified before rendering.",
      relatedLineIds: lines.map((l) => l.id),
    });
  }

  const passed = flaggedClaims.length === 0 && verifiedCount > 0;
  const summary = passed
    ? `Factual gate PASSED: ${verifiedCount}/${factChecks.length} claims verified.`
    : `Factual gate BLOCKED: ${flaggedClaims.length} claim(s) flagged (${verifiedCount} verified). Resolve or approve via editorial workflow before rendering documentary visuals.`;

  return {
    passed,
    projectId: doc.projectId,
    channelId: doc.channelId,
    checkedAt: new Date().toISOString(),
    totalClaims: factChecks.length,
    verifiedCount,
    flaggedCount: flaggedClaims.length,
    flaggedClaims,
    summary,
  };
}
