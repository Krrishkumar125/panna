import test from "node:test";
import assert from "node:assert/strict";
import { samplePage, sampleResult } from "../public/sample.js";
import { recordAttempt, compareAttempts, previousCard, localDay } from "../public/shelf.js";
import { summarizeRecall } from "../src/recall.mjs";

const empty = { pages: {}, deck: [], history: [] };

test("sample scores use the production arithmetic and highlights reconstruct the page", () => {
  for (const retry of [false, true]) {
    const { summary, items, highlights } = sampleResult(retry);
    assert.equal(summary.overallPercent, summarizeRecall(items).overallPercent);
    assert.equal(highlights.map(h => h.text).join(""), samplePage.text);
    assert.ok(items.every(i => samplePage.text.includes(i.evidence)));
  }
});

test("rechecking a custom page updates its deck and compares the same sources only", () => {
  for (const id of ["custom-1","scan-2"]) {
    const page = { ...samplePage, id };
    const first = recordAttempt(empty, page, sampleResult());
    const next = recordAttempt(first, page, sampleResult(true));
    assert.equal(next.pages[id].text, page.text);
    assert.equal(next.history.length, 2);
    assert.equal(next.deck.length, 4);
    assert.equal(previousCard(next.deck, id, next.deck[0]).verdict, "recalled");
    const [after, before] = next.history;
    const comparison = compareAttempts(before, after);
    assert.equal(comparison.recovered, 1);
    assert.equal(comparison.before, 60);
    assert.equal(comparison.delta, after.percent - before.percent);
    after.scores[0].evidence = "A different quotation";
    assert.equal(compareAttempts(before, after), null);
    assert.equal(first.history.length, 1);
  }
});

test("calendar days are local even around midnight", () => {
  assert.equal(localDay(new Date(2026, 11, 27, 0, 5)), "2026-12-27");
  assert.equal(localDay(new Date(2026, 11, 27, 23, 59)), "2026-12-27");
});
