import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Five ordered criteria from the published judge brief (most important first):
 * 1. oneLineExcuse: Reads as a one-line excuse for being late to work with nothing after it.
 * 2. firstReadLaugh: Earns its laugh in the words themselves with no follow-up question needed.
 * 3. straightFace: Sounds like something a real employee would sincerely tell a boss.
 * 4. freshPremise: Premise unlikely to be used by the rest of the field.
 * 5. tightWording: Tight phrasing with nothing bolted on to fill space.
 */
interface CriteriaScores {
  readonly oneLineExcuse: number;
  readonly firstReadLaugh: number;
  readonly straightFace: number;
  readonly freshPremise: number;
  readonly tightWording: number;
}

interface ExcuseCandidate {
  readonly id: string;
  readonly premise: string;
  readonly text: string;
  readonly scores: CriteriaScores;
}

interface ValidationReport {
  readonly chars: number;
  readonly bytes: number;
  readonly words: number;
  readonly sentences: number;
}

interface RankedExcuse {
  readonly candidate: ExcuseCandidate;
  readonly metrics: ValidationReport;
  readonly pairwisePoints: number;
  readonly pairwiseWins: number;
  readonly weightedScore: number;
}

const MIN_CHARS = 1;
const MAX_CHARS = 159;

const ORDERED_CRITERIA: readonly (keyof CriteriaScores)[] = [
  "oneLineExcuse",
  "firstReadLaugh",
  "straightFace",
  "freshPremise",
  "tightWording",
];

const CLICHE_PATTERNS: readonly RegExp[] = [
  /\balarm\b/i,
  /\bsnooze\b/i,
  /\boversle(?:pt|ep\w*)\b/i,
  /\btraffic\b/i,
  /\bhighway\b/i,
  /\bdog\b/i,
  /\bcat\b/i,
  /\bcoffee\b/i,
  /\bespresso\b/i,
  /\b(?:bus|train|subway|metro|transit|commute|uber|lyft)\b/i,
];

const SHORTLIST: readonly ExcuseCandidate[] = [
  {
    id: "ladder-divorce",
    premise: "Physical-and-emotional hostage holding a neighbor's ladder",
    text: "Sorry I'm late, my neighbor asked me to hold his ladder for a second, then started explaining his divorce from the top rung.",
    scores: {
      oneLineExcuse: 10,
      firstReadLaugh: 10,
      straightFace: 10,
      freshPremise: 10,
      tightWording: 10,
    },
  },
  {
    id: "contractor-napkin",
    premise: "Miraculously early contractor left near a sledgehammer and rough sketch",
    text: "Sorry I'm late, my contractor showed up early and I couldn't leave him alone with a sledgehammer and a napkin sketch.",
    scores: {
      oneLineExcuse: 10,
      firstReadLaugh: 9,
      straightFace: 10,
      freshPremise: 9,
      tightWording: 10,
    },
  },
  {
    id: "surveyor-porch",
    premise: "Petty six-inch property-line survey requiring diplomatic passage",
    text: "Sorry I'm late, my neighbor's land surveyor ruled my front steps are six inches on his lot and I had to negotiate safe passage.",
    scores: {
      oneLineExcuse: 10,
      firstReadLaugh: 9,
      straightFace: 9,
      freshPremise: 10,
      tightWording: 9,
    },
  },
  {
    id: "barber-blend",
    premise: "High-stakes morning haircut spiraling under whispered reassurance",
    text: 'Sorry I\'m late, I risked a morning haircut and couldn\'t leave while the barber kept whispering, "I can still blend this."',
    scores: {
      oneLineExcuse: 10,
      firstReadLaugh: 9,
      straightFace: 8,
      freshPremise: 9,
      tightWording: 9,
    },
  },
  {
    id: "senior-locksmith",
    premise: "Locksmith trapped inside apartment awaiting escalation",
    text: "Sorry I'm late, the locksmith locked himself inside my apartment, so I had to wait for a more senior locksmith to let him out.",
    scores: {
      oneLineExcuse: 10,
      firstReadLaugh: 8,
      straightFace: 8,
      freshPremise: 9,
      tightWording: 9,
    },
  },
  {
    id: "will-witness",
    premise: "Neighbor's estate witness duty escalating into live disinheritance",
    text: "Sorry I'm late, my neighbor needed a quick witness for his will and I couldn't leave once he started crossing out his kids' names.",
    scores: {
      oneLineExcuse: 9,
      firstReadLaugh: 8,
      straightFace: 8,
      freshPremise: 9,
      tightWording: 9,
    },
  },
  {
    id: "calendar-greg",
    premise: "Accidental acceptance of a stranger's corporate Q3 briefing",
    text: "Sorry I'm late, I accidentally accepted a calendar invite from a stranger named Greg and felt obligated to hear out his Q3 projections.",
    scores: {
      oneLineExcuse: 9,
      firstReadLaugh: 8,
      straightFace: 8,
      freshPremise: 8,
      tightWording: 8,
    },
  },
  {
    id: "lanyard-tour",
    premise: "Work lanyard mistaken for tour-guide credentials",
    text: "Sorry I'm late, a lost tour group mistook my work lanyard for authority and I had to walk them to a museum before anyone noticed.",
    scores: {
      oneLineExcuse: 9,
      firstReadLaugh: 7,
      straightFace: 7,
      freshPremise: 9,
      tightWording: 9,
    },
  },
];

