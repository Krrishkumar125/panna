import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { createAppServer } from "../src/server.mjs";
import { DiskCache } from "../src/cache.mjs";

test("eval endpoint returns confusion matrices and per-language counts from stored rows", async () => {
  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), "panna-eval-"));
  const server = createAppServer({
    config: {
      maxUploadBytes: 8 * 1024 * 1024,
      maxTextChars: 12000,
      cacheDir: tmpCache,
      sarvamApiKey: "",
      rateLimitPerMin: 30,
      dailyLiveCallLimit: 300,
      dailyBudgetInr: 250
    },
    cache: new DiskCache(tmpCache)
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/eval`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.eval.n, 30);
    assert.equal(body.eval.prism.confusionMatrix.recalled.recalled, 10);
    assert.equal(body.eval.prism.confusionMatrix.missed.missed, 10);
    assert.equal(body.eval.prism.confusionMatrix.partial.partial, 7);
    const hinglish = body.eval.languageBreakdown.find((row) => row.lang === "hinglish");
    assert.ok(hinglish);
    assert.equal(hinglish.n, 5);
    assert.equal(hinglish.prismCorrect, 3);
    assert.equal(hinglish.chat105bCorrect, 4);
    assert.equal(hinglish.hybridCorrect, 4);
    const english = body.eval.languageBreakdown.find((row) => row.lang === "en-IN");
    assert.equal(english.n, 11);
    assert.equal(english.prismCorrect, 11);
    const total = body.eval.languageBreakdown.reduce((sum, row) => sum + row.n, 0);
    assert.equal(total, 30);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpCache, { recursive: true, force: true });
  }
});

test("eval drawer renders confusion matrices and the language breakdown", async () => {
  const appJs = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(appJs, /function confusionTable/);
  assert.match(appJs, /function languageBreakdownTable/);
  assert.match(appJs, /s\.languageBreakdown/);
  assert.match(appJs, /confusionTable\("Prism"/);
});
