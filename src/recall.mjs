/**
 * Pure domain helpers for Yaad recall scoring, keyterms, spaced repetition, and evaluation metrics.
 */

const STOP_WORDS = new Set([
  "the", "and", "for", "that", "this", "with", "from", "have", "has", "was", "were",
  "are", "but", "not", "you", "your", "their", "they", "them", "when", "where", "what",
  "which", "into", "unto", "also", "then", "than", "more", "most", "some", "such", "only",
  "over", "such", "there", "here", "does", "will", "shall", "must", "many", "much", "very",
  "itself", "himself", "herself", "though", "being", "about", "every", "each", "own"
]);

/**
 * Extract up to 24 clean keyterms for Saaras v4 keyterm prompting.
 * Respects Sarvam limits: <= 50 terms, <= 64 chars each.
 */
export function extractKeyterms(text, extraTerms = []) {
  const seen = new Set();
  const terms = [];

  const pushTerm = (raw) => {
    const clean = String(raw || "").trim().replace(/[.,;:!?()"'“”‘’]/g, "");
    if (!clean || clean.length < 3 || clean.length > 64) return;
    const key = clean.toLowerCase();
    if (seen.has(key) || STOP_WORDS.has(key)) return;
    seen.add(key);
    terms.push(clean);
  };

  for (const t of extraTerms) pushTerm(t);

  // Pull capitalized Latin words/phrases and significant Devanagari tokens
  const matches = String(text || "").match(/[A-Z][a-zA-Z-]{2,}(?:\s+[A-Z][a-zA-Z-]{2,})?|[\u0900-\u097F]{4,}/g) || [];
  for (const m of matches) {
    pushTerm(m);
    if (terms.length >= 24) break;
  }

  return terms.slice(0, 24);
}

/**
 * Map a Sarvam Prism score answer (levels 0=missed, 1=partial, 2=recalled) to a verdict object.
 */
export function normalizePrismAnswer(answer) {
  const probs = answer?.probabilities || {};
  const pMissed = Number(probs["0"] ?? 0);
  const pPartial = Number(probs["1"] ?? 0);
  const pRecalled = Number(probs["2"] ?? 0);
  const rawScore = Number.isFinite(Number(answer?.score))
    ? Number(answer.score)
    : pPartial * 1 + pRecalled * 2;
  const confidence = Number.isFinite(Number(answer?.confidence))
    ? Number(answer.confidence)
    : Math.max(pMissed, pPartial, pRecalled);

  // Choose highest-probability bucket deterministically
  let verdict = "missed";
  let topProb = pMissed;
  if (pPartial > topProb) {
    verdict = "partial";
    topProb = pPartial;
  }
  if (pRecalled >= topProb && pRecalled > pPartial) {
    verdict = "recalled";
  }

  // Normalize score to 0..100 for UI display
  const pct = Math.max(0, Math.min(100, Math.round((rawScore / 2) * 100)));

  return {
    verdict,
    score: Number(rawScore.toFixed(4)),
    percent: pct,
    confidence: Number(confidence.toFixed(4)),
    probabilities: {
      missed: Number(pMissed.toFixed(4)),
      partial: Number(pPartial.toFixed(4)),
      recalled: Number(pRecalled.toFixed(4))
    }
  };
}

/**
 * Aggregate per-keypoint evaluations into an overall recall summary.
 */
export function summarizeRecall(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return {
      overallPercent: 0,
      recalledCount: 0,
      partialCount: 0,
      missedCount: 0,
      total: 0,
      grade: "needs-reread"
    };
  }
  let sumScore = 0;
  let recalledCount = 0;
  let partialCount = 0;
  let missedCount = 0;

  for (const item of items) {
    const v = item.evaluation?.verdict || "missed";
    if (v === "recalled") recalledCount++;
    else if (v === "partial") partialCount++;
    else missedCount++;
    sumScore += Number(item.evaluation?.score ?? 0);
  }

  const overallPercent = Math.round((sumScore / (items.length * 2)) * 100);
  let grade = "needs-reread";
  if (overallPercent >= 80) grade = "strong";
  else if (overallPercent >= 50) grade = "solid";

  return {
    overallPercent,
    recalledCount,
    partialCount,
    missedCount,
    total: items.length,
    grade
  };
}

/**
 * SM-2-inspired spaced repetition scheduler for a recall card.
 * quality: 0..5 (mapped from verdict: missed=1, partial=3, recalled=5).
 */
export function verdictToQuality(verdict) {
  if (verdict === "recalled") return 5;
  if (verdict === "partial") return 3;
  return 1;
}

export function scheduleNextReview(prevCard = {}, qualityInput, nowMs = Date.now()) {
  const quality = Math.max(0, Math.min(5, Number(qualityInput)));
  let reps = Number.isInteger(prevCard.reps) ? prevCard.reps : 0;
  let intervalDays = Number.isFinite(prevCard.intervalDays) ? prevCard.intervalDays : 0;
  let ease = Number.isFinite(prevCard.ease) ? prevCard.ease : 2.5;

  if (quality < 3) {
    reps = 0;
    intervalDays = 0.25; // Review again in 6 hours when missed
  } else {
    if (reps === 0) intervalDays = 1;
    else if (reps === 1) intervalDays = 3;
    else intervalDays = Math.max(1, Math.round(intervalDays * ease));
    reps += 1;
  }

  ease = ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
  ease = Math.max(1.3, Number(ease.toFixed(2)));

  const dueAt = new Date(nowMs + intervalDays * 24 * 60 * 60 * 1000).toISOString();
  return { reps, intervalDays, ease, dueAt, lastQuality: quality };
}

/**
 * Compute raw agreement accuracy and Cohen's kappa for multi-class labels.
 */
export function cohensKappa(goldLabels, predLabels) {
  if (!Array.isArray(goldLabels) || !Array.isArray(predLabels) || goldLabels.length !== predLabels.length || goldLabels.length === 0) {
    return { n: 0, accuracy: 0, kappa: 0 };
  }
  const n = goldLabels.length;
  const classes = Array.from(new Set([...goldLabels, ...predLabels]));
  const goldCounts = Object.create(null);
  const predCounts = Object.create(null);
  let agree = 0;

  for (let i = 0; i < n; i++) {
    const g = goldLabels[i];
    const p = predLabels[i];
    if (g === p) agree++;
    goldCounts[g] = (goldCounts[g] || 0) + 1;
    predCounts[p] = (predCounts[p] || 0) + 1;
  }

  const po = agree / n;
  let pe = 0;
  for (const c of classes) {
    pe += ((goldCounts[c] || 0) / n) * ((predCounts[c] || 0) / n);
  }
  const kappa = pe >= 1 ? 1 : (po - pe) / (1 - pe);

  return {
    n,
    accuracy: Number(po.toFixed(4)),
    kappa: Number(kappa.toFixed(4))
  };
}