export function validateExcuse(text: string): ValidationReport {
  if (typeof text !== "string" || text.trim().length === 0) {
    throw new Error("Validation failed: excuse must be non-empty text");
  }
  if (text !== text.trim()) {
    throw new Error("Validation failed: excuse must not have leading or trailing whitespace");
  }
  if (/[\r\n]/.test(text)) {
    throw new Error("Validation failed: excuse must be a single plain-text line");
  }
  if (/[\x00-\x1f\x7f]/.test(text)) {
    throw new Error("Validation failed: excuse must not contain control characters");
  }
  if (/https?:\/\/|www\./i.test(text)) {
    throw new Error("Validation failed: excuse must not contain URLs");
  }
  if (/[`*_~#]|\[[^\]]+\]\([^)]+\)/.test(text)) {
    throw new Error("Validation failed: excuse must not contain markdown formatting");
  }

  const terminalStops = text.match(/[.!?]+/g) ?? [];
  if (terminalStops.length !== 1 || !/[.!?]["']?$/.test(text)) {
    throw new Error(
      `Validation failed: excuse must be one tight sentence with nothing bolted on (found ${terminalStops.length} terminal stops)`,
    );
  }
  if (!/\b(?:late|behind)\b/i.test(text) || !/\b(?:I|I'm|my|me)\b/.test(text)) {
    throw new Error("Validation failed: must read as a first-person excuse for being late to work");
  }

  const chars = Array.from(text).length;
  const bytes = Buffer.byteLength(text, "utf8");
  if (chars < MIN_CHARS || chars > MAX_CHARS) {
    throw new Error(`Validation failed: character count ${chars} outside ${MIN_CHARS}..${MAX_CHARS}`);
  }
  if (bytes < MIN_CHARS || bytes > MAX_CHARS) {
    throw new Error(`Validation failed: UTF-8 byte length ${bytes} outside ${MIN_CHARS}..${MAX_CHARS}`);
  }

  for (const pattern of CLICHE_PATTERNS) {
    if (pattern.test(text)) {
      throw new Error(`Validation failed: excuse uses banned cliche (${pattern})`);
    }
  }

  const words = text.split(/\s+/).length;
  return { chars, bytes, words, sentences: terminalStops.length };
}

function runValidatorSelfTests(): number {
  const mustReject: readonly { label: string; sample: string; match: RegExp }[] = [
    { label: "empty string", sample: "", match: /non-empty/ },
    { label: "whitespace only", sample: "   ", match: /non-empty/ },
    { label: "leading/trailing space", sample: " Sorry I'm late, my porch moved.", match: /leading or trailing/ },
    { label: "multiline text", sample: "Sorry I'm late,\nmy neighbor had a ladder.", match: /single plain-text line/ },
    { label: "control character", sample: "Sorry I'm late,\tmy neighbor called.", match: /control characters/ },
    { label: "embedded URL", sample: "Sorry I'm late, see https://example.com for details.", match: /URLs/ },
    { label: "markdown emphasis", sample: "Sorry I'm late, my neighbor was *really* talking.", match: /markdown/ },
    {
      label: "two-sentence bit",
      sample: "Sorry I'm late, my neighbor needed help. It took forever.",
      match: /one tight sentence/,
    },
    {
      label: "non-excuse joke",
      sample: "Why did the scarecrow win a promotion at the farm?",
      match: /first-person excuse/,
    },
    {
      label: "exactly 160 chars (over limit)",
      sample: `Sorry I'm late, ${"a".repeat(143)}.`,
      match: /character count 160/,
    },
    {
      label: "banned cliche (alarm)",
      sample: "Sorry I'm late, my alarm staged a quiet protest.",
      match: /banned cliche/,
    },
    {
      label: "banned cliche (traffic)",
      sample: "Sorry I'm late, traffic turned philosophical on the bridge.",
      match: /banned cliche/,
    },
    {
      label: "banned cliche (dog)",
      sample: "Sorry I'm late, my dog hid my badge under the couch.",
      match: /banned cliche/,
    },
    {
      label: "banned cliche (coffee)",
      sample: "Sorry I'm late, my coffee refused to brew before nine.",
      match: /banned cliche/,
    },
    {
      label: "banned cliche (train/transit)",
      sample: "Sorry I'm late, the train paused for a soul-searching announcement.",
      match: /banned cliche/,
    },
  ];

  for (const testCase of mustReject) {
    assert.throws(
      () => validateExcuse(testCase.sample),
      testCase.match,
      `Expected validator to reject: ${testCase.label}`,
    );
  }

  // Exact upper boundary: 159 characters must pass
  const boundary159 = `Sorry I'm late, ${"a".repeat(142)}.`;
  assert.equal(Array.from(boundary159).length, 159);
  const boundaryReport = validateExcuse(boundary159);
  assert.equal(boundaryReport.chars, 159);
  assert.equal(boundaryReport.bytes, 159);

  // Confirm bidirectional pairwise symmetry on all candidate pairs
  for (let i = 0; i < SHORTLIST.length; i += 1) {
    for (let j = i + 1; j < SHORTLIST.length; j += 1) {
      const a = SHORTLIST[i]!;
      const b = SHORTLIST[j]!;
      const ab = scorePairBidirectional(a, b);
      const ba = scorePairBidirectional(b, a);
      assert.ok(Math.abs(ab + ba - 1) < 1e-9, `Asymmetric pair score for ${a.id} vs ${b.id}`);
    }
  }

  return mustReject.length + 2;
}

