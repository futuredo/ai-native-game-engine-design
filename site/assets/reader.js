import * as pdfjsLib from "./vendor/pdf.min.mjs";
import * as bookData from "./book-data.js";
import { createPageCurl } from "./page-curl.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.mjs", import.meta.url).href;

const pageParams = new URLSearchParams(location.search);
const editions = bookData.EDITIONS || { [bookData.BOOK.version]: bookData.BOOK };
const BOOK = editions[pageParams.get("edition")] || bookData.BOOK;
const ALL_SECTIONS = [
  ...BOOK.prelim,
  ...BOOK.parts.flatMap(part => [{ title: part.title, page: part.page, isPart: true }, ...part.chapters]),
  ...BOOK.appendices,
].sort((a, b) => a.page - b.page);
let totalPages = BOOK.pages;
const LEGACY_STORAGE_KEY = "ai-native-reader";
const STORAGE_KEY = `${LEGACY_STORAGE_KEY}:${BOOK.version}`;
const THEME_COLORS = {
  paper: "#d6cfc2",
  parchment: "#c4a97a",
  sage: "#c5d1bf",
  night: "#101318",
  ink: "#b7b7b2",
};
const THEMES = ["paper", "parchment", "sage", "night", "ink"];
const TURN_STYLES = ["book", "cover", "fade", "none"];
const MUSIC_PRESETS = [
  { id: "3778678", title: "热歌榜" },
  { id: "19723756", title: "飙升榜" },
  { id: "3779629", title: "新歌榜" },
  { id: "2884035", title: "原创榜" },
  { id: "1978921795", title: "电音榜" },
  { id: "5059661515", title: "民谣榜" },
  { id: "991319590", title: "说唱榜" },
  { id: "71385702", title: "古典榜" },
];
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const prefs = loadPrefs();
const initialTheme = THEMES.includes(prefs.theme)
  ? prefs.theme
  : (matchMedia("(prefers-color-scheme: dark)").matches ? "night" : "paper");
const state = {
  pdf: null,
  currentPage: clampPage(pageParams.get("page") || prefs.lastPage || 1),
  scale: 1,
  requestedPage: clampPage(pageParams.get("page") || prefs.lastPage || 1),
  layoutGeneration: 0,
  baseViewport: null,
  rendered: new Map(),
  painting: new Map(),
  pageCache: new Map(),
  visible: new Set(),
  fitMode: ["page", "width", "actual", "custom"].includes(prefs.fitMode) ? prefs.fitMode : "page",
  viewMode: prefs.viewMode === "scroll" ? "scroll" : "page",
  spread: prefs.spread === true,
  theme: initialTheme,
  brightness: clampRange(prefs.brightness ?? 100, 70, 120),
  warmth: clampRange(prefs.warmth ?? 0, 0, 45),
  turnStyle: initialTurnStyle(prefs),
  turnChosen: Boolean(prefs.turnChosen),
  bookmarks: Array.isArray(prefs.bookmarks) ? prefs.bookmarks : [],
  playlistId: String(prefs.playlistId || ""),
  playlistTitle: prefs.playlistTitle || "",
  playlistList: Boolean(prefs.playlistList),
  turning: false,
  chromeHidden: false,
  sidebarOpen: false,
  settingsOpen: false,
  musicOpen: false,
  hoveringChrome: false,
  pagesBuilt: false,
  focus: false,
  wakeLockOn: Boolean(prefs.wakeLockOn),
  wakeLock: null,
  sleepUntil: 0,
  autoNight: Boolean(prefs.autoNight),
  musicAuto: false,
  playlistHistory: Array.isArray(prefs.playlistHistory) ? prefs.playlistHistory : [],
  sessionStarted: Date.now(),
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
  quietProgressBar: document.querySelector("#quiet-progress-bar"),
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
  left: document.querySelector("#leaf-left"),
  underLeft: document.querySelector("#leaf-under-left"),
  paneLeft: document.querySelector("#pane-left"),
  paneRight: document.querySelector("#pane-right"),
  spine: document.querySelector("#spread-spine"),
  flipSheet: document.querySelector("#flip-sheet"),
  flipInner: document.querySelector("#flip-inner"),
  flipFront: document.querySelector("#flip-front"),
  curlLayer: document.querySelector("#curl-layer"),
  hint: document.querySelector("#read-hint"),
  live: document.querySelector("#page-live"),
  themeMeta: document.querySelector('meta[name="theme-color"]'),
  error: document.querySelector("#error-toast"),
  settings: document.querySelector("#settings-drawer"),
  settingsButton: document.querySelector("#settings-button"),
  closeSettings: document.querySelector("#close-settings"),
  bookmarkButton: document.querySelector("#bookmark-button"),
  bookmarkList: document.querySelector("#bookmark-list"),
  remainLabel: document.querySelector("#remain-label"),
  brightness: document.querySelector("#brightness"),
  warmth: document.querySelector("#warmth"),
  focusMode: document.querySelector("#focus-mode"),
  wakeLockButton: document.querySelector("#wake-lock"),
  quietProgress: document.querySelector("#quiet-progress"),
  musicToggle: document.querySelector("#music-toggle"),
  musicWidget: document.querySelector("#music-widget"),
  closeMusic: document.querySelector("#close-music"),
  musicForm: document.querySelector("#music-form"),
  playlistInput: document.querySelector("#playlist-input"),
  musicPresets: document.querySelector("#music-presets"),
  musicPlayer: document.querySelector("#music-player"),
  togglePlaylist: document.querySelector("#toggle-playlist"),
  sleepLabel: document.querySelector("#sleep-label"),
  radioShuffle: document.querySelector("#radio-shuffle"),
  headerRadio: document.querySelector("#header-radio"),
  radioAgain: document.querySelector("#radio-again"),
  radioCard: document.querySelector("#radio-card"),
  radioPlayer: document.querySelector("#radio-player"),
  radioTitle: document.querySelector("#radio-title"),
  sessionLabel: document.querySelector("#session-label"),
  autoNight: document.querySelector("#auto-night"),
  softToast: document.querySelector("#soft-toast"),
  jumpForm: document.querySelector("#page-jump"),
  jumpInput: document.querySelector("#jump-page"),
  outlineSearch: document.querySelector("#outline-search"),
  editionSelect: document.querySelector("#edition-select"),
  musicRandom: document.querySelector("#music-random"),
  textSearchForm: document.querySelector("#text-search-form"),
  textSearchQuery: document.querySelector("#text-search-query"),
  textSearchStatus: document.querySelector("#text-search-status"),
  textSearchResults: document.querySelector("#text-search-results"),
  navigationNotice: document.querySelector("#navigation-notice"),
  exitFocus: document.querySelector("#exit-focus"),

};

let pageObserver;
let resizeTimer;
let scrollTimer;
let hideTimer;
let lastStageSize = { w: 0, h: 0 };
let wheelAcc = 0;
let wheelLock = false;
let wheelReset;
let navigationPromise;
let pendingNavigation;
let prefetchEpoch = 0;
let scrollPaintEpoch = 0;
let suppressScrollStatus = false;
let scrollResumeTimer;
let noticeTimer;
let searchEpoch = 0;
const searchablePages = new Map();
let ignoreClick = false;
let gesture = null;

function loadPrefs() {
  try {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) || "{}");
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    // v0.3 appends to the first 156 pages verbatim. Migrate existing progress
    // on first visit, then keep latest and archived edition independent.
    const prior = BOOK.version === "0.3"
      ? JSON.parse(localStorage.getItem(`${LEGACY_STORAGE_KEY}:0.2`) || "{}")
      : {};
    if (!["0.2", "0.3"].includes(BOOK.version)) {
      delete legacy.lastPage;
      delete legacy.bookmarks;
    }
    return { ...legacy, ...prior, ...saved };
  } catch {
    return {};
  }
}

// Each tab keeps its own reading position, but bookmarks belong to the edition.
// Merge only this tab's changes into the latest saved bookmarks.
let persistedBookmarks = [...state.bookmarks];

function syncBookmarks() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!saved || !Array.isArray(saved.bookmarks)) return;
    const latest = saved.bookmarks;
    const before = new Set(persistedBookmarks.map(item => item.page));
    const current = new Set(state.bookmarks.map(item => item.page));
    const merged = latest.filter(item => !(before.has(item.page) && !current.has(item.page)));
    const pages = new Set(merged.map(item => item.page));
    for (const item of state.bookmarks) {
      if (!before.has(item.page) && !pages.has(item.page)) {
        merged.push(item);
        pages.add(item.page);
      }
    }
    const changed = JSON.stringify(merged) !== JSON.stringify(state.bookmarks);
    state.bookmarks = merged;
    persistedBookmarks = [...latest];
    if (changed) {
      updateBookmarkButton();
      renderBookmarks();
    }
  } catch { /* Keep in-memory bookmarks when storage is unavailable or invalid. */ }
}

