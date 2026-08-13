import * as pdfjsLib from "./vendor/pdf.min.mjs";
import { BOOK, ALL_SECTIONS } from "./book-data.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.mjs", import.meta.url).href;

const STORAGE_KEY = "ai-native-reader";
const THEME_COLORS = { paper: "#d6cfc2", parchment: "#c4a97a", night: "#101318" };
const THEMES = ["paper", "parchment", "night"];
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const prefs = loadPrefs();
const initialTheme = THEMES.includes(prefs.theme)
  ? prefs.theme
  : (matchMedia("(prefers-color-scheme: dark)").matches ? "night" : "paper");

const state = {
  pdf: null,
  currentPage: clampPage(Number(new URLSearchParams(location.search).get("page")) || 1),
  scale: 1,
  baseViewport: null,
  rendered: new Map(),
  rendering: new Set(),
  visible: new Set(),
  fitMode: prefs.fitMode ?? "page",
  viewMode: prefs.viewMode === "scroll" ? "scroll" : "page",
  theme: initialTheme,
  turning: false,
  chromeHidden: false,
  sidebarOpen: false,
  hoveringChrome: false,
  pagesBuilt: false,
};

const els = {
  stage: document.querySelector("#pdf-stage"),
  pages: document.querySelector("#pages"),
  loading: document.querySelector("#loading-panel"),
  outline: document.querySelector("#sidebar-outline"),
  menu: document.querySelector("#menu-button"),
  closeSidebar: document.querySelector("#close-sidebar"),
  backdrop: document.querySelector("#sidebar-backdrop"),
  previousChapter: document.querySelector("#previous-chapter"),
  nextChapter: document.querySelector("#next-chapter"),
  pageLabel: document.querySelector("#page-label"),
  mobilePageLabel: document.querySelector("#mobile-page-label"),
  sectionLabel: document.querySelector("#section-label"),
  progressBar: document.querySelector("#progress-bar"),
  quietProgress: document.querySelector("#quiet-progress-bar"),
  progressLabel: document.querySelector("#progress-label"),
  progressTrack: document.querySelector("#progress-track"),
  zoomLabel: document.querySelector("#zoom-label"),
  zoomIn: document.querySelector("#zoom-in"),
  zoomOut: document.querySelector("#zoom-out"),
  fitPage: document.querySelector("#fit-page"),
  fitWidth: document.querySelector("#fit-width"),
  actualSize: document.querySelector("#actual-size"),
  fullscreen: document.querySelector("#fullscreen"),
  mobilePrevious: document.querySelector("#mobile-previous"),
  mobileNext: document.querySelector("#mobile-next"),
  edgePrev: document.querySelector("#edge-prev"),
  edgeNext: document.querySelector("#edge-next"),
  bookRoom: document.querySelector("#book-room"),
  bookStage: document.querySelector("#book-stage"),
  front: document.querySelector("#leaf-front"),
  back: document.querySelector("#leaf-back"),
  hint: document.querySelector("#read-hint"),
  live: document.querySelector("#page-live"),
  themeMeta: document.querySelector('meta[name="theme-color"]'),
  error: document.querySelector("#error-toast"),
};

let pageObserver;
let resizeTimer;
let scrollTimer;
let hideTimer;
let wheelAcc = 0;
let wheelLock = false;
let ignoreClick = false;
let gesture = null;

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
  } catch {
    return {};
  }
}

function savePrefs() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    theme: state.theme,
    viewMode: state.viewMode,
    fitMode: state.fitMode,
  }));
}

function clampPage(page) {
  return Math.min(BOOK.pages, Math.max(1, Number(page) || 1));
}

function isMobile() {
  return matchMedia("(max-width: 760px)").matches;
}

function createOutlineLink(item, className = "") {
  const anchor = document.createElement("a");
  anchor.href = `?page=${item.page}`;
  anchor.className = `outline-link ${className}`.trim();
  anchor.dataset.page = item.page;
  anchor.textContent = item.title;
  anchor.addEventListener("click", (event) => {
    event.preventDefault();
    goToPage(item.page, { pushHistory: true, animate: false });
    closeSidebar();
  });
  return anchor;
}