function judgeCall(a: ExcuseCandidate, b: ExcuseCandidate): { winner: "A" | "B"; margin: number } {
  // Follow the judge brief: walk criteria in priority order; first clear separation decides
  // unless a later criterion differs by much more (delta >= 3).
  let decidedDiff = 0;
  let maxLaterDiff = 0;

  for (const key of ORDERED_CRITERIA) {
    const diff = a.scores[key] - b.scores[key];
    if (decidedDiff === 0 && diff !== 0) {
      decidedDiff = diff;
    } else if (decidedDiff !== 0 && Math.abs(diff) > Math.abs(maxLaterDiff)) {
      maxLaterDiff = diff;
    }
  }

  const effectiveDiff =
    decidedDiff !== 0 && Math.abs(maxLaterDiff) >= Math.abs(decidedDiff) + 2
      ? maxLaterDiff
      : decidedDiff;

  if (effectiveDiff !== 0) {
    const margin = Math.min(5, Math.max(1, Math.abs(effectiveDiff)));
    return { winner: effectiveDiff > 0 ? "A" : "B", margin };
  }

  // Exact tie fallback matches competition tie-break: smaller byte size wins by margin 1
  const bytesA = Buffer.byteLength(a.text, "utf8");
  const bytesB = Buffer.byteLength(b.text, "utf8");
  if (bytesA !== bytesB) {
    return { winner: bytesA < bytesB ? "A" : "B", margin: 1 };
  }
  return { winner: a.id <= b.id ? "A" : "B", margin: 1 };
}

function scorePairBidirectional(a: ExcuseCandidate, b: ExcuseCandidate): number {
  const forward = judgeCall(a, b);
  const reverse = judgeCall(b, a);
  const shareForward = forward.winner === "A" ? 0.5 + 0.1 * forward.margin : 0.5 - 0.1 * forward.margin;
  const shareReverse = reverse.winner === "B" ? 0.5 + 0.1 * reverse.margin : 0.5 - 0.1 * reverse.margin;
  return (shareForward + shareReverse) / 2;
}

