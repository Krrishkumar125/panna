import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("https://**", r => r.abort());
  await page.goto("/");
});

const shelf = page => page.evaluate(() => JSON.parse(localStorage.panna_shelf_v2));

async function seedShelf(page) {
  await page.evaluate(() => {
    localStorage.panna_shelf_v2 = JSON.stringify({
      history: [{ at: new Date().toISOString(), passageId: "en-gitanjali-35", title: "Gitanjali, Verse 35", language: "en-IN", percent: 72, grade: "solid", recalled: 2, partial: 1, missed: 1, total: 4 }],
      deck: [],
      pages: {},
      readLater: ["hi-idgah", "ta-tirukkural-1"]
    });
  });
  await page.reload();
}

test("clearing the shelf keeps the saved bookmarks its confirmation does not mention", async ({ page }) => {
  await seedShelf(page);
  await expect(page.locator("#savedCount")).toHaveText("2");
  await page.click("#openShelfBtn");
  let message = "";
  page.once("dialog", d => { message = d.message(); return d.accept(); });
  await page.click("#clearHistoryBtn");
  await expect(page.locator("#statSessions")).toHaveText("0");
  expect(message).toBe("Remove your reading history, saved pages and review cards from this device?");
  expect(message).not.toMatch(/bookmark|saved books/i);
  const cleared = await shelf(page);
  expect(cleared.history).toEqual([]);
  expect(cleared.readLater).toEqual(["hi-idgah", "ta-tirukkural-1"]);
  await page.keyboard.press("Escape");
  await expect(page.locator("#savedCount")).toHaveText("2");
  await page.reload();
  await expect(page.locator("#savedCount")).toHaveText("2");
});

test("undoing a clear restores the reading history and keeps the saved bookmarks", async ({ page }) => {
  await seedShelf(page);
  await page.click("#openShelfBtn");
  page.once("dialog", d => d.accept());
  await page.click("#clearHistoryBtn");
  await expect(page.locator("#undoClear")).toBeVisible();
  await page.click("#undoClear");
  await expect(page.locator("#statSessions")).toHaveText("1");
  const restored = await shelf(page);
  expect(restored.history).toHaveLength(1);
  expect(restored.readLater).toEqual(["hi-idgah", "ta-tirukkural-1"]);
  await page.keyboard.press("Escape");
  await expect(page.locator("#savedCount")).toHaveText("2");
});