function savePrefs() {
  syncBookmarks();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
    theme: state.theme,
    viewMode: state.viewMode,
    spread: state.spread,
    fitMode: state.fitMode,
    scale: state.scale,
    brightness: state.brightness,
    warmth: state.warmth,
    turnStyle: state.turnStyle,
    turnChosen: state.turnChosen,
    lastPage: state.currentPage,
    bookmarks: state.bookmarks,
    playlistId: state.playlistId,
    playlistTitle: state.playlistTitle,
    playlistList: state.playlistList,
    playlistHistory: state.playlistHistory,
    wakeLockOn: state.wakeLockOn,
    autoNight: state.autoNight,
  }));
    persistedBookmarks = [...state.bookmarks];
  } catch { /* Private browsing/storage quota must not break reading. */ }
}

function initialTurnStyle(saved) {
  if (saved.turnChosen && TURN_STYLES.includes(saved.turnStyle)) return saved.turnStyle;
  if (saved.turnStyle === "fade" || saved.turnStyle === "none") return saved.turnStyle;
  return "none";
}

function clampRange(value, min, max) {
  return Math.min(max, Math.max(min, Number(value) || min));
}

function clampPage(page) {
  return Math.min(totalPages, Math.max(1, Math.round(Number(page)) || 1));
}

function isMobile() {
  return matchMedia("(max-width: 760px)").matches;
}

function createOutlineLink(item, className = "") {
  const anchor = document.createElement("a");
  const url = new URL(location.href);
  url.searchParams.set("page", item.page);
  anchor.href = url.href;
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

  document.querySelectorAll(".outline-link.active").forEach((item) => {
    item.classList.remove("active");
    item.removeAttribute("aria-current");
  });
  const active = document.querySelector(`.outline-link[data-page="${ALL_SECTIONS[index].page}"]`);
  if (active) {
    active.classList.add("active");
    active.setAttribute("aria-current", "page");
    active.closest(".outline-part")?.classList.remove("collapsed");
  }
}

function updateStatus() {
  const percent = Math.max(1, Math.round((state.currentPage / totalPages) * 100));
  const section = ALL_SECTIONS[currentSectionIndex()].title;
  const pair = spreadPair(state.currentPage);
  const pageText = spreadActive() && pair.left && pair.right
    ? `第 ${pair.left}–${pair.right} / ${totalPages} 页`
    : `第 ${state.currentPage} / ${totalPages} 页`;
  els.pageLabel.textContent = pageText;
  els.mobilePageLabel.textContent = spreadActive() && pair.left && pair.right
    ? `${pair.left}–${pair.right} / ${totalPages}`
    : `${state.currentPage} / ${totalPages}`;
  els.sectionLabel.textContent = section;
  els.progressLabel.textContent = `${percent}%`;
  els.progressBar.style.width = `${percent}%`;
  els.quietProgressBar.style.width = `${percent}%`;
  els.progressTrack.setAttribute("aria-valuenow", String(state.currentPage));
  els.quietProgress.setAttribute("aria-valuenow", String(state.currentPage));
  const remain = Math.max(1, Math.round((totalPages - state.currentPage + 1) * 1.6));
  els.remainLabel.textContent = remain >= 60
    ? `大约还要 ${Math.floor(remain / 60)} 小时 ${remain % 60} 分钟`
    : `大约还要 ${remain} 分钟`;
  els.mobilePrevious.disabled = state.currentPage <= 1;
  const atEnd = stepPage(state.currentPage, 1) === state.currentPage;
  els.mobileNext.disabled = atEnd;
  els.edgePrev.disabled = state.currentPage <= 1;
  els.edgeNext.disabled = atEnd;
  if (document.activeElement !== els.jumpInput) els.jumpInput.value = String(state.currentPage);
  els.jumpInput.max = String(totalPages);
  els.progressTrack.setAttribute("aria-valuemax", String(totalPages));
  els.quietProgress.setAttribute("aria-valuemax", String(totalPages));
  els.progressTrack.setAttribute("aria-valuetext", pageText);
  els.quietProgress.setAttribute("aria-valuetext", pageText);
  els.live.textContent = `第 ${state.currentPage} 页，${section}`;
  updateChapterNavigation();
}

function commitPage(page, pushHistory) {
  state.currentPage = page;
  updateStatus();
  updateBookmarkButton();
  savePrefs();
  const url = new URL(location.href);
  url.searchParams.set("page", page);
  if (url.href !== location.href) history[pushHistory ? "pushState" : "replaceState"]({}, "", url);
}

function pageElement(pageNumber) {
  return els.pages.querySelector(`.pdf-page[data-page="${pageNumber}"]`);
}

function spreadActive() {
  return state.spread && state.viewMode === "page" && els.stage.clientWidth >= 700;
}

function spreadPair(page = state.currentPage) {
  const current = clampPage(page);
  if (current <= 1) return { left: null, right: 1 };
  const left = current % 2 === 0 ? current : current - 1;
  const right = left + 1 <= totalPages ? left + 1 : null;
  return { left, right };
}

function nextSpreadPage(page = state.currentPage) {
  if (page <= 1) return Math.min(2, totalPages);
  const { left, right } = spreadPair(page);
  return (right || left) >= totalPages ? page : clampPage((left || page) + 2);
}

function prevSpreadPage(page = state.currentPage) {
  if (page <= 2) return 1;
  const { left } = spreadPair(page);
  return clampPage((left || page) - 2);
}

function stepPage(from, direction) {
  if (!spreadActive()) return clampPage(from + direction);
  return direction > 0 ? nextSpreadPage(from) : prevSpreadPage(from);
}

function measureScale(fitMode = state.fitMode) {
  if (!state.baseViewport) return 1;
  const mobile = isMobile();
  const spread = spreadActive();
  const padX = mobile ? 16 : 88;
  const padY = state.viewMode === "page" ? (mobile ? 146 : 162) : 28;
  const spine = spread ? 14 : 0;
  const pagesWide = spread ? 2 : 1;
  const availW = Math.max(220, els.stage.clientWidth - padX - spine);
  const availH = Math.max(220, els.stage.clientHeight - padY);
  const fitWidth = availW / (state.baseViewport.width * pagesWide);
  const fitHeight = availH / state.baseViewport.height;
  if (fitMode === "page") return Math.min(2.6, fitWidth, fitHeight);
  if (fitMode === "width") return Math.min(state.viewMode === "scroll" ? 1.65 : 2.6, fitWidth);
  return fitMode === "custom" ? state.scale : 1;
}

function applyPageBox(element, width, height) {
  element.style.width = `${width}px`;
  element.style.height = `${height}px`;
}

function sizeLeaves() {
  if (!state.baseViewport) return;
  const width = state.baseViewport.width * state.scale;
  const height = state.baseViewport.height * state.scale;
  const spread = spreadActive();
  els.bookStage.classList.toggle("is-spread", spread);
  document.body.dataset.spread = spread ? "double" : "single";
  els.bookStage.style.width = spread ? `${width * 2 + 14}px` : `${width}px`;
  els.bookStage.style.height = `${height}px`;
  document.querySelectorAll(".spread-pane .leaf, .pages .pdf-page").forEach((element) => applyPageBox(element, width, height));
  els.zoomLabel.textContent = `${Math.round(state.scale * 100)}%`;
  const actualWidth = width * (spread ? 2 : 1) + (spread ? 14 : 0);
  els.bookRoom.classList.toggle("is-wide", actualWidth + (isMobile() ? 16 : 88) > els.stage.clientWidth + 2);
  updateSpreadButtons();
}

function updateFitButtons() {
  const nearActual = Math.abs(state.scale - 1) < 0.02 && state.fitMode === "actual";
  els.fitPage.classList.toggle("active", state.fitMode === "page");
  els.fitWidth.classList.toggle("active", state.fitMode === "width");
  els.actualSize.classList.toggle("active", nearActual || state.fitMode === "actual");
}

// Rendering pipeline: each job captures its viewport and generation, not mutable state.
const MAX_CANVAS_PIXELS = isMobile() ? 3_200_000 : 5_500_000;
const CACHE_LIMIT = isMobile() ? 6 : 10;
const CACHE_BYTES = isMobile() ? 28 * 1024 * 1024 : 60 * 1024 * 1024;