function buildOutline() {
  const prelim = document.createElement("div");
  prelim.className = "outline-prelim";
  BOOK.prelim.forEach((item) => prelim.append(createOutlineLink(item)));
  els.outline.append(prelim);

  BOOK.parts.forEach((part) => {
    const group = document.createElement("section");
    group.className = "outline-part";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "outline-part-title";
    button.textContent = part.title;
    button.addEventListener("click", () => group.classList.toggle("collapsed"));
    const chapters = document.createElement("div");
    chapters.className = "outline-chapters";
    chapters.append(createOutlineLink({ title: "本部分扉页", page: part.page }, "part-page-link"));
    part.chapters.forEach((chapter) => chapters.append(createOutlineLink(chapter)));
    group.append(button, chapters);
    els.outline.append(group);
  });

  const appendix = document.createElement("section");
  appendix.className = "outline-part";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "outline-part-title";
  button.textContent = "附录与版本说明";
  button.addEventListener("click", () => appendix.classList.toggle("collapsed"));
  const links = document.createElement("div");
  links.className = "outline-chapters";
  BOOK.appendices.forEach((item) => links.append(createOutlineLink(item)));
  appendix.append(button, links);
  els.outline.append(appendix);
}

function currentSectionIndex(page = state.currentPage) {
  let index = 0;
  for (let i = 0; i < ALL_SECTIONS.length; i += 1) {
    if (ALL_SECTIONS[i].page <= page) index = i;
    else break;
  }
  return index;
}

function updateChapterNavigation() {
  const index = currentSectionIndex();
  els.previousChapter.disabled = index <= 0;
  els.nextChapter.disabled = index >= ALL_SECTIONS.length - 1;
  els.previousChapter.title = index > 0 ? ALL_SECTIONS[index - 1].title : "已经是第一节";
  els.nextChapter.title = index < ALL_SECTIONS.length - 1 ? ALL_SECTIONS[index + 1].title : "已经是最后一节";

  document.querySelectorAll(".outline-link.active").forEach((item) => item.classList.remove("active"));
  const active = document.querySelector(`.outline-link[data-page="${ALL_SECTIONS[index].page}"]`);
  if (active) {
    active.classList.add("active");
    active.closest(".outline-part")?.classList.remove("collapsed");
  }
}

function updateStatus() {
  const percent = Math.max(1, Math.round((state.currentPage / BOOK.pages) * 100));
  const section = ALL_SECTIONS[currentSectionIndex()].title;
  els.pageLabel.textContent = `第 ${state.currentPage} / ${BOOK.pages} 页`;
  els.mobilePageLabel.textContent = `${state.currentPage} / ${BOOK.pages}`;
  els.sectionLabel.textContent = section;
  els.progressLabel.textContent = `${percent}%`;
  els.progressBar.style.width = `${percent}%`;
  els.quietProgress.style.width = `${percent}%`;
  els.progressTrack.setAttribute("aria-valuenow", String(state.currentPage));
  els.mobilePrevious.disabled = state.currentPage <= 1;
  els.mobileNext.disabled = state.currentPage >= BOOK.pages;
  els.edgePrev.disabled = state.currentPage <= 1;
  els.edgeNext.disabled = state.currentPage >= BOOK.pages;
  els.live.textContent = `第 ${state.currentPage} 页，${section}`;
  updateChapterNavigation();
}

function commitPage(page, pushHistory) {
  state.currentPage = page;
  updateStatus();
  const url = new URL(location.href);
  url.searchParams.set("page", page);
  history[pushHistory ? "pushState" : "replaceState"]({}, "", url);
}

function pageElement(pageNumber) {
  return els.pages.querySelector(`.pdf-page[data-page="${pageNumber}"]`);
}

function measureScale(fitMode = state.fitMode) {
  if (!state.baseViewport) return 1;
  const mobile = isMobile();
  const padX = mobile ? 28 : 112;
  const padY = mobile ? 40 : 72;
  const availW = Math.max(220, els.stage.clientWidth - padX);
  const availH = Math.max(220, els.stage.clientHeight - padY);
  const fitWidth = availW / state.baseViewport.width;
  const fitHeight = availH / state.baseViewport.height;
  if (fitMode === "page") return Math.min(2.15, fitWidth, fitHeight);
  if (fitMode === "width") return Math.min(state.viewMode === "scroll" ? 1.45 : 2.15, fitWidth);
  return 1;
}

