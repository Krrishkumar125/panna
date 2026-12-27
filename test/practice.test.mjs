import test from "node:test";
import { sections } from "../public/chapters.js";
import assert from "node:assert/strict";
import { PASSAGES } from "../public/classics.js";
import { pageCards, lineCard, readingLines, parallelText, splitLines, updateCards, dueCards, dayNumber } from "../public/practice.js";
import { recordAttempt } from "../public/shelf.js";

test("each classic has two actual source passages and meaning questions", () => {
  const ids = new Set();
  for (const p of PASSAGES) {
    const qs = pageCards(p, "en-IN");
    assert.equal(qs.length, 2);
    for (const q of qs) {
      assert.ok(p.text.includes(q.source), q.id);
      assert.ok(q.question && q.answer);
      ids.add(q.id);
    }
    assert.deepEqual(qs.map(c => c.id), pageCards(p, p.language).map(c => c.id));
  }
  assert.equal(ids.size, 12);
});

test("paired passages keep the actual English and Bengali lines and mark the Hindi reading notes", () => {
  const en = PASSAGES[0], bn = PASSAGES[2];
  const english = readingLines(en), bengali = readingLines(bn);
  assert.equal(english.length, 8);
  assert.equal(bengali.length, 8);
  for (let i = 0; i < 8; i++) {
    assert.equal(parallelText(en.id, i, bn.language).text, bengali[i].text);
    assert.equal(parallelText(bn.id, i, en.language).text, english[i].text);
    assert.match(parallelText(en.id, i, "hi-IN").label, /note/);
  }
  assert.equal(parallelText("custom-1", 0, "hi-IN"), null);
  assert.equal(parallelText(en.id, 1, "ta-IN"), null);
  assert.match(parallelText(en.id, 5, bn.language).text, /বিচারের/);
});

test("segments preserve exact source offsets, scripts and spacing and cap text for a single request", () => {
  const text = "  कल बारिश हुई।\r\n  Books!  " + "🪶".repeat(436) + " బాగా చదువు.";
  for (const p of [...PASSAGES, {text, language:"hi-IN"}]) {
    const lines = readingLines(p);
    assert.ok(lines.length > 1);
    let pos = 0;
    for (const row of lines) {
      assert.ok(row.text.length <= 360);
      assert.equal(p.text.slice(pos, row.start).trim(), "");
      assert.equal(row.text, p.text.slice(row.start, row.start + row.text.length));
      assert.doesNotMatch(row.text, /^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/);
      pos = row.start + row.text.length;
    }
    assert.equal(p.text.slice(pos).trim(), "");
  }
  assert.deepEqual(splitLines("  \n ", "hi-IN"), []);
});

test("a saved line has a meaningful gap and a stable identity even when words repeat", () => {
  const p = PASSAGES[3];
  const line = readingLines(p)[1];
  const c = lineCard(p, line);
  assert.equal(c.source, line.text);
  assert.match(c.question, /____/);
  assert.notEqual(c.id, lineCard(p, {...line, start: line.start + 2}).id);
  assert.equal(lineCard(p, line, "Which detail?").question, "Which detail?");
});

test("quick checks schedule by local day and only report a later due check as a review", () => {
  const first = pageCards(PASSAGES[0], "en-IN")[0];
  const day = dayNumber(new Date(2026, 11, 31, 23, 58));
  assert.equal(dayNumber(new Date(2027, 0, 1, 0, 10)), day + 1);
  const a = updateCards([], first, true, day);
  assert.equal(a[0].due, day + 1);
  assert.equal(a[0].lastCheck, undefined);
  assert.equal(updateCards(a, first, true, day), a);
  assert.equal(dueCards(a, day).length, 0);
  assert.deepEqual(dueCards(a, day + 1), a);
  const b = updateCards(a, first, true, day + 1);
  assert.equal(b[0].due, day + 4);
  assert.deepEqual(b[0].lastCheck, {day:day + 1, remembered:true});
  const early = updateCards(b, first, true, day + 2);
  assert.equal(early[0].due, day + 4);
  const miss = updateCards(early, first, false, day + 4);
  assert.equal(miss[0].due, day + 5);
  assert.equal(miss[0].lastCheck.remembered, false);
  assert.equal(updateCards(miss, first, true, day + 4)[0].lastCheck.remembered, false);
});

test("an AI session never discards private practice or combines it with the AI score", () => {
  const practice = pageCards(PASSAGES[0], "hi-IN");
  const shelf = recordAttempt({pages:{}, deck:[], history:[], practice}, PASSAGES[0], {
    summary:{total:1, overallPercent:40}, items:[{id:"kp_1", evidence:"test", evaluation:{percent:40}}]
  });
  assert.deepEqual(shelf.practice, practice);
  assert.equal(shelf.history.length, 1);
  assert.equal(shelf.history[0].percent, 40);
});

test("long chapters split at the ends of sentences without losing words", () => {
  const chapter = Array.from({length:130}, (_,i) => "This is a long sentence in the chapter, numbered " + i + ". ").join("");
  const parts = sections(chapter,"en-IN");
  assert.ok(parts.length >= 5);
  assert.equal(parts.join(""),chapter);
  assert.ok(parts.every(p => p.length <= 1650 && p.trim().endsWith(".")));
  assert.deepEqual(sections("Short chapter", "en-IN"), ["Short chapter"]);
});

test("Indic scans keep all the source text, including a very long paragraph", () => {
  const original = ("चालाक खरगोश समय पर पहुँचा। " + PASSAGES[4].text + "\n").repeat(28);
  const parts = sections(original,"hi-IN");
  assert.equal(parts.join(""), original);
  assert.ok(parts.every(p => p.length >= 30 && p.length <= 1650));
  assert.equal(sections("🪶".repeat(3030), "en-IN").join(""), "🪶".repeat(3030));
});