function renderKey(pageNumber) {
  return `${state.layoutGeneration}:${pageNumber}@${state.scale.toFixed(4)}`;
}
function cancelled() {
  return new DOMException("Outdated render", "AbortError");
}
function isCancellation(error) {
  return error?.name === "AbortError" || error?.name === "RenderingCancelledException";
}
function invalidatePaints() {
  state.layoutGeneration += 1;
  prefetchEpoch += 1;
  scrollPaintEpoch += 1;
  for (const job of state.painting.values()) {
    job.cancelled = true;
    job.task?.cancel();
    job.textTask?.cancel?.();
  }
  state.painting.clear();
  state.pageCache.clear();
  state.rendered.clear();
}
function rememberPaint(key, painted) {
  state.pageCache.delete(key);
  state.pageCache.set(key, painted);
  let bytes = [...state.pageCache.values()].reduce((sum, item) => sum + item.bytes, 0);
  while (state.pageCache.size > 1 &&
      (state.pageCache.size > CACHE_LIMIT || bytes > CACHE_BYTES)) {
    const first = state.pageCache.keys().next().value;
    bytes -= state.pageCache.get(first).bytes;
    state.pageCache.delete(first);
  }
}
function stopIrrelevantPaints(keep) {
  for (const job of state.painting.values()) {
    if (!keep.has(job.pageNumber)) {
      job.cancelled = true;
      job.task?.cancel();
      job.textTask?.cancel?.();
    }
  }
}
function paintPage(pageNumber) {
  const key = renderKey(pageNumber);
  const cached = state.pageCache.get(key);
  if (cached) {
    rememberPaint(key, cached);
    return Promise.resolve(cached);
  }
  const existing = state.painting.get(key);
  if (existing && !existing.cancelled) return existing.promise;
  const generation = state.layoutGeneration;
  const scale = state.scale;
  const job = { pageNumber, cancelled: false, task: null, textTask: null };
  const validate = () => {
    if (job.cancelled || generation !== state.layoutGeneration) throw cancelled();
  };
  job.promise = (async () => {
    const page = await state.pdf.getPage(pageNumber);
    validate();
    const viewport = page.getViewport({ scale });
    const outputScale = Math.min(2, window.devicePixelRatio || 1,
      Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height)));
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { alpha: false });
    canvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
    canvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
    // CSS scales the PDF canvas with the page box during a zoom or layout transition.
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.setAttribute("aria-hidden", "true");
    const transform = [outputScale, 0, 0, outputScale, 0, 0];
    job.task = page.render({ canvasContext: context, viewport, transform });
    await job.task.promise;
    validate();
    const textLayer = document.createElement("div");
    textLayer.className = "textLayer";
    textLayer.style.setProperty("--total-scale-factor", String(viewport.scale));
    textLayer.style.setProperty("--scale-factor", String(viewport.scale));
    try {
      const textContent = await page.getTextContent();
      validate();
      job.textTask = new pdfjsLib.TextLayer({ textContentSource: textContent, container: textLayer, viewport });
      await job.textTask.render();
    } catch (textError) {
      if (isCancellation(textError)) throw textError;
      console.warn("Text layer unavailable", textError);
    }
    validate();
    const painted = { canvas, textLayer, key, pageNumber, bytes: canvas.width * canvas.height * 4 };
    rememberPaint(key, painted);
    return painted;
  })().finally(() => {
    if (state.painting.get(key) === job) state.painting.delete(key);
  });
  state.painting.set(key, job);
  return job.promise;
}
function installPaint(element, painted) {
  const former = painted.canvas.parentElement;
  // An artifact can move from a hidden page-mode leaf or old scroll placeholder,
  // but invalidate that former owner's marker before reusing it.
  if (former && former !== element) {
    delete former.dataset.rendered;
    if (former.closest(".pages")) state.rendered.delete(Number(former.dataset.page));
  }
  element.replaceChildren(painted.canvas, painted.textLayer);
  element.dataset.page = String(painted.pageNumber);
  element.dataset.rendered = painted.key;
  element.setAttribute("aria-label", `第 ${painted.pageNumber} 页`);
  element.classList.remove("loading");
}
function displayPages(page, spread = spreadActive()) {
  if (!spread) return [page];
  const pair = spreadPair(page);
  return [pair.left, pair.right].filter(Boolean);
}
function prefetchAround(pageNumber) {
  const epoch = ++prefetchEpoch;
  if (!state.pdf || state.viewMode !== "page") return;
  const neighbors = [...new Set([
    ...displayPages(stepPage(pageNumber, 1)),
    ...displayPages(stepPage(pageNumber, -1)),
    ...displayPages(stepPage(stepPage(pageNumber, 1), 1)),
  ])].filter(page => !displayPages(pageNumber).includes(page));
  // Only one speculative paint at a time. Foreground navigation can cancel it.
  const idle = window.requestIdleCallback || (callback => setTimeout(callback, 80));
  const next = async () => {
    if (epoch !== prefetchEpoch || state.viewMode !== "page" || state.turning) return;
    const page = neighbors.shift();
    if (!page) return;
    try { await paintPage(page); } catch { /* Prefetch never surfaces an error. */ }
    if (neighbors.length) idle(next);
  };
  idle(next);
}
function scrollAnchor() {
  const page = state.currentPage;
  const element = pageElement(page);
  if (!element) return { page, offset: 0 };
  const probe = els.stage.getBoundingClientRect().top + 64;
  const rect = element.getBoundingClientRect();
  return { page, offset: Math.min(1, Math.max(0, (probe - rect.top) / Math.max(1, rect.height))) };
}
function restoreScrollAnchor(anchor) {
  const element = pageElement(anchor.page);
  if (!element) return;
  const stageRect = els.stage.getBoundingClientRect();
  const rect = element.getBoundingClientRect();
  suppressScrollStatus = true;
  clearTimeout(scrollResumeTimer);
  els.stage.scrollTo({ top: Math.max(0, els.stage.scrollTop + rect.top - stageRect.top + rect.height * anchor.offset - 64), behavior: "auto" });
  scrollResumeTimer = setTimeout(() => { suppressScrollStatus = false; }, 120);
}
async function setScale(scale, fitMode = "custom") {
  if (!state.pdf || !state.baseViewport) return;
  const anchor = state.viewMode === "scroll" ? scrollAnchor() : null;
  state.fitMode = fitMode;
  state.scale = Math.min(2.6, Math.max(0.25, scale));
  invalidatePaints();
  updateFitButtons();
  sizeLeaves();
  if (state.viewMode === "page") {
    await goToPage(state.requestedPage, { animate: false, force: true });
  } else {
    document.querySelectorAll(".pages .pdf-page").forEach(element => {
      // Keep a visible old bitmap until the replacement is ready.
      if (element.querySelector("canvas")) element.classList.add("stale-scale");
    });
    restoreScrollAnchor(anchor);
    refreshScrollPaints();
  }
  savePrefs();
}
function clearScrollPage(element) {
  if (!element.querySelector("canvas")) return;
  element.replaceChildren();
  element.classList.remove("stale-scale");
  delete element.dataset.rendered;
  state.rendered.delete(Number(element.dataset.page));
}
async function refreshScrollPaints() {
  if (state.viewMode !== "scroll" || !state.pdf) return;
  const epoch = ++scrollPaintEpoch;
  const stageRect = els.stage.getBoundingClientRect();
  const center = stageRect.top + stageRect.height / 2;
  const pages = [...new Set([...state.visible, state.currentPage])].map(page => {
    const element = pageElement(page);
    const rect = element?.getBoundingClientRect();
    return { page, element, distance: rect ? Math.abs(rect.top + rect.height / 2 - center) : Infinity };
  }).filter(entry => entry.element).sort((a, b) => a.distance - b.distance).slice(0, 6);
  const keep = new Set(pages.map(entry => entry.page));
  stopIrrelevantPaints(keep);
  document.querySelectorAll(".pages .pdf-page[data-rendered]").forEach(element => {
    if (!keep.has(Number(element.dataset.page))) clearScrollPage(element);
  });
  // Two concurrent pages are enough to fill the viewport without flooding PDF.js.
  const fill = async () => {
    while (pages.length && epoch === scrollPaintEpoch && state.viewMode === "scroll") {
      const { element, page } = pages.shift();
      try {
        const painted = await paintPage(page);
        if (epoch !== scrollPaintEpoch || state.viewMode !== "scroll") return;
        installPaint(element, painted);
        element.classList.remove("stale-scale");
        state.rendered.set(page, painted.key);
      } catch (error) {
        if (!isCancellation(error) && epoch === scrollPaintEpoch) {
          showError(`第 ${page} 页渲染失败，请稍后重试。`);
          console.error(error);
        }
      }
    }
  };
  await Promise.all([fill(), fill()]);
}

function clearLeaf(element) {
  if (!element) return;
  element.replaceChildren();
  delete element.dataset.rendered;
  delete element.dataset.page;
  element.hidden = true;
  element.classList.remove("loading");
}

