import { test, expect } from "@playwright/test";

test.beforeEach(async ({page}) => {
  await page.route("https://**", r => r.abort());
  await page.goto("/");
});

for (const width of [1366, 320, 390]) {
  test(`guided sample works without live AI at ${width}px`, async ({page}) => {
    const calls = [];
    page.on("request", req => { if (req.method() === "POST") calls.push(req.url()); });
    await page.setViewportSize({width, height: 820});
    await page.click("#walkthrough");
    await page.click("#closePageBtn");
    await page.click("#scoreBtn");
    await expect(page.locator("#scorePercent")).toHaveText("60%");
    await page.click("#retryRecallBtn");
    await expect(page.locator("#sampleText")).toContainText("old habits");
    await page.click("#scoreBtn");
    await expect(page.locator("#comparison")).toContainText("1 idea recovered");
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
    await page.click("#libraryBtn");
    expect(calls).toEqual([]);
    await page.click("#openShelfBtn");
    await expect(page.locator("#statSessions")).toHaveText("0");
  });
}

async function coach(page) {
  const quote = "Where the mind is without fear";
  let round = 0;
  await page.route("**/api/analyze", r => r.fulfill({ json: {
    ok: true, summary: "Freedom", recallPrompt: "What stayed with you?",
    keyPoints: [{ id: "kp_1", point: "Think freely", evidence: quote }]
  } }));
  await page.route("**/api/recall/score", r => {
    const {text, keyPoints} = r.request().postDataJSON();
    const ok = round++ > 0;
    const verdict = ok ? "recalled" : "missed";
    return r.fulfill({ json: {
      ok: true, model: "test", summary: { total: 1, overallPercent: ok ? 100 : 0,
        recalledCount: +ok, partialCount: 0, missedCount: +!ok },
      items: [{ ...keyPoints[0], evaluation: { verdict, score: ok ? 2 : 0, percent: ok ? 100 : 0,
        probabilities: { missed: +!ok, partial: 0, recalled: +ok } },
        nextReview: { dueAt: new Date(Date.now() - 1000).toISOString(), reps: 1, intervalDays: 1, ease: 2.5 } }],
      highlights: [{ text, verdict, keyPointIds: ["kp_1"] }]
    }});
  });
  await page.route("**/api/translate", r => r.fulfill({json:{ok:true,translated:["स्वतंत्र सोच"]}}));
}

test("a typed recheck compares scores, preserves the language and keeps sample data separate", async ({page}) => {
  await coach(page);
  await page.selectOption("#globalLangSelect", "hi-IN");
  await page.click("#startReading");
  await page.click("#closePageBtn");
  await expect(page.locator("#recordBtn")).toBeFocused();
  await expect(page.locator("#pageSurface")).toBeHidden();
  await page.fill("#recallTranscript","I remember free knowledge.");
  await page.click("#scoreBtn");
  await expect(page.locator("#focusPoint")).toHaveText("स्वतंत्र सोच");
  await page.click("#retryRecallBtn");
  await page.fill("#recallTranscript","Fearless thinking and free knowledge.");
  await page.click("#scoreBtn");
  await expect(page.locator("#comparison")).toContainText("+100 points");
  await page.reload();
  await expect(page.locator("#globalLangSelect")).toHaveValue("hi-IN");
  await page.click("#openShelfBtn");
  await expect(page.locator("#statSessions")).toHaveText("2");
  await page.click("#deckSampleBtn");
  await expect(page.locator("#statSessions")).toHaveText("3");
  await page.click("#deckSampleBtn");
  await expect(page.locator("#statSessions")).toHaveText("2");
  await page.locator(".recheck-btn").first().click();
  await expect(page.locator("#pageSurface")).toBeHidden();
  await expect(page.locator("#recallPromptBanner")).toContainText("Gitanjali");
  await page.click("#openShelfBtn");
  page.once("dialog", dialog => dialog.accept());
  await page.click("#clearHistoryBtn");
  await expect(page.locator("#statSessions")).toHaveText("0");
  await page.click("#undoClear");
  await expect(page.locator("#statSessions")).toHaveText("2");
});

test("denied microphone and API errors preserve the typed answer", async ({page}) => {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new Error("blocked"); };
  });
  await page.route("**/api/analyze", r => r.fulfill({status:503,json:{error:"Try again."}}));
  await page.click("#startReading");
  await page.click("#closePageBtn");
  await page.click("#recordBtn");
  await expect(page.locator("#recallTranscript")).toBeFocused();
  await page.fill("#recallTranscript", "Text that must survive");
  await page.click("#scoreBtn");
  await expect(page.locator("#statusToast")).toHaveText("Try again.");
  await expect(page.locator("#recallTranscript")).toHaveValue("Text that must survive");
  await expect(page.locator("#scoreBtn")).toBeEnabled();
});

