import test from "node:test";
import assert from "node:assert/strict";
import {
  extractKeyterms,
  normalizePrismAnswer,
  summarizeRecall,
  verdictToQuality,
  scheduleNextReview,
  cohensKappa
} from "../src/recall.mjs";

test("extractKeyterms pulls English proper nouns and Hindi tokens within limits", () => {
  const text = "Hamid went to Idgah with Amina. हामिद ने मेले में चिमटा खरीदा।";
  const terms = extractKeyterms(text, ["Premchand", "Hamid"]);
  assert.ok(terms.includes("Premchand"));
  assert.ok(terms.includes("Hamid"));
  assert.ok(terms.includes("Idgah"));
  assert.ok(terms.some((t) => t === "हामिद" || t === "चिमटा"));
  assert.ok(terms.length <= 24);
  const lowerSet = new Set(terms.map((t) => t.toLowerCase()));
  assert.equal(lowerSet.size, terms.length);
});

test("normalizePrismAnswer maps calibrated probabilities accurately", () => {
  const partial = normalizePrismAnswer({
    score: 1.01,
    confidence: 0.94,
    probabilities: { "0": 0.02, "1": 0.95, "2": 0.03 }
  });
  assert.equal(partial.verdict, "partial");
  assert.equal(partial.percent, 51);
  assert.equal(partial.confidence, 0.94);

  const recalled = normalizePrismAnswer({
    score: 1.92,
    confidence: 0.96,
    probabilities: { "0": 0.01, "1": 0.04, "2": 0.95 }
  });
  assert.equal(recalled.verdict, "recalled");
  assert.equal(recalled.percent, 96);

  const missed = normalizePrismAnswer({
    score: 0.1,
    confidence: 0.9,
    probabilities: { "0": 0.92, "1": 0.06, "2": 0.02 }
  });
  assert.equal(missed.verdict, "missed");
  assert.equal(missed.percent, 5);
});

test("summarizeRecall computes grades and counts", () => {
  const strong = summarizeRecall([
    { evaluation: { verdict: "recalled", score: 2 } },
    { evaluation: { verdict: "recalled", score: 1.8 } }
  ]);
  assert.equal(strong.grade, "strong");
  assert.equal(strong.recalledCount, 2);
  assert.equal(strong.overallPercent, 95);

  const solid = summarizeRecall([
    { evaluation: { verdict: "recalled", score: 2 } },
    { evaluation: { verdict: "missed", score: 0 } }
  ]);
  assert.equal(solid.grade, "solid");
  assert.equal(solid.overallPercent, 50);

  const reread = summarizeRecall([{ evaluation: { verdict: "missed", score: 0.2 } }]);
  assert.equal(reread.grade, "needs-reread");
  assert.equal(reread.missedCount, 1);

  assert.equal(summarizeRecall([]).total, 0);
});

test("scheduleNextReview resets on missed and grows on recalled", () => {
  const now = Date.UTC(2026, 11, 25, 10, 0, 0);
  const missed = scheduleNextReview({ reps: 2, intervalDays: 5, ease: 2.5 }, verdictToQuality("missed"), now);
  assert.equal(missed.reps, 0);
  assert.equal(missed.intervalDays, 0.25);

  const first = scheduleNextReview({}, verdictToQuality("recalled"), now);
  assert.equal(first.reps, 1);
  assert.equal(first.intervalDays, 1);

  const second = scheduleNextReview(first, verdictToQuality("recalled"), now);
  assert.equal(second.reps, 2);
  assert.equal(second.intervalDays, 3);

  const third = scheduleNextReview(second, verdictToQuality("recalled"), now);
  assert.equal(third.reps, 3);
  assert.ok(third.intervalDays >= 7);
});

test("cohensKappa computes perfect and partial agreement", () => {
  const perfect = cohensKappa(["recalled", "partial", "missed"], ["recalled", "partial", "missed"]);
  assert.equal(perfect.accuracy, 1);
  assert.equal(perfect.kappa, 1);

  const mixed = cohensKappa(
    ["recalled", "recalled", "partial", "missed", "missed", "partial"],
    ["recalled", "partial", "partial", "missed", "missed", "partial"]
  );
  assert.equal(mixed.n, 6);
  assert.ok(mixed.accuracy > 0.8);
  assert.ok(mixed.kappa > 0.7);
});