function applyPageBox(element, width, height) {
  element.style.width = `${width}px`;
  element.style.height = `${height}px`;
}

function sizeLeaves() {
  if (!state.baseViewport) return;
  const width = state.baseViewport.width * state.scale;
  const height = state.baseViewport.height * state.scale;
  els.bookStage.style.width = `${width}px`;
  els.bookStage.style.height = `${height}px`;
  document.querySelectorAll(".pages .pdf-page").forEach((element) => applyPageBox(element, width, height));
  els.zoomLabel.textContent = `${Math.round(state.scale * 100)}%`;
}

function updateFitButtons() {
  const nearActual = Math.abs(state.scale - 1) < 0.02 && state.fitMode === "actual";
  els.fitPage.classList.toggle("active", state.fitMode === "page");
  els.fitWidth.classList.toggle("active", state.fitMode === "width");
  els.actualSize.classList.toggle("active", nearActual || state.fitMode === "actual");
}

async function setScale(scale, fitMode = "actual") {
  state.fitMode = fitMode;
  state.scale = Math.min(2.4, Math.max(0.45, scale));
  updateFitButtons();
  sizeLeaves();
  state.rendered.clear();
  if (state.viewMode === "page") {
    els.front.replaceChildren();
    els.back.replaceChildren();
    delete els.front.dataset.rendered;
    delete els.back.dataset.rendered;
    els.front.classList.add("loading");
    await renderInto(els.front, state.currentPage);
    prefetchAround(state.currentPage);
  } else {
    document.querySelectorAll(".pages .pdf-page").forEach((element) => {
      element.replaceChildren();
      element.classList.add("loading");
    });
    [...state.visible].forEach(renderScrollPage);
  }
  savePrefs();
}

async function paintPage(pageNumber) {
  const page = await state.pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale: state.scale });
  const outputScale = Math.min(2, window.devicePixelRatio || 1);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { alpha: false });
  canvas.width = Math.floor(viewport.width * outputScale);
  canvas.height = Math.floor(viewport.height * outputScale);
  canvas.style.width = `${viewport.width}px`;
  canvas.style.height = `${viewport.height}px`;
  const transform = outputScale === 1 ? null : [outputScale, 0, 0, outputScale, 0, 0];
  await page.render({ canvasContext: context, viewport, transform }).promise;

  const textLayer = document.createElement("div");
  textLayer.className = "textLayer";
  try {
    const textContent = await page.getTextContent();
    const layer = new pdfjsLib.TextLayer({ textContentSource: textContent, container: textLayer, viewport });
    await layer.render();
  } catch (textError) {
    console.warn("Text layer unavailable", textError);
  }
  return { canvas, textLayer, key: `${pageNumber}@${state.scale.toFixed(3)}` };
}

async function renderInto(element, pageNumber) {
  if (!state.pdf) return;
  const key = `${pageNumber}@${state.scale.toFixed(3)}`;
  if (element.dataset.rendered === key) return;
  element.classList.add("loading");
  element.dataset.page = String(pageNumber);
  element.setAttribute("aria-label", `第 ${pageNumber} 页`);
  try {
    const painted = await paintPage(pageNumber);
    if (`${pageNumber}@${state.scale.toFixed(3)}` !== key) return;
    element.replaceChildren(painted.canvas, painted.textLayer);
    element.dataset.rendered = painted.key;
    element.classList.remove("loading");
  } catch (error) {
    showError(`第 ${pageNumber} 页渲染失败，请刷新重试。`);
    console.error(error);
  }
}

async function renderScrollPage(pageNumber) {
  if (!state.pdf || state.rendering.has(pageNumber)) return;
  const key = `${pageNumber}@${state.scale.toFixed(3)}`;
  if (state.rendered.get(pageNumber) === key) return;
  const element = pageElement(pageNumber);
  if (!element) return;
  state.rendering.add(pageNumber);
  try {
    const painted = await paintPage(pageNumber);
    if (`${pageNumber}@${state.scale.toFixed(3)}` !== key) return;
    element.replaceChildren(painted.canvas, painted.textLayer);
    element.classList.remove("loading");
    state.rendered.set(pageNumber, key);
  } catch (error) {
    showError(`第 ${pageNumber} 页渲染失败，请刷新重试。`);
    console.error(error);
  } finally {
    state.rendering.delete(pageNumber);
  }
}