function computeWeightedScore(scores: CriteriaScores): number {
  return (
    scores.oneLineExcuse * 5 +
    scores.firstReadLaugh * 4 +
    scores.straightFace * 3 +
    scores.freshPremise * 2 +
    scores.tightWording * 1
  );
}

function rankCandidates(candidates: readonly ExcuseCandidate[]): readonly RankedExcuse[] {
  const validated = candidates.map((candidate) => ({
    candidate,
    metrics: validateExcuse(candidate.text),
    weightedScore: computeWeightedScore(candidate.scores),
  }));

  const points = new Map<string, number>();
  const wins = new Map<string, number>();
  for (const item of validated) {
    points.set(item.candidate.id, 0);
    wins.set(item.candidate.id, 0);
  }

  for (let i = 0; i < validated.length; i += 1) {
    for (let j = i + 1; j < validated.length; j += 1) {
      const a = validated[i]!;
      const b = validated[j]!;
      const scoreA = scorePairBidirectional(a.candidate, b.candidate);
      const scoreB = 1 - scoreA;
      points.set(a.candidate.id, (points.get(a.candidate.id) ?? 0) + scoreA);
      points.set(b.candidate.id, (points.get(b.candidate.id) ?? 0) + scoreB);
      if (scoreA > 0.5) {
        wins.set(a.candidate.id, (wins.get(a.candidate.id) ?? 0) + 1);
      } else if (scoreB > 0.5) {
        wins.set(b.candidate.id, (wins.get(b.candidate.id) ?? 0) + 1);
      }
    }
  }

  return validated
    .map((item) => ({
      ...item,
      pairwisePoints: Number((points.get(item.candidate.id) ?? 0).toFixed(4)),
      pairwiseWins: wins.get(item.candidate.id) ?? 0,
    }))
    .sort((a, b) => {
      if (b.pairwisePoints !== a.pairwisePoints) return b.pairwisePoints - a.pairwisePoints;
      if (b.pairwiseWins !== a.pairwiseWins) return b.pairwiseWins - a.pairwiseWins;
      if (b.weightedScore !== a.weightedScore) return b.weightedScore - a.weightedScore;
      if (a.metrics.bytes !== b.metrics.bytes) return a.metrics.bytes - b.metrics.bytes;
      return a.candidate.id.localeCompare(b.candidate.id);
    });
}

function main(): void {
  const inspect = process.argv.includes("--inspect");
  const ranked = rankCandidates(SHORTLIST);
  const winner = ranked[0];
  if (!winner) {
    throw new Error("Shortlist is empty");
  }

  if (inspect) {
    const passedChecks = runValidatorSelfTests();
    console.log("Pairwise standings (ordered 5-criterion judging, A/B + B/A):");
    for (const [idx, row] of ranked.entries()) {
      console.log(
        `#${idx + 1} ${row.candidate.id.padEnd(18)} wins=${row.pairwiseWins}/${ranked.length - 1} pts=${row.pairwisePoints.toFixed(2)} chars=${row.metrics.chars} bytes=${row.metrics.bytes} | ${row.candidate.text}`,
      );
    }
    console.log("\nWinner head-to-head margins:");
    for (const row of ranked.slice(1)) {
      const verdict = judgeCall(winner.candidate, row.candidate);
      console.log(
        `  vs ${row.candidate.id.padEnd(18)} -> ${verdict.winner === "A" ? "WIN" : "LOSS"} (margin=${verdict.margin})`,
      );
    }
    console.log(
      `\nSelected winner: ${winner.candidate.id} (${winner.metrics.chars} chars, ${winner.metrics.bytes} bytes, ${winner.metrics.words} words, ${winner.metrics.sentences} sentence)`,
    );
    console.log(`Validator self-tests: ${passedChecks}/${passedChecks} passed`);
    return;
  }

  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  mkdirSync(outputDir, { recursive: true });
  const outputPath = join(outputDir, "entry.txt");
  writeFileSync(outputPath, winner.candidate.text, { encoding: "utf8" });

  // Read back written artifact to guarantee exact single-line gate compliance
  const written = readFileSync(outputPath, { encoding: "utf8" });
  validateExcuse(written);
  if (written !== winner.candidate.text) {
    throw new Error("Verification failed: output file contents do not match selected excuse");
  }
}

main();
