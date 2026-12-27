import {test, expect} from "@playwright/test";

test.beforeEach(async ({page}) => {
  await page.route("https://**", r => r.abort());
  await page.goto("/");
});

test("the poem pairs on demand, never sends a whole page and reuses a line translation", async ({page}) => {
  const sent = [];
  await page.route("**/api/translate", r => {
    sent.push(r.request().postDataJSON());
    return r.fulfill({json:{ok:true,translated:["அறிவு"]}});
  });
  await page.setViewportSize({width:320,height:650});
  await page.click("#startReading");
  await page.locator(".read-line").nth(5).press("Enter");
  await expect(page.locator("#parallel")).toContainText("तर्क");
  await page.selectOption("#pairLanguage", "bn-IN");
  await expect(page.locator("#parallel")).toContainText("বিচারের");
  await page.selectOption("#pairLanguage","ta-IN");
  expect(sent).toEqual([]);
  await page.click("#lineTranslate");
  await expect(page.locator("#parallel")).toHaveText("அறிவு");
  await page.click("#linePrev");
  await page.click("#lineNext");
  await page.click("#lineTranslate");
  await expect(page.locator("#parallel")).toHaveText("அறிவு");
  expect(sent).toEqual([{sourceLanguage:"en-IN",targetLanguage:"ta-IN",items:[await page.locator(".read-line").nth(5).textContent()]}]);
  expect(await page.locator("#lineDialog").evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator(".read-line").nth(5)).toBeFocused();
});

test("private practice works after an offline reload and keeps typed answers out of storage", async ({page,context}) => {
  const posts = [];
  page.on("request", r => { if (r.method() === "POST") posts.push(r.url()); });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const paths = await page.evaluate(async () => {
    const cache = await caches.open((await caches.keys()).find(n => n.startsWith("panna-reader-")));
    return (await cache.keys()).map(r => new URL(r.url).pathname);
  });
  expect(paths).toContain("/classics.js");
  expect(paths.some(s => s.startsWith("/api") || s === "/health")).toBe(false);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#offlineBar")).toBeVisible();
  await page.click("#startReading");
  await page.click("#quickStart");
  await expect(page.locator("#answerQuote")).toBeHidden();
  await page.fill("#thought","a private unique answer");
  await page.click("#reveal");
  await expect(page.locator("#answerQuote")).toContainText("knowledge is free");
  await page.click("#remembered");
  await page.click("#reveal");
  await page.click("#again");
  await expect(page.locator("#finishTitle")).toContainText("1 of 2");
  await page.click("#finishBack");
  await page.reload();
  await expect(page.locator("#todayTitle")).toContainText("2 questions");
  await page.click("#openShelfBtn");
  await expect(page.locator("#statSessions")).toHaveText("0");
  await expect(page.locator("#statStreak")).toHaveText("1");
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("a private unique answer");
  expect(posts).toEqual([]);
});

test("a saved line becomes a private gap question, then a later review and can be cleared", async ({page}) => {
  await page.click("#startReading");
  await page.locator(".read-line").nth(1).click();
  await page.click("#pinLine");
  await page.click("#lineClose");
  await page.click("#libraryBtn");
  await expect(page.locator("#todayGo")).toContainText("early");
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.panna_shelf_v2);
    data.practice[0].due -= 1;
    localStorage.panna_shelf_v2 = JSON.stringify(data);
  });
  await page.reload();
  await page.click("#todayGo");
  await expect(page.locator("#ask")).toHaveText("where ____ is free;");
  await page.click("#reveal");
  await expect(page.locator("#answerText")).toContainText("knowledge");
  await page.click("#remembered");
  await page.click("#finishBack");
  await page.click("#openShelfBtn");
  await expect(page.locator("#practiceStats")).toContainText("1 of 1");
  page.once("dialog",d => d.accept());
  await page.click("#clearHistoryBtn");
  await expect(page.locator("#practiceSummary")).toBeHidden();
  await page.click("#undoClear");
  await expect(page.locator("#practiceSummary")).toBeVisible();
});

test("changing lines ignores a late translation", async ({page}) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route("**/api/translate", async r => {
    await held;
    await r.fulfill({json:{ok:true, translated:["old"]}}).catch(() => {});
  });
  await page.click("#startReading");
  await page.click("#lineOpen");
  await page.selectOption("#pairLanguage","mr-IN");
  const request = page.waitForRequest("**/api/translate");
  await page.click("#lineTranslate");
  await request;
  await page.click("#lineNext");
  release();
  await expect(page.locator("#lineOriginal")).toContainText("knowledge");
  await expect(page.locator("#parallel")).toBeHidden();
  await expect(page.locator("#lineTranslate")).toBeEnabled();
});

test("a private chapter remembers its section only after opt-in and sends just that section", async ({page}) => {
  const posted = [];
  await page.route("**/api/analyze", r => {
    posted.push(r.request().postDataJSON());
    return r.fulfill({json:{ok:true,summary:"One section.",keyPoints:[]}});
  });
  await page.setViewportSize({width:360,height:750});
  const chapter = Array.from({length:350}, (_,i) => "Each page in this book tells a different story about peacocks, number " + i + ". ").join("");
  await page.click("#openPasteModalBtn");
  await page.fill("#pasteTitle","Peacocks");
  await page.fill("#pasteText",chapter);
  await page.click("#pasteForm [type=submit]");
  await expect(page.locator("#place")).toContainText("Section 1 of");
  expect(await page.evaluate(() => localStorage.panna_shelf_v2)).toBeUndefined();
  await page.click("#chapterSave");
  await page.click("#chapterNext");
  const part = await page.locator("#readText").textContent();
  await expect(page.locator("#place")).toContainText("Section 2 of");
  expect(part.length).toBeLessThanOrEqual(1650);
  expect(chapter).toContain(part);
  await page.reload();
  await page.click("#resumeBook");
  await expect(page.locator("#readText")).toHaveText(part);
  await page.click("#prepareBtn");
  await expect(page.locator("#summaryText")).toHaveText("One section.");
  expect(posted).toHaveLength(1);
  expect(posted[0].text).toBe(part);
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  await page.click("#chapterSave");
  await page.reload();
  await expect(page.locator("#resumeBook")).toBeHidden();
});

test("replaying a line uses one request, and leaving the page forgets the audio", async ({page}) => {
  const requests = [];
  await page.evaluate(() => {
    HTMLMediaElement.prototype.play = async function () { this.dispatchEvent(new Event("play")); };
  });
  await page.route("**/api/tts", r => {
    requests.push(r.request().postDataJSON());
    return r.fulfill({json:{ok:true,audioBase64:"UklGRg==",mimeType:"audio/wav"}});
  });
  await page.click("#startReading");
  await page.click("#lineOpen");
  await page.click("#sourceListen");
  await expect(page.locator("#sourceListen")).toHaveText("Stop");
  await page.click("#sourceListen");
  await page.click("#sourceListen");
  await expect(page.locator("#sourceListen")).toHaveText("Stop");
  expect(requests).toHaveLength(1);
  await page.click("#lineClose");
  await page.click("#libraryBtn");
  await page.click("#startReading");
  await page.click("#lineOpen");
  await page.click("#sourceListen");
  await expect(page.locator("#sourceListen")).toHaveText("Stop");
  expect(requests).toHaveLength(2);
});
