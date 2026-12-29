// Run with Playwright and a local static HTTP server pointed at site/.
// BOOK_READER_TEST_URL=http://127.0.0.1:4183 PLAYWRIGHT_MODULE=... CHROME_PATH=... node tests/reader-regression.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const host = process.env.BOOK_READER_TEST_URL || "http://127.0.0.1:4183";
const evidence = process.env.READER_QA_DIR || "/tmp/ainge-reader-qa";
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
const failures = [];
const sample = [];
const metrics = {};
async function session(options) {
  const context = await browser.newContext(options);
  await context.addInitScript(() => localStorage.setItem("reader-hint", "1"));
  const page = await context.newPage();
  page.on("pageerror", error => failures.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") failures.push(message.text());
  });
  return { context, page };
}
async function ready(page, number = 18, edition = "") {
  await page.goto(`${host}/reader.html?page=${number}${edition ? "&edition=" + edition : ""}`);
  await page.locator("#loading-panel").waitFor({ state: "hidden", timeout: 30_000 });
  await waitPage(page, number);
}
async function waitPage(page, number, scroll = false) {
  await page.waitForFunction(({ number, scroll }) => {
    const el = document.querySelector(scroll ? `.pages .pdf-page[data-page="${number}"]` : ".leaf.front:not([hidden])");
    const current = new URL(location.href).searchParams.get("page");
    return current === String(number) && el?.dataset.page === String(number) && el.querySelector("canvas") &&
      !document.querySelector("#pdf-stage").classList.contains("navigation-pending");
  }, { number, scroll }, { timeout: 15_000 });
}
async function openSettings(page) {
  if (!(await page.locator("#settings-drawer").isVisible())) await page.locator("#settings-button").click();
}
async function closeSettings(page) {
  if (await page.locator("#settings-drawer").isVisible()) await page.locator("#close-settings").click();
}
async function outline(page) {
  if (!(await page.locator("body").evaluate(node => node.classList.contains("sidebar-open")))) await page.locator("#menu-button").click();
}
async function jump(page, number, scroll = false) {
  await page.locator("#jump-page").fill(String(number));
  await page.locator("#page-jump button").click();
  await waitPage(page, number, scroll);
}
try {
  const { page: p, context } = await session({ viewport: { width: 1280, height: 850 }, deviceScaleFactor: 1 });
  await ready(p);
  assert.match(await p.title(), /在线阅读/);
  assert.equal(await p.locator("#error-toast").isVisible(), false);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.ok(await p.locator(".leaf.front .textLayer span").count() > 0, "PDF has a selectable text layer");
  const textSpan = await p.locator(".leaf.front .textLayer span").first().boundingBox();
  assert.ok(textSpan.width > 0 && textSpan.height > 0, "text layer has non-zero selectable bounds");
  await p.screenshot({ path: evidence + "/desktop.png" });
  const total = Number((await p.locator("#mobile-page-label").textContent()).split("/").at(-1));
  let current = 18;
  for (let i = 0; i < 12; i++) {
    const started = performance.now();
    current++;
    await p.keyboard.press("ArrowRight");
    await waitPage(p, current);
    sample.push(performance.now() - started);
    await p.waitForTimeout(80);
  }
  for (let i = 0; i < 8; i++) await p.keyboard.press("ArrowRight");
  current += 8;
  await waitPage(p, current);
  metrics.burst = { expected: current, actual: Number(new URL(p.url()).searchParams.get("page")) };
  for (let i = 0; i < 5; i++) await p.keyboard.press("ArrowLeft");
  current -= 5;
  await waitPage(p, current);
  await p.keyboard.press("Control+f");
  assert.equal(await p.evaluate(() => Boolean(document.fullscreenElement)), false, "browser find shortcut does not toggle fullscreen");
  await jump(p, 82);
  await p.keyboard.press("ArrowRight");
  await waitPage(p, 83);
  await p.goBack();
  await waitPage(p, 82);
  await outline(p);
  await p.locator("#outline-search").fill("世界模型");
  const target = p.locator("#sidebar-outline .outline-link:visible").filter({ hasText: "世界模型" }).first();
  assert.ok(await target.count() === 1, "TOC filter returned chapter");
  const pageNumber = Number(await target.getAttribute("data-page"));
  await target.click();
  await waitPage(p, pageNumber);
  await outline(p);
  await p.locator('[data-sidebar-tab="search"]').click();
  await p.locator("#text-search-query").fill("Capability");
  await p.locator("#text-search-form button").click();
  await p.waitForFunction(() => document.querySelector("#text-search-status").textContent.startsWith("共 "), { timeout: 20_000 });
  assert.ok(await p.locator(".text-search-result").count() > 0);
  metrics.searchMatches = await p.locator(".text-search-result").count();
  await p.screenshot({ path: evidence + "/search.png" });
  const hit = p.locator(".text-search-result .outline-link").first();
  const hitPage = Number(await hit.getAttribute("data-page"));
  await hit.click();
  await waitPage(p, hitPage);

  await jump(p, 20);
  await outline(p);
  await p.locator('#chapter-sidebar button[data-spread="double"]').click();
  await p.locator("#close-sidebar").click();
  await p.waitForFunction(() => document.querySelector(".leaf.left canvas") && document.querySelector(".leaf.front canvas") &&
    document.querySelector(".leaf.left").dataset.page === "20" && document.querySelector(".leaf.front").dataset.page === "21");
  await p.keyboard.press("ArrowRight");
  await p.waitForFunction(() => document.querySelector(".leaf.left").dataset.page === "22" && document.querySelector(".leaf.front").dataset.page === "23");
  await p.waitForTimeout(450);
  await p.screenshot({ path: evidence + "/spread.png" });
  await p.keyboard.press("End");
  await p.waitForFunction(total => document.querySelector(".leaf.left").dataset.page === String(total % 2 === 0 ? total : total - 1), total);
  assert.equal(await p.locator("#mobile-next").isDisabled(), true);
  await p.keyboard.press("Home");
  await waitPage(p, 1);
  await outline(p);
  await p.locator('#chapter-sidebar button[data-spread="single"]').click();
  await p.locator("#close-sidebar").click();
  await jump(p, 18);
  await openSettings(p);
  await p.locator('button[data-turn="fade"]').click();
  await closeSettings(p);
  await p.keyboard.press("ArrowRight");
  await waitPage(p, 19);
  await openSettings(p);
  await p.locator('button[data-turn="cover"]').click();
  await closeSettings(p);
  await p.keyboard.press("ArrowRight");
  await waitPage(p, 20);
  await openSettings(p);
  await p.locator('button[data-turn="book"]').click();
  await closeSettings(p);
  await p.keyboard.press("ArrowRight");
  await waitPage(p, 21);
  assert.equal(await p.locator("#curl-layer").isVisible(), false, "one physical turn leaves no overlay");
  await p.keyboard.press("ArrowRight");
  await p.waitForTimeout(30);
  for (let i = 0; i < 3; i++) await p.keyboard.press("ArrowRight");
  await waitPage(p, 25);
  assert.equal(await p.locator("#curl-layer").isVisible(), false, "curl overlay clears after burst");
  await openSettings(p);
  await p.locator('button[data-turn="none"]').click();
  await p.locator("#actual-size").click();
  for (let i = 0; i < 5; i++) await p.locator("#zoom-in").click();
  await closeSettings(p);
  await p.waitForFunction(() => document.querySelector(".leaf.front canvas") && !document.querySelector("#pdf-stage").classList.contains("navigation-pending"));
  assert.ok(await p.locator("#pdf-stage").evaluate(el => el.scrollHeight > el.clientHeight), "zoomed page is scrollable");
  await p.locator("#pdf-stage").evaluate(el => { el.scrollTop = el.scrollHeight; });
  const zoomed = await p.locator("#pdf-stage").evaluate(el => ({ top: el.scrollTop, max: el.scrollHeight - el.clientHeight }));
  assert.ok(zoomed.top > 0 && Math.abs(zoomed.top - zoomed.max) < 3, "bottom of zoomed page reachable");
  await openSettings(p);
  await p.locator("#fit-page").click();
  await p.locator("#view-scroll").click();
  await closeSettings(p);
  await waitPage(p, 25, true);
  const visits = [40, 80, 120, Math.min(150, total)];
  metrics.scrollCanvases = [];
  for (const n of visits) {
    await jump(p, n, true);
    await p.waitForTimeout(400);
    const count = await p.locator(".pages canvas").count();
    assert.ok(count <= 6, "scroll mode retains at most six individual page canvases");
    metrics.scrollCanvases.push(count);
  }
  await p.screenshot({ path: evidence + "/scroll.png" });
  await p.setViewportSize({ width: 1130, height: 760 });
  await p.waitForTimeout(900);
  assert.equal(new URL(p.url()).searchParams.get("page"), String(visits.at(-1)), "scroll anchor remains after resize");
  await openSettings(p);
  await p.locator("#view-page").click();
  await closeSettings(p);
  await waitPage(p, visits.at(-1));
  await jump(p, 37);
  await p.locator("#bookmark-button").click();
  assert.equal(await p.locator("#bookmark-button").getAttribute("aria-pressed"), "true");
  await p.goto(host + "/reader.html");
  await p.locator("#loading-panel").waitFor({ state: "hidden" });
  await waitPage(p, 37);
  assert.equal(await p.locator("#bookmark-button").getAttribute("aria-pressed"), "true");
  await openSettings(p);
  await p.locator("#focus-mode").click();
  await p.locator("#exit-focus").waitFor({ state: "visible" });
  await p.locator("#exit-focus").click();
  assert.equal(await p.locator("#exit-focus").isVisible(), false);
  await context.close();

  const { page: m, context: mobile } = await session({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ready(m, 18);
  const metricsMobile = await m.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth,
    pageWidth: document.querySelector(".leaf.front").getBoundingClientRect().width,
    stageHeight: document.querySelector("#pdf-stage").clientHeight,
    radioVisible: Boolean(document.querySelector("#radio-dock").getClientRects().length)
  }));
  assert.equal(metricsMobile.scrollWidth, metricsMobile.innerWidth);
  assert.equal(metricsMobile.radioVisible, false, "idle music dock does not obstruct mobile reading");
  await m.screenshot({ path: evidence + "/mobile.png" });
  await m.locator("#mobile-next").tap();
  await waitPage(m, 19);
  const cdp = await mobile.newCDPSession(m);
  const box = await m.locator("#book-stage").boundingBox();
  const y = Math.round(box.y + box.height * 0.48);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 310, y }] });
  for (const x of [265, 220, 170, 120]) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] });
    await m.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await waitPage(m, 20);
  await jump(m, 18);
  await openSettings(m);
  await m.locator("#actual-size").tap();
  await closeSettings(m);
  await m.waitForFunction(() => !document.querySelector("#pdf-stage").classList.contains("navigation-pending"));
  const zoom = await m.locator("#pdf-stage").evaluate(el => ({ w: el.clientWidth, sw: el.scrollWidth, h: el.clientHeight, sh: el.scrollHeight }));
  assert.ok(zoom.sw > zoom.w || zoom.sh > zoom.h, "mobile zoomed PDF can pan");
  await m.screenshot({ path: evidence + "/mobile-zoom.png" });
  await m.setViewportSize({ width: 844, height: 390 });
  await m.waitForTimeout(900);
  assert.equal(new URL(m.url()).searchParams.get("page"), "18");
  metrics.mobile = { swipe: true, zoom, metricsMobile };
  await mobile.close();

  const { page: editionsPage, context: editionContext } = await session({ viewport: { width: 1250, height: 800 } });
  await editionsPage.addInitScript(() => {
    if (!localStorage.getItem("ai-native-reader")) {
      localStorage.setItem("ai-native-reader", JSON.stringify({ lastPage: 32, bookmarks: [{ page: 32, title: "旧书签" }], turnStyle: "none" }));
    }
  });
  await editionsPage.goto(host + "/reader.html");
  await editionsPage.locator("#loading-panel").waitFor({ state: "hidden" });
  await waitPage(editionsPage, 32);
  assert.equal(await editionsPage.locator("#bookmark-button").getAttribute("aria-pressed"), "true");
  if (await editionsPage.locator('#edition-select option[value="0.3"]').count() &&
      await editionsPage.locator('#edition-select option[value="0.2"]').count()) {
    await outline(editionsPage);
    await editionsPage.locator("#edition-select").selectOption("0.2");
    await editionsPage.locator("#loading-panel").waitFor({ state: "hidden" });
    await waitPage(editionsPage, 32);
    assert.match(await editionsPage.locator(".download-link").getAttribute("href"), /archive\/v0.2\//);
    await editionsPage.locator("#bookmark-button").click();
    await jump(editionsPage, 8);
    await outline(editionsPage);
    await editionsPage.locator("#edition-select").selectOption("0.3");
    await editionsPage.locator("#loading-panel").waitFor({ state: "hidden" });
    await waitPage(editionsPage, 32);
    assert.equal(await editionsPage.locator("#bookmark-button").getAttribute("aria-pressed"), "true");
    metrics.editionIsolation = true;
  }
  await editionContext.close();
  const sorted = [...sample].sort((a,b)=>a-b);
  metrics.adjacentNavigationMs = { samples: sample.map(n=>Math.round(n)), median: Math.round(sorted[Math.floor(sample.length/2)]), max: Math.round(sorted.at(-1)) };
  assert.deepEqual(failures, []);
  console.log(JSON.stringify(metrics, null, 2));
} finally { await browser.close(); }
