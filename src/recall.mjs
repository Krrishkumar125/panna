/**
 * Pure domain helpers for Panna recall scoring, keyterms, sentence highlighting,
 * translation chunking, spaced repetition, and evaluation metrics.
 */

export const UNCERTAINTY_THRESHOLD = 0.65;

const STOP_WORDS = new Set([
  "the", "and", "for", "that", "this", "with", "from", "have", "has", "was", "were",
  "are", "but", "not", "you", "your", "their", "they", "them", "when", "where", "what",
  "which", "into", "unto", "also", "then", "than", "more", "most", "some", "such", "only",
  "over", "there", "here", "does", "will", "shall", "must", "many", "much", "very",
  "itself", "himself", "herself", "though", "being", "about", "every", "each", "own"
]);

// Latin capitalized words/phrases plus Indic Unicode blocks:
// Devanagari (hi/mr), Bengali (bn), Gurmukhi (pa), Gujarati (gu),
// Odia (od), Tamil (ta), Telugu (te), Kannada (kn), Malayalam (ml).
const KEYTERM_REGEX = new RegExp(
  [
    "[A-Z][a-zA-Z-]{2,}(?:\\s+[A-Z][a-zA-Z-]{2,})?",
    "[\\u0900-\\u0963\\u0966-\\u097F]{4,}",
    "[\\u0980-\\u09FF]{4,}",
    "[\\u0A00-\\u0A7F]{4,}",
    "[\\u0A80-\\u0AFF]{4,}",
    "[\\u0B00-\\u0B7F]{4,}",
    "[\\u0B80-\\u0BFF]{4,}",
    "[\\u0C00-\\u0C7F]{4,}",
    "[\\u0C80-\\u0CFF]{4,}",
    "[\\u0D00-\\u0D7F]{4,}"
  ].join("|"),
  "g"
);

/**
 * Extract up to 24 clean keyterms for Saaras v4 keyterm prompting.
 * Respects Sarvam limits: <= 50 terms, <= 64 chars each.
 */