function prefetchAround(pageNumber) {
  [pageNumber - 1, pageNumber + 1, pageNumber + 2].forEach((page) => {
    if (page >= 1 && page <= BOOK.pages) state.pdf.getPage(page).catch(() => {});
  });
}

function observePages() {
  pageObserver?.disconnect();
  if (state.viewMode !== "scroll") return;
  pageObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      const page = Number(entry.target.dataset.page);
      if (entry.isIntersecting) {
        state.visible.add(page);
        renderScrollPage(page);
      } else {
        state.visible.delete(page);
      }
    });
  }, { root: els.stage, rootMargin: "120% 0px", threshold: 0.01 });
  document.querySelectorAll(".pages .pdf-page").forEach((page) => pageObserver.observe(page));
}

function createPagePlaceholders() {
  if (state.pagesBuilt) return;
  const fragment = document.createDocumentFragment();
  for (let page = 1; page <= state.pdf.numPages; page += 1) {
    const element = document.createElement("article");
    element.className = "pdf-page loading";
    element.dataset.page = page;
    element.setAttribute("aria-label", `第 ${page} 页`);
    fragment.append(element);
  }
  els.pages.append(fragment);
  state.pagesBuilt = true;
  sizeLeaves();
  observePages();
}

function waitForAnimation(element) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      element.removeEventListener("animationend", finish);
      resolve();
    };
    element.addEventListener("animationend", finish);
    setTimeout(finish, 700);
  });
}

function swapLeaves() {
  const previous = els.front;
  els.front = els.back;
  els.back = previous;
  els.front.className = "leaf front pdf-page";
  els.front.hidden = false;
  els.back.className = "leaf back pdf-page";
  els.back.hidden = true;
  els.back.replaceChildren();
  delete els.back.dataset.rendered;
}

function nudge(direction) {
  els.bookStage.classList.remove("nudge-next", "nudge-prev");
  void els.bookStage.offsetWidth;
  els.bookStage.classList.add(direction > 0 ? "nudge-next" : "nudge-prev");
}

async function showPageImmediate(page) {
  await renderInto(els.front, page);
  els.front.className = "leaf front pdf-page";
  els.front.hidden = false;
  els.back.hidden = true;
  els.back.className = "leaf back pdf-page";
  prefetchAround(page);
}

async function turnBy(delta, pushHistory = false) {
  const target = clampPage(state.currentPage + delta);
  if (target === state.currentPage) {
    if (state.viewMode === "page") nudge(delta || 1);
    return;
  }
  await goToPage(target, { pushHistory, animate: Math.abs(delta) === 1 });
}

async function goToPage(page, { pushHistory = false, animate = true } = {}) {
  const target = clampPage(page);
  if (!state.pdf) {
    state.currentPage = target;
    updateStatus();
    return;
  }

  if (state.viewMode === "scroll") {
    const element = pageElement(target);
    if (!element) return;
    element.scrollIntoView({ block: "start", behavior: pushHistory ? "smooth" : "instant" });
    commitPage(target, pushHistory);
    return;
  }

  if (state.turning) return;
  const distance = target - state.currentPage;
  const shouldAnimate = animate && !reduceMotion && Math.abs(distance) === 1 && document.body.classList.contains("is-ready");

  if (!shouldAnimate) {
    state.turning = true;
    try {
      await showPageImmediate(target);
      commitPage(target, pushHistory);
    } finally {
      state.turning = false;
    }
    return;
  }

  state.turning = true;
  try {
    await renderInto(els.back, target);
    els.back.hidden = false;
    els.front.classList.add("under");
    els.back.classList.add(distance > 0 ? "enter-from-right" : "enter-from-left");
    await waitForAnimation(els.back);
    swapLeaves();
    commitPage(target, pushHistory);
    prefetchAround(target);
  } catch (error) {
    console.error(error);
    await showPageImmediate(target);
    commitPage(target, pushHistory);
  } finally {
    state.turning = false;
  }
}

