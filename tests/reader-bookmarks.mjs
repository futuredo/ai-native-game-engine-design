// Run against a local static server containing both book editions.
// BOOK_READER_TEST_URL=http://127.0.0.1:4183 PLAYWRIGHT_MODULE=... CHROME_PATH=... node tests/reader-bookmarks.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const host = process.env.BOOK_READER_TEST_URL || "http://127.0.0.1:4183";
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
});
const errors = [];

async function waitPage(page, number) {
  await page.locator("#loading-panel").waitFor({ state: "hidden", timeout: 30000 });
  await page.waitForFunction(n => new URL(location.href).searchParams.get("page") === String(n) &&
    document.querySelector(".leaf.front:not([hidden])")?.dataset.page === String(n) &&
    !document.querySelector("#pdf-stage").classList.contains("navigation-pending"), number);
}
async function open(context, number, edition = "0.3") {
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${host}/reader.html?edition=${edition}&page=${number}`);
  await waitPage(page, number);
  return page;
}
async function jump(page, number) {
  await page.locator("#jump-page").fill(String(number));
  await page.locator("#page-jump button").click();
  await waitPage(page, number);
}
const marks = (page, edition = "0.3") => page.evaluate(e =>
  JSON.parse(localStorage.getItem(`ai-native-reader:${e}`) || "{}").bookmarks?.map(item => item.page).sort((a, b) => a - b), edition);
async function expectButton(page, marked) {
  await page.waitForFunction(value =>
    document.querySelector("#bookmark-button").getAttribute("aria-pressed") === String(value), marked);
}
async function showBookmarks(page) {
  if (!(await page.locator("body").evaluate(node => node.classList.contains("sidebar-open")))) {
    await page.locator("#menu-button").click();
  }
  await page.locator('[data-sidebar-tab="bookmarks"]').click();
}

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  await context.addInitScript(() => {
    localStorage.setItem("reader-hint", "1");
    if (!localStorage.getItem("ai-native-reader")) {
      localStorage.setItem("ai-native-reader", JSON.stringify({
        lastPage: 32, bookmarks: [{ page: 32, title: "旧书签" }], turnStyle: "none",
      }));
    }
  });

  const a = await open(context, 18);
  const b = await open(context, 157);
  const old = await open(context, 40, "0.2");
  assert.deepEqual(await marks(a), [32]);

  await b.locator("#bookmark-button").click();
  await jump(a, 19);
  assert.deepEqual(await marks(a), [32, 157], "turning pages preserves bookmarks from another tab");
  await showBookmarks(a);
  await a.locator('[aria-label="删除书签：第 157 页"]').waitFor({ state: "visible" });
  await a.locator("#close-sidebar").click();

  await a.locator("#bookmark-button").click();
  assert.deepEqual(await marks(b), [19, 32, 157]);

  await showBookmarks(b);
  await b.locator('[aria-label="删除书签：第 32 页"]').click();
  await b.locator("#close-sidebar").click();
  await jump(a, 32);
  await expectButton(a, false);
  assert.deepEqual(await marks(a), [19, 157], "deleted bookmarks do not reappear");

  await b.locator("#bookmark-button").click();
  await jump(a, 157);
  await expectButton(a, false);
  await b.locator("#bookmark-button").click();
  await expectButton(a, true);
  assert.equal(new URL(a.url()).searchParams.get("page"), "157", "other tabs keep their own reading page");

  await old.locator("#bookmark-button").click();
  assert.deepEqual(await marks(old, "0.2"), [32, 40]);
  assert.deepEqual(await marks(a), [19, 157], "archived edition remains independent");

  // A temporary write failure must retain the local change for the next successful save.
  await jump(a, 60);
  await a.evaluate(() => {
    const original = Storage.prototype.setItem;
    window.restoreStorage = () => { Storage.prototype.setItem = original; };
    Storage.prototype.setItem = function () { throw new DOMException("Quota exceeded", "QuotaExceededError"); };
  });
  await a.locator("#bookmark-button").click();
  await expectButton(a, true);
  await b.locator("#bookmark-button").click();
  await a.evaluate(() => window.restoreStorage());
  await jump(a, 61);
  assert.deepEqual(await marks(a), [19, 60]);
  await context.close();

  const blocked = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  await blocked.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() { throw new DOMException("Blocked", "SecurityError"); },
    });
  });
  const c = await open(blocked, 12);
  await c.locator("#bookmark-button").click();
  await jump(c, 13);
  await jump(c, 12);
  await expectButton(c, true);
  await blocked.close();

  assert.deepEqual(errors, []);
  console.log("Bookmark regression checks passed.");
} finally {
  await browser.close();
}
