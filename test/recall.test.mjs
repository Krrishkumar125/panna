import test from "node:test";
import assert from "node:assert/strict";
import {
  extractKeyterms,
  chunkTextForTranslation,
  matchSentencesToKeyPoints,
  normalizePrismAnswer,
  summarizeRecall,
  verdictToQuality,
  scheduleNextReview,
  cohensKappa,
  confusionMatrix
} from "../src/recall.mjs";

test("extractKeyterms covers Latin and all 9 Indic script Unicode blocks", () => {
  const cases = [
    ["Latin", "Tagore wrote Gitanjali.", /[A-Za-z]{4,}/],
    ["Devanagari", "हामिद चिमटा अमीना।", /[\u0900-\u097F]{4,}/],
    ["Bengali", "রবীন্দ্রনাথ ঠাকুর গীতাঞ্জলি।", /[\u0980-\u09FF]{4,}/],
    ["Tamil", "பகவான் திருவள்ளுவர் திருக்குறள்.", /[\u0B80-\u0BFF]{4,}/],
    ["Telugu", "తెలుగు పుస్తకం చదవడం.", /[\u0C00-\u0C7F]{4,}/],
    ["Kannada", "ಕನ್ನಡ ಪುಸ್ತಕ ಓದುವುದು.", /[\u0C80-\u0CFF]{4,}/],
    ["Malayalam", "മലയാളം പുസ്തകം വായിച്ചു.", /[\u0D00-\u0D7F]{4,}/],
    ["Gujarati", "ગુજરાતી પુસ્તક વાંચવું.", /[\u0A80-\u0AFF]{4,}/],
    ["Gurmukhi", "ਪੰਜਾਬੀ ਕਿਤਾਬ ਪੜ੍ਹਨਾ.", /[\u0A00-\u0A7F]{4,}/],
    ["Odia", "ଓଡ଼ିଆ ପୁସ୍ତକ ପଢ଼ିବା।", /[\u0B00-\u0B7F]{4,}/]
  ];
  for (const [name, sample, re] of cases) {
    const terms = extractKeyterms(sample, ["Premchand"]);
    assert.ok(terms.includes("Premchand"), name + " extra");
    assert.ok(terms.some((t) => re.test(t)), name + " extracted");
    assert.ok(terms.length <= 24, name + " limit");
  }
});

test("chunkTextForTranslation respects Mayura v1 <= 950 char chunks", () => {
  const longText = Array.from({ length: 40 }, (_, i) => `Sentence number ${i + 1} explains an important reading idea clearly.`).join(" ");
  assert.ok(longText.length > 2000);
  const chunks = chunkTextForTranslation(longText, 950);
  assert.ok(chunks.length >= 3);
  for (const c of chunks) {
    assert.ok(c.length <= 950, `chunk exceeded 950 chars: ${c.length}`);
  }
  assert.equal(chunkTextForTranslation("Short text.", 950).length, 1);
  assert.equal(chunkTextForTranslation("", 950).length, 0);
});

test("matchSentencesToKeyPoints maps verdicts onto passage sentences", () => {
  const text = "Hamid had three paisa at the fair. He bought an iron chimta for Amina. The toys were made of clay.";
  const items = [
    { id: "kp_1", point: "Iron chimta for grandmother", evidence: "bought an iron chimta for Amina", evaluation: { verdict: "missed" } },
    { id: "kp_2", point: "Toys made of clay", evidence: "toys were made of clay", evaluation: { verdict: "recalled" } }
  ];
  const map = matchSentencesToKeyPoints(text, items);
  assert.equal(map.length, 3);
  assert.equal(map[1].verdict, "missed");
  assert.deepEqual(map[1].keyPointIds, ["kp_1"]);
  assert.equal(map[2].verdict, "recalled");
});

test("normalizePrismAnswer exposes raw topProb and uncertainty flag", () => {
  const partial = normalizePrismAnswer({
    score: 1.01,
    confidence: 0.99, // intentionally skewed API confidence
    probabilities: { "0": 0.02, "1": 0.95, "2": 0.03 }
  });
  assert.equal(partial.verdict, "partial");
  assert.equal(partial.percent, 51);
  assert.equal(partial.topProb, 0.95);
  assert.equal(partial.confidence, 0.95);
  assert.equal(partial.uncertain, false);
  assert.equal(partial.apiConfidence, 0.99);

  const uncertain = normalizePrismAnswer({
    score: 1.05,
    probabilities: { "0": 0.25, "1": 0.45, "2": 0.30 }
  });
  assert.equal(uncertain.verdict, "partial");
  assert.equal(uncertain.topProb, 0.45);
  assert.equal(uncertain.uncertain, true);
});

test("summarizeRecall computes grades and uncertain counts", () => {
  const strong = summarizeRecall([
    { evaluation: { verdict: "recalled", score: 2, uncertain: false } },
    { evaluation: { verdict: "recalled", score: 1.8, uncertain: true } }
  ]);
  assert.equal(strong.grade, "strong");
  assert.equal(strong.recalledCount, 2);
  assert.equal(strong.uncertainCount, 1);
  assert.equal(strong.overallPercent, 95);
  assert.equal(summarizeRecall([]).total, 0);
});

test("scheduleNextReview follows 1d -> 3d -> 7d+ progression and resets on missed", () => {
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

test("cohensKappa and confusionMatrix compute expected metrics", () => {
  const gold = ["recalled", "recalled", "partial", "missed", "missed", "partial"];
  const pred = ["recalled", "partial", "partial", "missed", "missed", "partial"];
  const metrics = cohensKappa(gold, pred);
  assert.equal(metrics.n, 6);
  assert.ok(metrics.accuracy > 0.8);
  assert.ok(metrics.kappa > 0.7);

  const cm = confusionMatrix(gold, pred);
  assert.equal(cm.recalled.recalled, 1);
  assert.equal(cm.recalled.partial, 1);
  assert.equal(cm.missed.missed, 2);
});