export function extractKeyterms(text, extraTerms = []) {
  const seen = new Set();
  const terms = [];

  const pushTerm = (raw) => {
    const clean = String(raw || "")
      .trim()
      .replace(/[.,;:!?()"'\u201C\u201D\u2018\u2019\u0964\u0965]/g, "");
    if (!clean || clean.length < 3 || clean.length > 64) return;
    const key = clean.toLowerCase();
    if (seen.has(key) || STOP_WORDS.has(key)) return;
    seen.add(key);
    terms.push(clean);
  };

  for (const t of extraTerms) pushTerm(t);

  const matches = String(text || "").match(KEYTERM_REGEX) || [];
  for (const m of matches) {
    pushTerm(m);
    if (terms.length >= 24) break;
  }

  return terms.slice(0, 24);
}

/**
 * Split text into chunks strictly <= maxChars (default 950) for Mayura v1 (1,000-char hard limit).
 * Prefers sentence boundaries, then whitespace, then hard splits only if a single word exceeds maxChars.
 */
export function chunkTextForTranslation(text, maxChars = 950) {
  const clean = String(text || "").trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const sentences = splitIntoSentences(clean);
  const chunks = [];
  let buf = "";

  const pushWordSplit = (longStr) => {
    const words = longStr.split(/\s+/).filter(Boolean);
    for (const w of words) {
      if (w.length > maxChars) {
        if (buf) {
          chunks.push(buf.trim());
          buf = "";
        }
        for (let i = 0; i < w.length; i += maxChars) {
          chunks.push(w.slice(i, i + maxChars));
        }
      } else if (!buf) {
        buf = w;
      } else if (buf.length + 1 + w.length <= maxChars) {
        buf += " " + w;
      } else {
        chunks.push(buf.trim());
        buf = w;
      }
    }
  };

  for (const sentence of sentences) {
    const s = sentence.trim();
    if (!s) continue;
    if (s.length > maxChars) {
      if (buf) {
        chunks.push(buf.trim());
        buf = "";
      }
      pushWordSplit(s);
      continue;
    }
    if (!buf) {
      buf = s;
    } else if (buf.length + 1 + s.length <= maxChars) {
      buf += " " + s;
    } else {
      chunks.push(buf.trim());
      buf = s;
    }
  }
  if (buf.trim()) chunks.push(buf.trim());
  return chunks;
}

/**
 * Split a passage into display sentences while keeping punctuation intact.
 * Supports Latin (. ! ? ;) and Indic danda (। ॥) boundaries.
 */
export function splitIntoSentences(text) {
  const clean = String(text || "").replace(/\r\n/g, "\n").trim();
  if (!clean) return [];
  const rawParts = clean.split(/(?<=[.!?।॥;])\s+|\n+/);
  const out = rawParts.map((s) => s.trim()).filter(Boolean);
  return out.length > 0 ? out : [clean];
}

// Highlight only spans supported by an exact source quotation. The same
// sentence can back several points, so link its most actionable point first.
export function evidenceRuns(passageText, items = []) {
  const severity = { missed: 3, partial: 2, recalled: 1 };
  const spans = items.flatMap(item => {
    const start = item.evidence ? passageText.indexOf(item.evidence) : -1;
    if (start < 0) return [];
    return [{ start, end: start + item.evidence.length, item }];
  });
  const edges = [...new Set([0, passageText.length, ...spans.flatMap(s => [s.start, s.end])])].sort((a,b) => a-b);
  const runs = [];
  for (let i = 1; i < edges.length; i++) {
    const start = edges[i - 1];
    const end = edges[i];
    const matches = spans.filter(s => s.start <= start && s.end >= end)
      .map(s => s.item).sort((a,b) => severity[b.evaluation.verdict] - severity[a.evaluation.verdict]);
    runs.push({ index: i-1, text: passageText.slice(start, end),
      verdict: matches[0]?.evaluation.verdict || "neutral", keyPointIds: matches.map(m => m.id) });
  }
  return runs;
}

function tokenizeForMatch(text) {
  return new Set(
    String(text || "")
      .toLowerCase()
      .replace(/[.,;:!?()"'\u201C\u201D\u2018\u2019\u0964\u0965]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !STOP_WORDS.has(t))
  );
}

/**
 * Map passage sentences to key point verdicts for the Recall Mirror highlighter.
 * Uses verbatim evidence substring matches first, falling back to token overlap.
 */
export function matchSentencesToKeyPoints(passageText, items = []) {
  const sentences = splitIntoSentences(passageText);
  const severity = { missed: 3, partial: 2, recalled: 1, neutral: 0 };

  return sentences.map((sentence, idx) => {
    const sLower = sentence.toLowerCase();
    const sTokens = tokenizeForMatch(sentence);
    let matched = [];

    for (const item of items) {
      const ev = String(item?.evidence || "").trim().toLowerCase();
      if (ev && ev.length >= 6) {
        if (sLower.includes(ev) || (sentence.length >= 10 && ev.includes(sLower))) {
          matched.push(item);
          continue;
        }
        // Overlap against evidence phrase if split across sentence punctuation
        const evTokens = tokenizeForMatch(ev);
        if (evTokens.size > 0) {
          let hits = 0;
          for (const t of evTokens) if (sTokens.has(t)) hits++;
          if (hits / evTokens.size >= 0.45) {
            matched.push(item);
            continue;
          }
        }
      }
      // Fallback: overlap against key point wording
      const kpTokens = tokenizeForMatch(item?.point || "");
      if (kpTokens.size > 0) {
        let hits = 0;
        for (const t of kpTokens) if (sTokens.has(t)) hits++;
        if (hits >= 2 && hits / kpTokens.size >= 0.35) {
          matched.push(item);
        }
      }
    }

    if (matched.length === 0) {
      return { index: idx, text: sentence, verdict: "neutral", keyPointIds: [] };
    }

    // Highlight with the most actionable verdict when a sentence backs multiple key points
    let bestVerdict = "neutral";
    for (const m of matched) {
      const v = m?.evaluation?.verdict || "missed";
      if ((severity[v] || 0) > (severity[bestVerdict] || 0)) {
        bestVerdict = v;
      }
    }

    return {
      index: idx,
      text: sentence,
      verdict: bestVerdict,
      keyPointIds: matched.map((m) => m.id)
    };
  });
}

/**
 * Map a Sarvam Prism score answer (levels 0=missed, 1=partial, 2=recalled) to a verdict object.
 * Exposes raw topProb (never rescaled API confidence) per Sarvam Prism calibration docs.
 */
export function normalizePrismAnswer(answer) {
  const probs = answer?.probabilities || {};
  const pMissed = Number(probs["0"] ?? 0);
  const pPartial = Number(probs["1"] ?? 0);
  const pRecalled = Number(probs["2"] ?? 0);
  const rawScore = Number.isFinite(Number(answer?.score))
    ? Number(answer.score)
    : pPartial * 1 + pRecalled * 2;

  // Choose highest-probability bucket deterministically
  let verdict = "missed";
  let topProb = pMissed;
  if (pPartial > topProb) {
    verdict = "partial";
    topProb = pPartial;
  }
  if (pRecalled >= topProb && pRecalled > pPartial) {
    verdict = "recalled";
    topProb = pRecalled;
  }

  const rawTopProb = Math.max(pMissed, pPartial, pRecalled);
  const roundedTop = Number(rawTopProb.toFixed(4));
  const apiConfidence = Number.isFinite(Number(answer?.confidence))
    ? Number(Number(answer.confidence).toFixed(4))
    : null;

  // Normalize expected score (0..2) to 0..100 for UI display
  const pct = Math.max(0, Math.min(100, Math.round((rawScore / 2) * 100)));

  return {
    verdict,
    score: Number(rawScore.toFixed(4)),
    percent: pct,
    topProb: roundedTop,
    confidence: roundedTop,
    uncertain: rawTopProb < UNCERTAINTY_THRESHOLD,
    apiConfidence,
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
      uncertainCount: 0,
      total: 0,
      grade: "needs-reread"
    };
  }
  let sumScore = 0;
  let recalledCount = 0;
  let partialCount = 0;
  let missedCount = 0;
  let uncertainCount = 0;

  for (const item of items) {
    const v = item.evaluation?.verdict || "missed";
    if (v === "recalled") recalledCount++;
    else if (v === "partial") partialCount++;
    else missedCount++;
    if (item.evaluation?.uncertain) uncertainCount++;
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
    uncertainCount,
    total: items.length,
    grade
  };
}

/**
 * SM-2-inspired spaced repetition scheduler for a recall card.
 * Intervals progress 1d -> 3d -> 7d+ on recall; reset to 6h on missed.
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
    else intervalDays = Math.max(7, Math.round(intervalDays * ease));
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

/**
 * Build a multi-class confusion matrix (rows=gold, cols=pred).
 */
export function confusionMatrix(goldLabels, predLabels, classes = ["missed", "partial", "recalled"]) {
  const matrix = {};
  for (const g of classes) {
    matrix[g] = {};
    for (const p of classes) matrix[g][p] = 0;
  }
  for (let i = 0; i < Math.min(goldLabels.length, predLabels.length); i++) {
    const g = goldLabels[i];
    const p = predLabels[i];
    if (matrix[g] && p in matrix[g]) {
      matrix[g][p] += 1;
    }
  }
  return matrix;
}

export const HYBRID_ROUTER = "hybrid";
export const GRADED_BY_PRISM = "prism";
export const GRADED_BY_ESCALATED = "105b-escalated";
const VERDICTS = new Set(["missed", "partial", "recalled"]);

/**
 * System-1 gate: a Prism grade is escalated only when its raw topProb is below 0.65.
 */
export function isUncertainEvaluation(evaluation) {
  const top = Number(evaluation?.topProb);
  if (Number.isFinite(top)) return top < UNCERTAINTY_THRESHOLD;
  return Boolean(evaluation?.uncertain);
}

export function verdictToScore(verdict) {
  if (verdict === "recalled") return 2;
  if (verdict === "partial") return 1;
  return 0;
}

/**
 * System-1 + System-2 merge.
 * Every item keeps its Prism probabilities. Only uncertain items (topProb < 0.65)
 * that received a valid 105B verdict are re-graded; everything else stays Prism.
 * gradesById maps key point id -> { verdict }.
 */
export function applyHybridEscalation(items, gradesById = {}) {
  let escalatedCount = 0;
  const merged = (Array.isArray(items) ? items : []).map((item) => {
    const grade = gradesById ? gradesById[item.id] : null;
    const verdict = String(grade?.verdict || "").toLowerCase().trim();
    if (isUncertainEvaluation(item.evaluation) && VERDICTS.has(verdict)) {
      escalatedCount++;
      const score = verdictToScore(verdict);
      return {
        ...item,
        gradedBy: GRADED_BY_ESCALATED,
        evaluation: {
          ...item.evaluation,
          prismVerdict: item.evaluation?.verdict,
          verdict,
          score,
          percent: Math.round((score / 2) * 100)
        }
      };
    }
    return { ...item, gradedBy: GRADED_BY_PRISM };
  });
  return { router: HYBRID_ROUTER, items: merged, escalatedCount };
}

export function uncertainItemIds(items) {
  return (Array.isArray(items) ? items : [])
    .filter((item) => isUncertainEvaluation(item.evaluation))
    .map((item) => item.id);
}