test("navigation releases the microphone and a fresh recording uses the chosen speech language", async ({page}) => {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      const source = context.createOscillator();
      const output = context.createMediaStreamDestination();
      source.connect(output);
      source.start();
      window.testTrack = output.stream.getAudioTracks()[0];
      return output.stream;
    };
  });
  await page.route("**/api/transcribe", r => r.fulfill({json:{ok:true,transcript:"My spoken words"}}));
  await page.selectOption("#globalLangSelect", "hi-IN");
  await page.click("#startReading");
  await page.click("#closePageBtn");
  await page.click("#recordBtn");
  await expect(page.locator("#recordBtn")).toHaveClass(/recording/);
  await page.click("#navHomeBtn");
  expect(await page.evaluate(() => window.testTrack.readyState)).toBe("ended");
  await page.click("#startReading");
  await page.click("#closePageBtn");
  await page.click("#recordBtn");
  await expect(page.locator("#recordTimer")).not.toHaveText("0:30");
  const post = page.waitForRequest("**/api/transcribe");
  await page.click("#recordBtn");
  expect((await post).postDataJSON().languageCode).toBe("hi-IN");
  await expect(page.locator("#recallTranscript")).toHaveValue("My spoken words");
  await expect(page.locator("#playback")).toBeVisible();
});

test("a late summary cannot change a new page", async ({page}) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route("**/api/analyze", async r => {
    await held;
    await r.fulfill({json:{ok:true,summary:"stale",keyPoints:[]}}).catch(() => {});
  });
  await page.click("#startReading");
  const request = page.waitForRequest("**/api/analyze");
  await page.click("#prepareBtn");
  await request;
  await page.click("#libraryBtn");
  await page.locator(".book-spine").nth(3).click();
  release();
  await expect(page.locator("#readTitle")).toContainText("ईदगाह");
  await expect(page.locator("#analysisReady")).toBeHidden();
  await expect(page.locator("#prepareBtn")).toBeEnabled();
});

test("paste, save and reopen a personal page, with storage errors made visible", async ({page}) => {
  await coach(page);
  await page.setViewportSize({width: 360, height: 780});
  await page.click("#openPasteModalBtn");
  const passage = "Where the mind is without fear and the head is held high. ".repeat(3).trim();
  await page.fill("#pasteTitle", "Notes");
  await page.fill("#pasteText", passage);
  await page.locator("#pasteForm button[type=submit]").click();
  await page.click("#closePageBtn");
  await page.fill("#recallTranscript", "A fearless mind.");
  await page.click("#scoreBtn");
  await expect(page.locator("#savedState")).toContainText("Saved on this device");
  await page.reload();
  await page.click("#resumeBtn");
  await expect(page.locator("#readTitle")).toHaveText("Notes");
  await expect(page.locator("#readText")).toHaveText(passage);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error("Quota"); }; });
  await page.click("#closePageBtn");
  await page.fill("#recallTranscript", "Freedom to think.");
  await page.click("#scoreBtn");
  await expect(page.locator("#savedState")).toContainText("Could not save");
});

test("closing a scan stops polling and reopens with a clean preview", async ({page}) => {
  let polls = 0;
  await page.route("**/api/doc/submit", r => r.fulfill({json:{ok:true,jobId:"test-job"}}));
  await page.route("**/api/doc/status/*", r => {
    polls++;
    return r.fulfill({json:{ok:true,done:true,markdown:"Sample text. ".repeat(10)}});
  });
  await page.click("#openUploadModalBtn");
  const scan = { name: "page.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") };
  await page.setInputFiles("#docFileInput", scan);
  await expect(page.locator("#docStatus")).toContainText("Reading your scan");
  await page.keyboard.press("Escape");
  await page.click("#openUploadModalBtn");
  await expect(page.locator("#docPreviewWrap")).toBeHidden();
  await page.setInputFiles("#docFileInput", scan);
  await expect(page.locator("#docPreviewWrap")).toBeVisible();
  expect(polls).toBe(1);
  await page.click("#useDocBtn");
  await expect(page.locator("#readTitle")).toContainText("Scanned Book Page");
});

test("bookmark a classic, reload its list and remove the last result on mobile", async ({ page }) => {
  await page.setViewportSize({width: 320, height: 720});
  await page.click(".book-pin");
  await expect(page.locator("#savedCount")).toHaveText("1");
  await page.click("#listLayout");
  await page.reload();
  await page.click("#showSaved");
  await expect(page.locator(".list-layout .book-spine")).toHaveCount(1);
  await expect(page.locator(".book-pin")).toHaveAttribute("aria-pressed", "true");
  const title = page.locator(".list-layout .spine-title");
  expect(await title.evaluate(el => getComputedStyle(el).color === getComputedStyle(el.parentElement).color)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.click(".book-pin");
  await expect(page.locator("#noSaved")).toBeVisible();
  await page.click("#allBooks");
  await expect(page.locator(".book-spine").nth(1)).toBeVisible();
});

test("line guide follows keyboard and comparison navigation", async ({ page }) => {
  await page.setViewportSize({width: 390, height: 760});
  await page.click("#startReading");
  await page.click("#guideToggle");
  await expect(page.locator("#guideBack")).toBeDisabled();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#guideCount")).toContainText("Line 2 of");
  await page.click("#guideLook");
  await expect(page.locator("#lineOriginal")).toHaveText(await page.locator(".guided").innerText());
  await page.click("#lineNext");
  await page.click("#lineClose");
  await expect(page.locator("#guideCount")).toContainText("Line 3 of");
  await expect(page.locator(".guided")).toBeFocused();
  await expect(page.locator(".read-line[tabindex='0']")).toHaveCount(1);
  await page.click("#guideOff");
  await expect(page.locator("#guideDock")).toBeHidden();
  await expect(page.locator(".read-line").nth(2)).toBeFocused();
  await page.click("#guideToggle");
  await page.click("#libraryBtn");
  await expect(page.locator("#guideDock")).toBeHidden();
});