function adoptLeaf(from, to) {
  if (!from?.dataset.page) {
    clearLeaf(to);
    return;
  }
  to.replaceChildren(...from.childNodes);
  to.dataset.page = from.dataset.page;
  to.dataset.rendered = from.dataset.rendered;
  to.setAttribute("aria-label", from.getAttribute("aria-label") || "");
  to.hidden = false;
  to.classList.remove("loading");
  from.replaceChildren();
  delete from.dataset.rendered;
  delete from.dataset.page;
  from.hidden = true;
}

function observePages() {
  pageObserver?.disconnect();
  state.visible.clear();
  if (state.viewMode !== "scroll") return;
  pageObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      const page = Number(entry.target.dataset.page);
      if (entry.isIntersecting) state.visible.add(page);
      else state.visible.delete(page);
    });
    refreshScrollPaints();
  }, { root: els.stage, rootMargin: "60% 0px", threshold: 0.01 });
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

let curlEngine = null;
function pagePointFromEvent(event, pane = els.bookStage) {
  const rect = pane.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top, width: rect.width, height: rect.height };
}

function resetOverlayBox(element) {
  if (!element) return;
  Object.assign(element.style, { left: "0", top: "0", right: "", bottom: "", width: "100%", height: "100%" });
}

function teardownFlip() {
  els.curlLayer.hidden = true;
  els.flipSheet.hidden = true;
  resetOverlayBox(els.curlLayer);
  els.bookStage.classList.remove("is-curling", "flip-next", "flip-prev");
  [els.back, els.underLeft].forEach(clearLeaf);
  for (const element of [els.left, els.front]) {
    element.getAnimations().forEach(animation => animation.cancel());
    element.classList.remove("enter-from-right", "enter-from-left", "enter-fade");
  }
}
function ensureCurl() {
  if (!curlEngine && els.curlLayer) curlEngine = createPageCurl(els.curlLayer);
  return curlEngine;
}
function nudge(direction) {
  if (reduceMotion || state.turnStyle === "none") return;
  els.bookStage.classList.remove("nudge-next", "nudge-prev");
  void els.bookStage.offsetWidth;
  els.bookStage.classList.add(direction > 0 ? "nudge-next" : "nudge-prev");
}

async function showPageImmediate(page, valid = () => true, style = "none", pointer) {
  const generation = state.layoutGeneration;
  const spread = spreadActive();
  const pair = spread ? spreadPair(page) : { left: null, right: page };
  const [left, right] = await Promise.all([
    pair.left ? paintPage(pair.left) : null,
    pair.right ? paintPage(pair.right) : null,
  ]);
  const canInstall = () => valid() && generation === state.layoutGeneration && state.viewMode === "page" && spread === spreadActive();
  if (!canInstall()) return false;
  const direction = Math.sign(page - state.currentPage) || 1;
  // Curl is opt-in, operates on already-painted pages and does not block a burst
  // of inputs from changing the final destination. Without WebGL use a short fade.
  if (style === "book") {
    const turningLeaf = spread && direction < 0 ? els.left : els.front;
    const turningCanvas = turningLeaf.querySelector("canvas");
    const curl = turningCanvas && ensureCurl();
    const under = spread && direction < 0 ? left : right;
    const underLeaf = spread && direction < 0 ? els.underLeft : els.back;
    const reverse = spread && direction > 0 ? left : right;
    if (curl && under && turningCanvas !== under.canvas) {
      try {
        // Under-page is a distinct canvas; on resize only this overlay is discarded.
        installPaint(underLeaf, under);
        underLeaf.hidden = false;
        const pane = spread ? (direction < 0 ? els.paneLeft : els.paneRight) : els.bookStage;
        const paneRect = pane.getBoundingClientRect();
        const stageRect = els.bookStage.getBoundingClientRect();
        els.curlLayer.hidden = false;
        Object.assign(els.curlLayer.style, { left: `${paneRect.left - stageRect.left}px`, top: `${paneRect.top - stageRect.top}px`, right: "auto", bottom: "auto", width: `${paneRect.width}px`, height: `${paneRect.height}px` });
        curl.resize(pane.clientWidth, pane.clientHeight);
        curl.setCorner((pointer?.y ?? paneRect.height) < paneRect.height * 0.42 ? (direction > 0 ? "tr" : "tl") : (direction > 0 ? "br" : "bl"), direction);
        curl.setTextures(turningCanvas, reverse?.canvas);
        const start = curl.startPoint();
        curl.setTouch(start.x, start.y);
        curl.render();
        els.bookStage.classList.add("is-curling", direction > 0 ? "flip-next" : "flip-prev");
        const dest = curl.finishPoint();
        await curl.animateTo(dest.x, dest.y, 340, canInstall);
      } catch (error) {
        if (!isCancellation(error)) console.warn("Page curl fallback", error);
        style = "fade";
      } finally {
        // Never hide the old page until its replacement is ready, and always remove the overlay.
        els.curlLayer.hidden = true;
        resetOverlayBox(els.curlLayer);
        els.bookStage.classList.remove("is-curling", "flip-next", "flip-prev");
      }
    } else style = "fade";
  }
  if (!canInstall()) {
    teardownFlip();
    return false;
  }
  // Atomic spread update: no mixed page numbers or blank intermediary frame.
  if (left) installPaint(els.left, left);
  else clearLeaf(els.left);
  if (right) installPaint(els.front, right);
  else clearLeaf(els.front);
  els.left.hidden = !left;
  els.front.hidden = !right;
  els.paneLeft.classList.toggle("is-empty", spread && !left);
  els.paneRight.classList.toggle("is-empty", spread && !right);
  teardownFlip();
  if (style === "fade" || style === "cover") {
    const motion = style === "fade" ? "enter-fade" : direction > 0 ? "enter-from-right" : "enter-from-left";
    [els.left, els.front].filter(element => !element.hidden).forEach(element => {
      element.classList.add(motion);
      element.addEventListener("animationend", () => element.classList.remove(motion), { once: true });
    });
  }
  return true;
}

async function turnBy(delta, pushHistory = false, pointer) {
  const from = state.requestedPage;
  const target = stepPage(from, delta);
  if (target === from) {
    if (state.viewMode === "page") nudge(delta || 1);
    return;
  }
  return goToPage(target, { pushHistory, animate: true, pointer });
}

async function drainNavigation() {
  state.turning = true;
  els.stage.classList.add("navigation-pending");
  els.stage.setAttribute("aria-busy", "true");
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    if (state.turning) {
      els.navigationNotice.textContent = `正在前往第 ${state.requestedPage} 页…`;
      els.navigationNotice.hidden = false;
    }
  }, 160);
  try {
    while (pendingNavigation) {
      const request = pendingNavigation;
      pendingNavigation = null;
      const { target, options, generation } = request;
      if (generation !== state.layoutGeneration || state.viewMode !== "page") continue;
      const valid = () => state.viewMode === "page" && generation === state.layoutGeneration &&
        (!pendingNavigation || pendingNavigation.target === target && pendingNavigation.generation === generation);
      const distance = target - state.currentPage;
      const naturalTarget = stepPage(state.currentPage, Math.sign(distance) || 1);
      const style = options.animate !== false && !reduceMotion && target === naturalTarget &&
        target !== state.currentPage && document.body.classList.contains("is-ready") ? state.turnStyle : "none";
      try {
        if (await showPageImmediate(target, valid, style, options.pointer)) {
          commitPage(target, options.pushHistory);
          // At a new page start from its top, rather than the bottom of a previously zoomed page.
          if (distance !== 0 && state.viewMode === "page") els.stage.scrollTo({ top: 0, behavior: "auto" });
        }
      } catch (error) {
        teardownFlip();
        if (!isCancellation(error) && valid()) {
          state.requestedPage = state.currentPage;
          showError(`第 ${target} 页渲染失败，请再次尝试。`);
          console.error(error);
        }
      }
    }
  } finally {
    state.turning = false;
    clearTimeout(noticeTimer);
    els.navigationNotice.hidden = true;
    els.stage.removeAttribute("aria-busy");
    els.stage.classList.remove("navigation-pending");
    navigationPromise = null;
    if (state.viewMode === "page") prefetchAround(state.currentPage);
  }
}

function goToPage(page, options = {}) {
  if (page == null) return Promise.resolve();
  const target = clampPage(page);
  state.requestedPage = target;
  if (!state.pdf) {
    state.currentPage = target;
    updateStatus();
    return Promise.resolve();
  }
  if (state.viewMode === "scroll") {
    const element = pageElement(target);
    if (!element) return Promise.resolve();
    // Long-distance smooth scrolling would paint dozens of intermediate pages.
    // Jump directly and prime a bounded neighborhood instead.
    restoreScrollAnchor({ page: target, offset: 0 });
    commitPage(target, options.pushHistory);
    return refreshScrollPaints();
  }
  prefetchEpoch += 1;
  stopIrrelevantPaints(new Set(displayPages(target)));
  pendingNavigation = { target, options, generation: state.layoutGeneration };
  if (!els.navigationNotice.hidden) els.navigationNotice.textContent = `正在前往第 ${target} 页…`;
  if (!navigationPromise) navigationPromise = drainNavigation();
  return navigationPromise;
}