function updateCurrentPageFromScroll() {
  if (state.viewMode !== "scroll") return;
  const stageRect = els.stage.getBoundingClientRect();
  const probe = stageRect.top + Math.min(160, stageRect.height * 0.25);
  let closest = state.currentPage;
  let distance = Infinity;
  document.querySelectorAll(".pages .pdf-page").forEach((element) => {
    const rect = element.getBoundingClientRect();
    const value = Math.abs(rect.top - probe);
    if (value < distance) {
      distance = value;
      closest = Number(element.dataset.page);
    }
  });
  if (closest !== state.currentPage) commitPage(closest, false);
}

function setTheme(theme) {
  state.theme = THEMES.includes(theme) ? theme : "paper";
  document.body.dataset.theme = state.theme;
  if (els.themeMeta) els.themeMeta.content = THEME_COLORS[state.theme];
  document.querySelectorAll("[data-theme]").forEach((node) => {
    if (node === document.body) return;
    node.classList.toggle("active", node.dataset.theme === state.theme);
  });
  savePrefs();
}

function cycleTheme() {
  setTheme(THEMES[(THEMES.indexOf(state.theme) + 1) % THEMES.length]);
}

async function setViewMode(mode) {
  const next = mode === "scroll" ? "scroll" : "page";
  if (next === state.viewMode && document.body.dataset.view === next) {
    document.querySelectorAll("[data-view]").forEach((node) => {
      if (node === document.body) return;
      node.classList.toggle("active", node.dataset.view === next);
    });
    return;
  }
  state.viewMode = next;
  document.body.dataset.view = next;
  document.querySelectorAll("[data-view]").forEach((node) => {
    if (node === document.body) return;
    node.classList.toggle("active", node.dataset.view === next);
  });
  els.pages.hidden = next === "page";
  if (next === "scroll") {
    createPagePlaceholders();
    state.fitMode = state.fitMode === "actual" ? "actual" : "width";
    await setScale(state.fitMode === "actual" ? 1 : measureScale(), state.fitMode);
    requestAnimationFrame(() => goToPage(state.currentPage, { animate: false }));
  } else {
    pageObserver?.disconnect();
    state.fitMode = state.fitMode === "actual" ? "actual" : "page";
    await setScale(state.fitMode === "actual" ? 1 : measureScale(), state.fitMode);
  }
  if (isMobile()) closeSidebar();
  savePrefs();
}

function showChrome() {
  state.chromeHidden = false;
  document.body.classList.remove("chrome-hidden");
  scheduleHideChrome();
}

function hideChrome() {
  if (state.sidebarOpen || state.hoveringChrome || !els.hint.hidden) return;
  state.chromeHidden = true;
  document.body.classList.add("chrome-hidden");
}

function scheduleHideChrome() {
  clearTimeout(hideTimer);
  hideTimer = setTimeout(hideChrome, isMobile() ? 3200 : 2200);
}

function toggleChrome() {
  if (state.chromeHidden) showChrome();
  else hideChrome();
}

function closeSidebar() {
  state.sidebarOpen = false;
  document.body.classList.remove("sidebar-open");
  els.backdrop.hidden = true;
  els.menu.setAttribute("aria-expanded", "false");
  scheduleHideChrome();
}

function openSidebar() {
  state.sidebarOpen = true;
  state.chromeHidden = false;
  document.body.classList.add("sidebar-open");
  document.body.classList.remove("chrome-hidden");
  els.backdrop.hidden = false;
  els.menu.setAttribute("aria-expanded", "true");
}

function toggleSidebar() {
  if (state.sidebarOpen) closeSidebar();
  else openSidebar();
}

function showError(message) {
  els.error.textContent = message;
  els.error.hidden = false;
  setTimeout(() => { els.error.hidden = true; }, 7000);
}

function dismissHint() {
  if (els.hint.hidden) return;
  els.hint.classList.add("fade");
  localStorage.setItem("reader-hint", "1");
  setTimeout(() => {
    els.hint.hidden = true;
    scheduleHideChrome();
  }, 360);
}

