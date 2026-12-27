// One atomic write for the history, review deck and source pages.
// A preview never enters this module's write path.
const KEY = "panna_shelf_v2";
const LEGACY = ["panna_history_v1", "panna_deck_v1", "panna_passage_snapshots_v1", "panna_sample_shelf_v1"];

export function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

export function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { return false; }
}

export function getShelf() {
  const items = read(KEY, null);
  if (items && Array.isArray(items.history) && Array.isArray(items.deck) && items.pages) return items;
  const sample = read(LEGACY[3], 0);
  return {
    history: sample ? [] : read(LEGACY[0], []),
    deck: sample ? [] : read(LEGACY[1], []),
    pages: read(LEGACY[2], {})
  };
}

export function storeShelf(shelf) {
  if (!write(KEY, shelf)) return false;
  for (const key of LEGACY) localStorage.removeItem(key);
  return true;
}

export function localDay(date) {
  const d = new Date(date);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join("-");
}

export function previousCard(deck, passageId, point) {
  // Position alone isn't stable if the page is analysed again.
  return deck.find(c => c.passageId === passageId &&
    (c.evidence ? c.evidence === point.evidence : c.point === point.point));
}

export function recordAttempt(shelf, page, result, when = new Date()) {
  const s = result.summary;
  const scores = result.items.map(item => ({
    evidence: item.evidence, verdict: item.evaluation.verdict, percent: item.evaluation.percent
  }));
  const entry = {
    at: when.toISOString(), passageId: page.id, title: page.title, language: page.language,
    percent: s.overallPercent, grade: s.grade, recalled: s.recalledCount,
    partial: s.partialCount, missed: s.missedCount, total: s.total, scores
  };
  const history = [entry, ...shelf.history].slice(0, 40);
  const pages = { ...shelf.pages, [page.id]: page };
  const ids = new Set(history.map(h => h.passageId));
  for (const id of Object.keys(pages)) if (!ids.has(id)) delete pages[id];
  const cards = result.items.map(item => ({
    cardId: page.id + ":" + item.id, passageId: page.id, passageTitle: page.title,
    passageLanguage: page.language, point: item.point, evidence: item.evidence,
    verdict: item.evaluation.verdict, percent: item.evaluation.percent, ...item.nextReview
  }));
  const deck = [...cards, ...shelf.deck.filter(c => c.passageId !== page.id && ids.has(c.passageId))].slice(0, 120);
  return { ...shelf, history, deck, pages };
}

export function compareAttempts(previous, current) {
  if (!previous?.scores || previous.scores.length !== current.scores.length) return null;
  const byQuote = new Map(previous.scores.map(s => [s.evidence, s]));
  if (byQuote.size !== current.scores.length ||
      current.scores.some(s => !byQuote.has(s.evidence))) return null;
  return {
    before: previous.percent,
    delta: current.percent - previous.percent,
    recovered: current.scores.filter(s => s.verdict === "recalled" &&
      byQuote.get(s.evidence).verdict !== "recalled").length
  };
}