function updateCurrentPageFromScroll() {
  if (state.viewMode !== "scroll" || suppressScrollStatus) return;
  const stageRect = els.stage.getBoundingClientRect();
  const probe = stageRect.top + Math.min(160, stageRect.height * 0.25);
  let closest = state.currentPage;
  let distance = Infinity;
  for (const page of state.visible) {
    const rect = pageElement(page)?.getBoundingClientRect();
    if (!rect) continue;
    const value = probe >= rect.top && probe <= rect.bottom ? 0 :
      Math.min(Math.abs(rect.top - probe), Math.abs(rect.bottom - probe));
    if (value < distance) { distance = value; closest = page; }
  }
  if (closest !== state.currentPage) {
    state.requestedPage = closest;
    commitPage(closest, false);
  }
}

function applyPageFilter() {
  const night = state.theme === "night" ? 0.94 : 1;
  const ink = state.theme === "ink" ? 0.97 : 1;
  const brightness = (state.brightness / 100) * night * ink;
  const warmth = state.warmth / 100;
  const grayscale = state.theme === "ink" ? 1 : 0;
  document.body.style.setProperty(
    "--page-filter",
    `brightness(${brightness}) sepia(${warmth}) saturate(${state.theme === "night" ? 0.94 : 1}) grayscale(${grayscale})`,
  );
}

function setTheme(theme) {
  state.theme = THEMES.includes(theme) ? theme : "paper";
  document.body.dataset.theme = state.theme;
  if (els.themeMeta) els.themeMeta.content = THEME_COLORS[state.theme];
  document.querySelectorAll("[data-theme]").forEach((node) => {
    if (node === document.body) return;
    node.classList.toggle("active", node.dataset.theme === state.theme);
  });
  applyPageFilter();
  savePrefs();
}

function setTurnStyle(style, chosen = false) {
  state.turnStyle = TURN_STYLES.includes(style) ? style : "none";
  if (chosen) state.turnChosen = true;
  document.body.dataset.turn = state.turnStyle;
  document.querySelectorAll("[data-turn]").forEach((node) => {
    if (node === document.body) return;
    node.classList.toggle("active", node.dataset.turn === state.turnStyle);
  });
  savePrefs();
}

function cycleTheme() {
  setTheme(THEMES[(THEMES.indexOf(state.theme) + 1) % THEMES.length]);
}

async function setViewMode(mode) {
  const next = mode === "scroll" ? "scroll" : "page";
  if (next === state.viewMode) return;
  const page = state.requestedPage;
  state.viewMode = next;
  browserModeButtons();
  document.body.dataset.view = next;
  els.pages.hidden = next === "page";
  invalidatePaints();
  teardownFlip();
  if (!state.pdf) return;
  if (next === "scroll") {
    createPagePlaceholders();
    observePages();
    state.fitMode = "width";
    state.scale = measureScale("width");
    sizeLeaves();
    updateFitButtons();
    restoreScrollAnchor({ page, offset: 0 });
    commitPage(page, false);
    refreshScrollPaints();
  } else {
    pageObserver?.disconnect();
    state.visible.clear();
    document.querySelectorAll(".pages .pdf-page[data-rendered]").forEach(clearScrollPage);
    state.fitMode = "page";
    state.scale = measureScale("page");
    sizeLeaves();
    updateFitButtons();
    await goToPage(page, { animate: false, force: true });
  }
  if (isMobile()) closeSidebar();
  savePrefs();
}

function browserModeButtons() {
  document.querySelectorAll("[data-view]").forEach(node => {
    if (node === document.body) return;
    node.classList.toggle("active", node.dataset.view === state.viewMode);
    node.setAttribute("aria-pressed", String(node.dataset.view === state.viewMode));
  });
}

function updateSpreadButtons() {
  document.querySelectorAll("[data-spread]").forEach((node) => {
    if (node === document.body) return;
    node.classList.toggle("active", (node.dataset.spread === "double") === state.spread);
  });
}

async function setSpreadMode(on) {
  state.spread = Boolean(on);
  updateSpreadButtons();
  savePrefs();
  if (state.viewMode !== "page" || !state.pdf) return;
  await setScale(measureScale(state.fitMode), state.fitMode);
}

function sectionTitleFor(page) {
  return ALL_SECTIONS[currentSectionIndex(page)].title;
}

function isBookmarked(page = state.currentPage) {
  return state.bookmarks.some((item) => item.page === page);
}

function updateBookmarkButton() {
  const marked = isBookmarked();
  els.bookmarkButton.setAttribute("aria-pressed", String(marked));
  els.bookmarkButton.setAttribute("aria-label", marked ? "取消书签" : "添加书签");
}

function renderBookmarks() {
  els.bookmarkList.replaceChildren();
  if (!state.bookmarks.length) {
    const empty = document.createElement("p");
    empty.className = "bookmark-empty";
    empty.textContent = "还没有书签。读到想回头看的地方，点右上角的书签即可。";
    els.bookmarkList.append(empty);
    return;
  }
  [...state.bookmarks].sort((a, b) => a.page - b.page).forEach((item) => {
    const row = document.createElement("div");
    row.className = "bookmark-item";
    const link = createOutlineLink({ title: `第 ${item.page} 页 · ${item.title}`, page: item.page });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "icon-button";
    remove.setAttribute("aria-label", `删除书签：第 ${item.page} 页`);
    remove.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>';
    remove.addEventListener("click", () => {
      syncBookmarks();
      state.bookmarks = state.bookmarks.filter((mark) => mark.page !== item.page);
      savePrefs();
      updateBookmarkButton();
      renderBookmarks();
    });
    row.append(link, remove);
    els.bookmarkList.append(row);
  });
}

function toggleBookmark() {
  syncBookmarks();
  if (isBookmarked()) {
    state.bookmarks = state.bookmarks.filter((item) => item.page !== state.currentPage);
  } else {
    state.bookmarks.push({ page: state.currentPage, title: sectionTitleFor(state.currentPage), at: Date.now() });
  }
  savePrefs();
  updateBookmarkButton();
  renderBookmarks();
}

function setSidebarTab(tab) {
  els.outlineSearch.closest(".outline-filter").hidden = tab !== "outline";
  if (tab === "search") requestAnimationFrame(() => els.textSearchQuery.focus());
  document.querySelectorAll(".sidebar-tab").forEach((button) => {
    button.classList.toggle("active", button.dataset.sidebarTab === tab);
    button.setAttribute("aria-selected", String(button.dataset.sidebarTab === tab));
  });
  document.querySelectorAll("[data-sidebar-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.sidebarPanel !== tab;
  });
}

function normalizeSearch(value) {
  return value.normalize("NFKC").toLocaleLowerCase().replace(/\s+/gu, "");
}

async function searchFullText(query) {
  const needle = normalizeSearch(query.trim());
  const epoch = ++searchEpoch;
  els.textSearchResults.replaceChildren();
  if (!needle) {
    els.textSearchStatus.textContent = "请输入要查找的内容。";
    return;
  }
  if (!state.pdf) {
    els.textSearchStatus.textContent = "请等待 PDF 载入，再尝试全文搜索。";
    return;
  }
  let found = 0;
  let searchable = 0;
  let failures = 0;
  for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
    if (epoch !== searchEpoch) return;
    // Search is explicitly requested, sequential and yields to page painting.
    // Cache extracted text only, never pre-render canvases for search.
    while (state.turning && epoch === searchEpoch) await new Promise(resolve => setTimeout(resolve, 30));
    if (epoch !== searchEpoch) return;
    let haystack = searchablePages.get(pageNumber);
    try {
      if (haystack == null) {
        const page = await state.pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        haystack = normalizeSearch(content.items.map(item => item.str || "").join(" "));
        searchablePages.set(pageNumber, haystack);
      }
    } catch {
      failures += 1;
      haystack = "";
    }
    if (epoch !== searchEpoch) return;
    if (haystack) searchable += 1;
    const match = haystack.indexOf(needle);
    if (match >= 0) {
      found += 1;
      const result = document.createElement("div");
      result.className = "text-search-result";
      const link = createOutlineLink({ page: pageNumber, title: `第 ${pageNumber} 页 · ${sectionTitleFor(pageNumber)}` });
      const excerpt = document.createElement("small");
      const start = Math.max(0, match - 24);
      if (start > 0) excerpt.append("…");
      excerpt.append(haystack.slice(start, match));
      const mark = document.createElement("mark");
      mark.textContent = haystack.slice(match, match + needle.length);
      excerpt.append(mark, haystack.slice(match + needle.length, match + needle.length + 42));
      if (match + needle.length + 42 < haystack.length) excerpt.append("…");
      result.append(link, excerpt);
      els.textSearchResults.append(result);
    }
    if (pageNumber % 4 === 0 || pageNumber === totalPages) {
      els.textSearchStatus.textContent = `搜索中 ${pageNumber}/${totalPages} 页，${found} 页匹配`;
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }
  if (epoch !== searchEpoch) return;
  els.textSearchStatus.textContent = found
    ? `共 ${found} 页匹配，共检索到 ${searchable} 页可提取文本。${failures ? ` ${failures} 页未能读取。` : ""}`
    : `没有找到匹配内容。已检索 ${searchable} 页可提取文本；图片文字可能无法检索。`;
}

