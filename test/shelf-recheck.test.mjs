import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const appJs = await readFile(new URL("../public/app.js", import.meta.url), "utf8");

test("shelf cards can reopen a page for a spaced recheck", () => {
  assert.match(appJs, /Recheck this page/);
  assert.match(appJs, /Open this page/);
  assert.match(appJs, /async function reopenShelfPassage/);
  assert.match(appJs, /recheck\.addEventListener\("click", \(\) => reopenShelfPassage\(card\)\)/);
});

test("pasted and scanned pages are stored locally for shelf recheck", () => {
  assert.match(appJs, /panna_passage_snapshots_v1/);
  assert.match(appJs, /rememberPassageSnapshot\(state\.currentPassage\)/);
  assert.match(appJs, /localStorage\.removeItem\(STORAGE_KEY_PASSAGES\)/);
});