function maybeShowHint() {
  if (localStorage.getItem("reader-hint") === "1") {
    scheduleHideChrome();
    return;
  }
  els.hint.hidden = false;
  setTimeout(dismissHint, 4600);
}

function consumeIgnoredClick() {
  if (!ignoreClick) return false;
  ignoreClick = false;
  return true;
}

function handleStageTap(clientX) {
  if (state.viewMode !== "page") return;
  const rect = els.bookStage.getBoundingClientRect();
  const ratio = (clientX - rect.left) / Math.max(1, rect.width);
  if (ratio < 0.28) turnBy(-1);
  else if (ratio > 0.72) turnBy(1);
  else toggleChrome();
}

function bindGestures() {
  els.bookRoom.addEventListener("pointerdown", (event) => {
    if (event.target.closest("a")) return;
    gesture = { x: event.clientX, y: event.clientY, t: Date.now() };
  });
  els.bookRoom.addEventListener("pointerup", (event) => {
    if (!gesture) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    const dt = Date.now() - gesture.t;
    gesture = null;
    if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.15 && dt < 800) {
      ignoreClick = true;
      turnBy(dx < 0 ? 1 : -1);
    }
  });
  els.bookRoom.addEventListener("pointercancel", () => { gesture = null; });

  els.bookStage.addEventListener("click", (event) => {
    if (ignoreClick) {
      ignoreClick = false;
      return;
    }
    if (window.getSelection()?.toString()) return;
    handleStageTap(event.clientX);
  });

  els.stage.addEventListener("wheel", (event) => {
    if (state.viewMode !== "page") return;
    const overflowing = els.stage.scrollHeight > els.stage.clientHeight + 4;
    if (overflowing) {
      const atTop = els.stage.scrollTop <= 0;
      const atBottom = els.stage.scrollTop + els.stage.clientHeight >= els.stage.scrollHeight - 2;
      if ((event.deltaY < 0 && !atTop) || (event.deltaY > 0 && !atBottom)) return;
    }
    event.preventDefault();
    if (state.turning || wheelLock) return;
    wheelAcc += event.deltaY + event.deltaX;
    if (Math.abs(wheelAcc) < 42) return;
    const direction = Math.sign(wheelAcc);
    wheelAcc = 0;
    wheelLock = true;
    turnBy(direction).finally(() => {
      setTimeout(() => { wheelLock = false; }, 160);
    });
  }, { passive: false });
}