function openSettings() {
  state.settingsOpen = true;
  state.chromeHidden = false;
  els.exitFocus.hidden = true;
  document.body.classList.add("settings-open");
  document.body.classList.remove("chrome-hidden");
  els.settings.hidden = false;
  els.backdrop.hidden = false;
  els.settingsButton.setAttribute("aria-expanded", "true");
}

function closeSettings() {
  state.settingsOpen = false;
  document.body.classList.remove("settings-open");
  els.settings.hidden = true;
  if (!state.sidebarOpen) els.backdrop.hidden = true;
  els.settingsButton.setAttribute("aria-expanded", "false");
  scheduleHideChrome();
}

function toggleSettings() {
  if (state.settingsOpen) closeSettings();
  else {
    closeSidebar();
    openSettings();
  }
}

function setFocusMode(on) {
  state.focus = on;
  document.body.classList.toggle("focus-mode", on);
  els.focusMode.classList.toggle("active", on);
  els.focusMode.setAttribute("aria-pressed", String(on));
  if (on) {
    closeSettings();
    closeSidebar();
    document.activeElement?.blur();
    state.hoveringChrome = false;
    hideChrome();
  } else showChrome();
}

async function setWakeLock(on) {
  state.wakeLockOn = on;
  els.wakeLockButton.classList.toggle("active", on);
  els.wakeLockButton.setAttribute("aria-pressed", String(on));
  savePrefs();
  try {
    if (on) {
      if (!("wakeLock" in navigator)) {
        showError("当前浏览器不支持屏幕常亮。");
        state.wakeLockOn = false;
        els.wakeLockButton.classList.remove("active");
        return;
      }
      state.wakeLock = await navigator.wakeLock.request("screen");
      state.wakeLock.addEventListener("release", () => {
        if (state.wakeLockOn && document.visibilityState === "visible") {
          navigator.wakeLock.request("screen").then((lock) => { state.wakeLock = lock; }).catch(() => {});
        }
      });
    } else {
      await state.wakeLock?.release();
      state.wakeLock = null;
    }
  } catch {
    showError("无法保持屏幕常亮，可能需要先与页面交互。");
  }
}

function parsePlaylistId(input) {
  const value = String(input || "").trim();
  if (!value) return "";
  if (/^\d+$/.test(value)) return value;
  const fromQuery = value.match(/[?&#]id=(\d+)/);
  if (fromQuery) return fromQuery[1];
  const fromPath = value.match(/playlist\/(\d+)/);
  if (fromPath) return fromPath[1];
  return "";
}

function playlistName(id) {
  return MUSIC_PRESETS.find((item) => item.id === id)?.title || state.playlistTitle || `歌单 ${id}`;
}

function renderMusicPresets() {
  els.musicPresets.replaceChildren();
  MUSIC_PRESETS.forEach((item) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = item.title;
    button.classList.toggle("active", item.id === state.playlistId);
    button.addEventListener("click", () => loadPlaylist(item.id, item.title));
    els.musicPresets.append(button);
  });
}

function rememberPlaylist(id, title) {
  state.playlistHistory = [
    { id, title },
    ...state.playlistHistory.filter((item) => item.id !== id),
  ].slice(0, 8);
}

function shufflePool() {
  const extras = state.playlistHistory.filter((item) => !MUSIC_PRESETS.some((preset) => preset.id === item.id));
  return [...MUSIC_PRESETS, ...extras];
}

function mountPlayer(container, { auto = false, list = false } = {}) {
  container.replaceChildren();
  if (!state.playlistId) return;
  const height = list ? 430 : 66;
  const frame = document.createElement("iframe");
  frame.title = "网易云音乐播放器";
  frame.allow = "autoplay; encrypted-media";
  frame.referrerPolicy = "no-referrer-when-downgrade";
  frame.src = `https://music.163.com/outchain/player?type=0&id=${encodeURIComponent(state.playlistId)}&auto=${auto ? 1 : 0}&height=${height}`;
  container.append(frame);
}

function renderMusicPlayer() {
  if (!state.playlistId) {
    els.musicPlayer.replaceChildren();
    els.togglePlaylist.hidden = true;
    return;
  }
  els.musicPlayer.classList.toggle("is-list", state.playlistList);
  mountPlayer(els.musicPlayer, { auto: state.musicAuto, list: state.playlistList });
  els.togglePlaylist.textContent = state.playlistList ? "收起歌单列表" : "展开歌单列表";
  els.togglePlaylist.hidden = false;
  renderMusicPresets();
}

function updateRadioCard() {
  if (!els.radioTitle) return;
  els.radioTitle.textContent = state.playlistId ? `正在播放 · ${state.playlistTitle || playlistName(state.playlistId)}` : "准备随机播放";
  if (state.playlistId) els.radioCard.hidden = false;
}

function loadPlaylist(id, title = "", { auto = false, radio = false } = {}) {
  const playlistId = parsePlaylistId(id);
  if (!playlistId) {
    showError("请粘贴网易云歌单链接，或直接输入歌单数字 ID。");
    return;
  }
  state.playlistId = playlistId;
  state.playlistTitle = title || playlistName(playlistId);
  state.musicAuto = auto;
  rememberPlaylist(playlistId, state.playlistTitle);
  if (els.playlistInput) els.playlistInput.value = `https://music.163.com/playlist?id=${playlistId}`;
  savePrefs();
  if (radio && els.radioPlayer) {
    mountPlayer(els.radioPlayer, { auto: true });
    updateRadioCard();
    if (state.musicOpen) renderMusicPlayer();
  } else {
    renderMusicPlayer();
    updateRadioCard();
  }
}

function playRandom() {
  const pool = shufflePool();
  if (!pool.length) return;
  const current = state.playlistId;
  const choices = pool.length > 1 ? pool.filter((item) => item.id !== current) : pool;
  const pick = choices[Math.floor(Math.random() * choices.length)];
  loadPlaylist(pick.id, pick.title, { auto: true, radio: true });
  showToast(`随机播放：${pick.title}`);
}

function openMusic() {
  state.musicOpen = true;
  els.musicWidget.hidden = false;
  els.musicToggle.setAttribute("aria-expanded", "true");
  renderMusicPresets();
  if (state.playlistId) renderMusicPlayer();
}

function closeMusic() {
  state.musicOpen = false;
  els.musicWidget.hidden = true;
  els.musicToggle.setAttribute("aria-expanded", "false");
}

function toggleMusic() {
  if (state.musicOpen) closeMusic();
  else openMusic();
}

function setSleep(minutes) {
  clearTimeout(setSleep.timer);
  document.querySelectorAll("[data-sleep]").forEach((button) => {
    button.classList.toggle("active", Number(button.dataset.sleep) === minutes);
  });
  if (!minutes) {
    state.sleepUntil = 0;
    els.sleepLabel.textContent = "";
    return;
  }
  state.sleepUntil = Date.now() + minutes * 60 * 1000;
  els.sleepLabel.textContent = `${minutes} 分钟后停止播放`;
  setSleep.timer = setTimeout(() => {
    els.musicPlayer.replaceChildren();
    state.sleepUntil = 0;
    els.sleepLabel.textContent = "定时已到，音乐已停止。再次导入或点选歌单即可继续。";
    document.querySelectorAll("[data-sleep]").forEach((button) => {
      button.classList.toggle("active", button.dataset.sleep === "0");
    });
  }, minutes * 60 * 1000);
}

function jumpFromTrack(track, event) {
  const rect = track.getBoundingClientRect();
  const ratio = (event.clientX - rect.left) / Math.max(1, rect.width);
  goToPage(Math.round(ratio * (totalPages - 1)) + 1, { pushHistory: true, animate: false });
}

function showChrome() {
  state.chromeHidden = false;
  document.body.classList.remove("chrome-hidden");
  els.exitFocus.hidden = !state.focus;
  scheduleHideChrome();
}

function hideChrome() {
  if (state.sidebarOpen || state.settingsOpen || state.musicOpen || state.hoveringChrome ||
      !els.hint.hidden || document.activeElement?.closest(".reader-chrome")) return;
  state.chromeHidden = true;
  document.body.classList.add("chrome-hidden");
  els.exitFocus.hidden = !state.focus;
}

function scheduleHideChrome() {
  clearTimeout(hideTimer);
  if (state.focus) hideTimer = setTimeout(hideChrome, isMobile() ? 1600 : 1000);
}

function toggleChrome() {
  if (state.chromeHidden) showChrome();
  else hideChrome();
}

function closeSidebar() {
  state.sidebarOpen = false;
  document.body.classList.remove("sidebar-open");
  if (!state.settingsOpen) els.backdrop.hidden = true;
  els.menu.setAttribute("aria-expanded", "false");
  scheduleHideChrome();
}

function openSidebar() {
  state.sidebarOpen = true;
  state.chromeHidden = false;
  els.exitFocus.hidden = true;
  document.body.classList.add("sidebar-open");
  document.body.classList.remove("chrome-hidden");
  els.backdrop.hidden = false;
  els.menu.setAttribute("aria-expanded", "true");
}

function toggleSidebar() {
  if (state.sidebarOpen) closeSidebar();
  else openSidebar();
}

function showToast(message) {
  if (!els.softToast) return;
  els.softToast.textContent = message;
  els.softToast.hidden = false;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => { els.softToast.hidden = true; }, 2600);
}

