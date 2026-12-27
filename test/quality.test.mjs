import test from "node:test";
import assert from "node:assert/strict";
import { SarvamClient, sourceQuote } from "../src/sarvam.mjs";
import { evidenceRuns } from "../src/recall.mjs";

test("quote matching returns original text across Unicode and line breaks", () => {
  const text = "A cafe\u0301\n with two tables.";
  const evidence = sourceQuote(text, "café with two");
  assert.equal(evidence, "cafe\u0301\n with two");
  assert.equal(sourceQuote(text, "café with three"), "");
  const marks = evidenceRuns(text, [{ id: "kp_1", evidence, evaluation: { verdict: "missed" } }]);
  assert.equal(marks.map(m => m.text).join(""), text);
  assert.equal(marks.find(m => m.verdict === "missed").text, evidence);
});

test("incomplete model answers never become missed ideas", async () => {
  for (const answer of [undefined, {}, { probabilities: { 0: 1, 1: 1, 2: 0 } }]) {
    const client = new SarvamClient({ apiKey: "test",
      fetchImpl: async () => Response.json({ answers: { kp_1: answer } }) });
    await assert.rejects(() => client.scoreRecall({
      text: "One idea.", transcript: "One thought.", keyPoints: [{ id: "kp_1", point: "Idea" }]
    }), { code: "INCOMPLETE_GRADES" });
  }
});

test("an unsupported extraction never becomes a source highlight", async () => {
  const client = new SarvamClient({ apiKey: "test", fetchImpl: async () =>
    Response.json({ choices: [{ message: { content: JSON.stringify({
      keyPoints: [{ point: "Fact", evidence: "Invented quote" }]
    }) } }] }) });
  await assert.rejects(() => client.extractKeyPoints({ text: "A totally different passage" }), /verify/);
});