function bindControls() {
  els.menu.addEventListener("click", toggleSidebar);
  els.closeSidebar.addEventListener("click", closeSidebar);
  els.backdrop.addEventListener("click", closeSidebar);
  els.previousChapter.addEventListener("click", () => goToPage(ALL_SECTIONS[currentSectionIndex() - 1]?.page, { pushHistory: true, animate: false }));
  els.nextChapter.addEventListener("click", () => goToPage(ALL_SECTIONS[currentSectionIndex() + 1]?.page, { pushHistory: true, animate: false }));
  els.zoomIn.addEventListener("click", () => setScale(state.scale + 0.12));
  els.zoomOut.addEventListener("click", () => setScale(state.scale - 0.12));
  els.fitPage.addEventListener("click", () => setScale(measureScale("page"), "page"));
  els.fitWidth.addEventListener("click", () => setScale(measureScale("width"), "width"));
  els.actualSize.addEventListener("click", () => setScale(1, "actual"));
  els.mobilePrevious.addEventListener("click", () => { if (consumeIgnoredClick()) return; turnBy(-1, true); });
  els.mobileNext.addEventListener("click", () => { if (consumeIgnoredClick()) return; turnBy(1, true); });
  els.edgePrev.addEventListener("click", () => { if (consumeIgnoredClick()) return; turnBy(-1); });
  els.edgeNext.addEventListener("click", () => { if (consumeIgnoredClick()) return; turnBy(1); });
  els.hint.addEventListener("click", dismissHint);
  els.fullscreen.addEventListener("click", async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      showError("当前浏览器不支持全屏阅读。");
    }
  });

  document.querySelectorAll("[data-theme]").forEach((node) => {
    if (node === document.body) return;
    node.addEventListener("click", () => setTheme(node.dataset.theme));
  });
  document.querySelectorAll("[data-view]").forEach((node) => {
    if (node === document.body) return;
    node.addEventListener("click", () => setViewMode(node.dataset.view));
  });

  els.progressTrack.addEventListener("click", (event) => {
    const ratio = event.offsetX / Math.max(1, els.progressTrack.clientWidth);
    goToPage(Math.round(ratio * (BOOK.pages - 1)) + 1, { pushHistory: true, animate: false });
  });

  els.stage.addEventListener("scroll", () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(updateCurrentPageFromScroll, 80);
  }, { passive: true });

  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state.fitMode === "page" || state.fitMode === "width") {
        setScale(measureScale(), state.fitMode);
      }
    }, 180);
  });

  window.addEventListener("popstate", () => {
    goToPage(new URLSearchParams(location.search).get("page"), { animate: false });
  });

  document.addEventListener("mousemove", (event) => {
    const y = event.clientY;
    const x = event.clientX;
    state.hoveringChrome = y < 70 || y > window.innerHeight - 92 || x < 18 || x > window.innerWidth - 18 || Boolean(event.target.closest(".reader-chrome"));
    if (state.hoveringChrome) showChrome();
    else scheduleHideChrome();
  });

  document.addEventListener("keydown", (event) => {
    if (event.target.closest("input, textarea, select")) return;
    const key = event.key;
    if (["ArrowRight", "ArrowLeft", " ", "PageDown", "PageUp", "Home", "End"].includes(key)) event.preventDefault();
    if (key === "ArrowRight" || key === "PageDown" || key === " ") turnBy(1, true);
    if (key === "ArrowLeft" || key === "PageUp") turnBy(-1, true);
    if (key.toLowerCase() === "j") turnBy(1, true);
    if (key.toLowerCase() === "k") turnBy(-1, true);
    if (key === "]") goToPage(ALL_SECTIONS[currentSectionIndex() + 1]?.page, { pushHistory: true, animate: false });
    if (key === "[") goToPage(ALL_SECTIONS[currentSectionIndex() - 1]?.page, { pushHistory: true, animate: false });
    if (key === "Home") goToPage(1, { pushHistory: true, animate: false });
    if (key === "End") goToPage(BOOK.pages, { pushHistory: true, animate: false });
    if (key.toLowerCase() === "t") cycleTheme();
    if (key.toLowerCase() === "f") els.fullscreen.click();
    if (key === "Escape") {
      if (state.sidebarOpen) closeSidebar();
      else showChrome();
    }
  });

  bindGestures();
}

async function init() {
  setTheme(state.theme);
  document.body.dataset.view = state.viewMode;
  document.querySelectorAll("[data-view]").forEach((node) => {
    if (node === document.body) return;
    node.classList.toggle("active", node.dataset.view === state.viewMode);
  });
  buildOutline();
  bindControls();
  updateStatus();
  try {
    const loadingTask = pdfjsLib.getDocument({ url: BOOK.pdf });
    state.pdf = await loadingTask.promise;
    const firstPage = await state.pdf.getPage(1);
    state.baseViewport = firstPage.getViewport({ scale: 1 });
    if (state.viewMode === "scroll") {
      els.pages.hidden = false;
      createPagePlaceholders();
      state.fitMode = state.fitMode === "actual" ? "actual" : "width";
    } else {
      state.fitMode = state.fitMode === "actual" ? "actual" : "page";
    }
    state.scale = state.fitMode === "actual" ? 1 : measureScale();
    sizeLeaves();
    updateFitButtons();
    if (state.viewMode === "page") await renderInto(els.front, state.currentPage);
    else {
      requestAnimationFrame(() => goToPage(state.currentPage, { animate: false }));
    }
    els.loading.hidden = true;
    document.body.classList.add("is-ready");
    updateStatus();
    prefetchAround(state.currentPage);
    maybeShowHint();
  } catch (error) {
    els.loading.innerHTML = `<strong>无法载入 PDF</strong><small>请确认 book.pdf 与网站文件在同一目录。</small>`;
    showError("PDF 载入失败。请检查部署文件或网络连接。");
    console.error(error);
  }
}

init();