function updateSessionLabel() {
  if (!els.sessionLabel) return;
  const minutes = Math.max(0, Math.floor((Date.now() - state.sessionStarted) / 60000));
  els.sessionLabel.textContent = minutes ? `本次已读 ${minutes} 分钟` : "刚刚开始读";
}

function isNightHour(date = new Date()) {
  const hour = date.getHours();
  return hour >= 21 || hour < 6;
}

function applyAutoNight() {
  if (!state.autoNight || !isNightHour()) return;
  setTheme("night");
}

function setAutoNight(on) {
  state.autoNight = on;
  els.autoNight?.classList.toggle("active", on);
  els.autoNight?.setAttribute("aria-pressed", String(on));
  savePrefs();
  if (on) applyAutoNight();
}

function showError(message) {
  els.error.textContent = message;
  els.error.hidden = false;
  setTimeout(() => { els.error.hidden = true; }, 7000);
}

function dismissHint() {
  if (els.hint.hidden) return;
  els.hint.classList.add("fade");
  try { localStorage.setItem("reader-hint", "1"); } catch {}
  setTimeout(() => {
    els.hint.hidden = true;
    scheduleHideChrome();
  }, 360);
}

function maybeShowHint() {
  let seen = false;
  try { seen = localStorage.getItem("reader-hint") === "1"; } catch {}
  if (seen) {
    scheduleHideChrome();
    return;
  }
  els.hint.hidden = false;
  setTimeout(dismissHint, 2200);
}

function consumeIgnoredClick() {
  if (!ignoreClick) return false;
  ignoreClick = false;
  return true;
}

function bindGestures() {
  els.bookRoom.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !event.isPrimary || event.target.closest("button, a, input, select")) return;
    // Keep mouse text selection native. Touch has a simple horizontal swipe
    // recognizer; vertical panning and pinch gestures remain browser-controlled.
    if (event.pointerType === "mouse") return;
    gesture = { x: event.clientX, y: event.clientY, t: Date.now(), id: event.pointerId };
  });
  els.bookRoom.addEventListener("pointerup", event => {
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    const dt = Date.now() - gesture.t;
    gesture = null;
    if (window.getSelection()?.toString()) return;
    const canPan = els.stage.scrollWidth > els.stage.clientWidth + 4;
    if (!canPan && Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.3 && dt < 850) {
      ignoreClick = true;
      setTimeout(() => { ignoreClick = false; }, 250);
      turnBy(dx < 0 ? 1 : -1);
    }
  });
  els.bookRoom.addEventListener("pointercancel", () => { gesture = null; });
  els.bookStage.addEventListener("click", event => {
    if (consumeIgnoredClick() || window.getSelection()?.toString()) return;
    // Text and diagrams are safe to click/select. Only outermost edges turn;
    // the middle toggles controls when already in focus mode.
    if (event.target.closest(".textLayer span")) return;
    const point = pagePointFromEvent(event);
    const ratio = point.x / Math.max(1, point.width);
    if (ratio < 0.10) turnBy(-1, false, point);
    else if (ratio > 0.90) turnBy(1, false, point);
    else if (state.focus || state.chromeHidden) toggleChrome();
  });
  els.stage.addEventListener("wheel", event => {
    if (state.viewMode !== "page" || event.ctrlKey || event.metaKey) return;
    if (els.stage.scrollWidth > els.stage.clientWidth + 4 && Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const overflowing = els.stage.scrollHeight > els.stage.clientHeight + 4;
    if (overflowing) {
      const atTop = els.stage.scrollTop <= 1;
      const atBottom = els.stage.scrollTop + els.stage.clientHeight >= els.stage.scrollHeight - 2;
      if ((event.deltaY < 0 && !atTop) || (event.deltaY > 0 && !atBottom)) return;
    }
    event.preventDefault();
    clearTimeout(wheelReset);
    wheelReset = setTimeout(() => { wheelLock = false; wheelAcc = 0; }, 150);
    if (wheelLock) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 600 : 1;
    wheelAcc += delta * multiplier;
    if (Math.abs(wheelAcc) < 42) return;
    wheelLock = true;
    turnBy(Math.sign(wheelAcc));
  }, { passive: false });
}

function bindControls() {
  els.menu.addEventListener("click", toggleSidebar);
  els.closeSidebar.addEventListener("click", closeSidebar);
  els.backdrop.addEventListener("click", () => {
    closeSidebar();
    closeSettings();
  });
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
  els.exitFocus.addEventListener("click", () => setFocusMode(false));
  els.textSearchForm.addEventListener("submit", event => {
    event.preventDefault();
    searchFullText(els.textSearchQuery.value);
  });
  els.jumpForm.addEventListener("submit", event => {
    event.preventDefault();
    goToPage(els.jumpInput.value, { pushHistory: true, animate: false });
    els.jumpInput.blur();
  });

  els.outlineSearch.addEventListener("input", () => {
    const query = els.outlineSearch.value.trim().toLocaleLowerCase();
    els.outline.querySelectorAll(".outline-link").forEach(link => {
      link.hidden = Boolean(query) && !link.textContent.toLocaleLowerCase().includes(query);
    });
    els.outline.querySelectorAll(".outline-part").forEach(group => {
      const match = [...group.querySelectorAll(".outline-link")].some(link => !link.hidden);
      group.hidden = Boolean(query) && !match;
      if (query && match) group.classList.remove("collapsed");
    });
  });
  els.editionSelect.addEventListener("change", () => {
    const url = new URL(location.href);
    url.searchParams.set("edition", els.editionSelect.value);
    url.searchParams.delete("page");
    location.assign(url.href);
  });
  document.addEventListener("focusin", event => {
    if (event.target.closest(".reader-chrome")) showChrome();
  });
  for (const track of [els.progressTrack, els.quietProgress]) {
    track.addEventListener("keydown", event => {
      const delta = ({ ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: -10, PageDown: 10 })[event.key];
      if (delta == null && !["Home", "End"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      goToPage(event.key === "Home" ? 1 : event.key === "End" ? totalPages : state.requestedPage + delta,
        { pushHistory: true, animate: false });
    });
  }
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
  document.querySelectorAll("[data-spread]").forEach((node) => {
    if (node === document.body) return;
    node.addEventListener("click", () => setSpreadMode(node.dataset.spread === "double"));
  });

  els.progressTrack.addEventListener("click", (event) => jumpFromTrack(els.progressTrack, event));
  els.quietProgress.addEventListener("click", (event) => jumpFromTrack(els.quietProgress, event));
  els.settingsButton.addEventListener("click", toggleSettings);
  els.closeSettings.addEventListener("click", closeSettings);
  els.bookmarkButton.addEventListener("click", toggleBookmark);
  els.brightness.addEventListener("input", () => {
    state.brightness = Number(els.brightness.value);
    applyPageFilter();
    savePrefs();
  });
  els.warmth.addEventListener("input", () => {
    state.warmth = Number(els.warmth.value);
    applyPageFilter();
    savePrefs();
  });
  els.focusMode.addEventListener("click", () => setFocusMode(!state.focus));
  els.wakeLockButton.addEventListener("click", () => setWakeLock(!state.wakeLockOn));
  els.autoNight.addEventListener("click", () => setAutoNight(!state.autoNight));
  els.musicToggle.addEventListener("click", toggleMusic);
  els.radioShuffle.addEventListener("click", playRandom);
  els.radioAgain.addEventListener("click", playRandom);
  els.headerRadio?.addEventListener("click", playRandom);
  els.musicRandom?.addEventListener("click", playRandom);
  document.addEventListener("pointerdown", (event) => {
    if (state.musicOpen && !event.target.closest("#music-widget, #music-toggle, #radio-dock")) closeMusic();
  });
  els.closeMusic.addEventListener("click", closeMusic);
  els.musicForm.addEventListener("submit", (event) => {
    event.preventDefault();
    loadPlaylist(els.playlistInput.value);
  });
  els.togglePlaylist.addEventListener("click", () => {
    state.playlistList = !state.playlistList;
    savePrefs();
    renderMusicPlayer();
  });
  document.querySelectorAll("[data-turn]").forEach((node) => {
    if (node === document.body) return;
    node.addEventListener("click", () => setTurnStyle(node.dataset.turn, true));
  });
  document.querySelectorAll("[data-sleep]").forEach((button) => {
    button.addEventListener("click", () => setSleep(Number(button.dataset.sleep)));
  });
  document.querySelectorAll(".sidebar-tab").forEach((button) => {
    button.addEventListener("click", () => setSidebarTab(button.dataset.sidebarTab));
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.wakeLockOn) setWakeLock(true);
  });

  els.stage.addEventListener("scroll", () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(updateCurrentPageFromScroll, 80);
  }, { passive: true });

  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const width = els.stage.clientWidth;
      const height = els.stage.clientHeight;
      const jumped = Math.abs(width - lastStageSize.w) > 2 || Math.abs(height - lastStageSize.h) > 2;
      lastStageSize = { w: width, h: height };
      if (jumped && state.pdf) setScale(measureScale(), state.fitMode);
    }, 180);
  });

  window.addEventListener("storage", (event) => {
    try {
      if (event.storageArea === localStorage && event.key === STORAGE_KEY) syncBookmarks();
    } catch { /* Reading still works when storage is blocked. */ }
  });

  window.addEventListener("popstate", () => {
    goToPage(new URLSearchParams(location.search).get("page") || 1, { animate: false });
  });

  document.addEventListener("mousemove", (event) => {
    const y = event.clientY;
    state.hoveringChrome = y < 52 || Boolean(event.target.closest(".reader-chrome"));
    if (state.hoveringChrome) showChrome();
    else scheduleHideChrome();
  });

  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey ||
      event.target.closest("input, textarea, select, [contenteditable], [role=slider]")) return;
    if (event.key === " " && event.target.closest("button, a")) return;
    const key = event.key;
    if (state.viewMode === "scroll" && [" ", "PageDown", "PageUp", "Home", "End", "ArrowUp", "ArrowDown"].includes(key)) {
      // Scroll view reads like a normal document.
      if (key === "PageDown" || key === "PageUp" || key === " " || key === "ArrowUp" || key === "ArrowDown" || key === "Home" || key === "End") {
        event.preventDefault();
        if (key === "Home" || key === "End") goToPage(key === "Home" ? 1 : totalPages, { pushHistory: true, animate: false });
        else els.stage.scrollBy({ top: (key === "PageUp" || key === "ArrowUp" || key === " " && event.shiftKey ? -1 : 1) * (key.startsWith("Arrow") ? 52 : els.stage.clientHeight * 0.82), behavior: "auto" });
        return;
      }
    }
    if (["ArrowRight", "ArrowLeft", " ", "PageDown", "PageUp", "Home", "End"].includes(key)) event.preventDefault();
    if (key === "ArrowRight" || key === "PageDown" || key === " " && !event.shiftKey) turnBy(1, true);
    if (key === "ArrowLeft" || key === "PageUp" || key === " " && event.shiftKey) turnBy(-1, true);
    if (key.toLowerCase() === "j") turnBy(1, true);
    if (key.toLowerCase() === "k") turnBy(-1, true);
    if (key === "]") goToPage(ALL_SECTIONS[currentSectionIndex() + 1]?.page, { pushHistory: true, animate: false });
    if (key === "[") goToPage(ALL_SECTIONS[currentSectionIndex() - 1]?.page, { pushHistory: true, animate: false });
    if (key === "Home") goToPage(1, { pushHistory: true, animate: false });
    if (key === "End") goToPage(totalPages, { pushHistory: true, animate: false });
    if (key.toLowerCase() === "t") cycleTheme();
    if (key.toLowerCase() === "b") toggleBookmark();
    if (key.toLowerCase() === "m") toggleMusic();
    if (key.toLowerCase() === "r") playRandom();
    if (key.toLowerCase() === "s") toggleSettings();
    if (key.toLowerCase() === "f") els.fullscreen.click();
    if (key === "Escape") {
      if (state.settingsOpen) closeSettings();
      else if (state.musicOpen) closeMusic();
      else if (state.sidebarOpen) closeSidebar();
      else if (state.focus) setFocusMode(false);
      else showChrome();
    }
  });

  bindGestures();
}

async function init() {
  setTheme(state.theme);
  setTurnStyle(state.turnStyle);
  updateSpreadButtons();
  document.body.dataset.view = state.viewMode;
  document.querySelectorAll("[data-view]").forEach((node) => {
    if (node === document.body) return;
    node.classList.toggle("active", node.dataset.view === state.viewMode);
  });
  els.brightness.value = String(state.brightness);
  els.warmth.value = String(state.warmth);
  applyPageFilter();
  renderBookmarks();
  updateBookmarkButton();
  renderMusicPresets();
  if (state.playlistId) els.playlistInput.value = `https://music.163.com/playlist?id=${state.playlistId}`;
  els.autoNight.classList.toggle("active", state.autoNight);
  els.autoNight.setAttribute("aria-pressed", String(state.autoNight));
  if (state.autoNight) applyAutoNight();
  updateSessionLabel();
  updateRadioCard();
  setInterval(updateSessionLabel, 30000);
  setInterval(applyAutoNight, 5 * 60 * 1000);
  if (state.wakeLockOn) {
    els.wakeLockButton.classList.add("active");
    els.wakeLockButton.setAttribute("aria-pressed", "true");
    document.addEventListener("pointerdown", () => setWakeLock(true), { once: true });
  }
  // Version-specific PDF and metadata. A legacy edition keeps its own reading progress.
  document.querySelectorAll(".download-link, #open-pdf").forEach(link => link.href = BOOK.pdf);
  document.title = `${BOOK.title} · v${BOOK.version} 在线阅读`;
  for (const [version] of Object.entries(editions).sort(([a], [b]) => b.localeCompare(a, undefined, { numeric: true }))) {
    const option = document.createElement("option");
    option.value = version;
    option.textContent = `v${version}${version === bookData.BOOK.version ? " · 最新版" : " · 存档"}`;
    els.editionSelect.append(option);
  }
  els.editionSelect.value = BOOK.version;
  document.querySelector("#edition-label").textContent = `v${BOOK.version}`;
  buildOutline();
  bindControls();
  updateStatus();
  try {
    const loadingTask = pdfjsLib.getDocument({ url: BOOK.pdf });
    state.pdf = await loadingTask.promise;
    totalPages = state.pdf.numPages;
    state.currentPage = clampPage(state.currentPage);
    state.requestedPage = state.currentPage;
    const firstPage = await state.pdf.getPage(1);
    state.baseViewport = firstPage.getViewport({ scale: 1 });
    if (state.viewMode === "scroll") {
      els.pages.hidden = false;
      createPagePlaceholders();
      state.fitMode = ["actual","custom"].includes(state.fitMode) ? state.fitMode : "width";
    }
    if (state.fitMode === "custom") state.scale = clampRange(prefs.scale ?? 1, 0.25, 2.6);
    else state.scale = measureScale();
    sizeLeaves();
    lastStageSize = { w: els.stage.clientWidth, h: els.stage.clientHeight };
    updateFitButtons();
    if (state.viewMode === "page") await goToPage(state.currentPage, { animate: false });
    else {
      await goToPage(state.currentPage, { animate: false });
    }
    if (state.viewMode === "page" && !els.front.querySelector("canvas") && !els.left.querySelector("canvas")) {
      throw new Error("Initial page was not rendered");
    }
    els.loading.hidden = true;
    document.body.classList.add("is-ready");
    updateStatus();
    prefetchAround(state.currentPage);
    maybeShowHint();
  } catch (error) {
    els.loading.innerHTML = '<strong>无法载入 PDF</strong><small>请检查网络，或尝试重新载入。</small>';
    const fallback = document.createElement("a");
    fallback.href = BOOK.pdf;
    fallback.textContent = "直接打开 PDF";
    els.loading.append(fallback);
    showError("PDF 载入失败。请检查部署文件或网络连接。");
    console.error(error);
  }
}

init();
