import * as pdfjsLib from "./vendor/pdf.min.mjs";
import { BOOK, ALL_SECTIONS } from "./book-data.js";
import { createPageCurl } from "./page-curl.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.mjs", import.meta.url).href;

const STORAGE_KEY = "ai-native-reader";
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
const pageParams = new URLSearchParams(location.search);

const state = {
  pdf: null,
  currentPage: clampPage(pageParams.get("page") || prefs.lastPage || 1),
  scale: 1,
  baseViewport: null,
  rendered: new Map(),
  rendering: new Set(),
  visible: new Set(),
  fitMode: prefs.fitMode ?? "page",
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
};

let pageObserver;
let resizeTimer;
let scrollTimer;
let hideTimer;
let lastStageSize = { w: 0, h: 0 };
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
    spread: state.spread,
    fitMode: state.fitMode,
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
  const pair = spreadPair(state.currentPage);
  const pageText = spreadActive() && pair.left && pair.right
    ? `第 ${pair.left}–${pair.right} / ${BOOK.pages} 页`
    : `第 ${state.currentPage} / ${BOOK.pages} 页`;
  els.pageLabel.textContent = pageText;
  els.mobilePageLabel.textContent = spreadActive() && pair.left && pair.right
    ? `${pair.left}–${pair.right} / ${BOOK.pages}`
    : `${state.currentPage} / ${BOOK.pages}`;
  els.sectionLabel.textContent = section;
  els.progressLabel.textContent = `${percent}%`;
  els.progressBar.style.width = `${percent}%`;
  els.quietProgressBar.style.width = `${percent}%`;
  els.progressTrack.setAttribute("aria-valuenow", String(state.currentPage));
  els.quietProgress.setAttribute("aria-valuenow", String(state.currentPage));
  const remain = Math.max(1, Math.round((BOOK.pages - state.currentPage + 1) * 1.6));
  els.remainLabel.textContent = remain >= 60
    ? `大约还要 ${Math.floor(remain / 60)} 小时 ${remain % 60} 分钟`
    : `大约还要 ${remain} 分钟`;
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
  updateBookmarkButton();
  savePrefs();
  const url = new URL(location.href);
  url.searchParams.set("page", page);
  history[pushHistory ? "pushState" : "replaceState"]({}, "", url);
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
  const right = left + 1 <= BOOK.pages ? left + 1 : null;
  return { left, right };
}

function nextSpreadPage(page = state.currentPage) {
  if (page <= 1) return Math.min(2, BOOK.pages);
  const { left } = spreadPair(page);
  return clampPage((left || page) + 2);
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
  const padX = mobile ? (spread ? 20 : 12) : (spread ? 72 : 28);
  const padY = mobile ? (spread ? 28 : 16) : (spread ? 48 : 16);
  const spine = spread ? 14 : 0;
  const pagesWide = spread ? 2 : 1;
  const availW = Math.max(220, els.stage.clientWidth - padX - spine);
  const availH = Math.max(220, els.stage.clientHeight - padY);
  const fitWidth = availW / (state.baseViewport.width * pagesWide);
  const fitHeight = availH / state.baseViewport.height;
  if (fitMode === "page") return Math.min(2.6, fitWidth, fitHeight);
  if (fitMode === "width") return Math.min(state.viewMode === "scroll" ? 1.45 : 2.6, fitWidth);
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
  const spread = spreadActive();
  els.bookStage.classList.toggle("is-spread", spread);
  document.body.dataset.spread = spread ? "double" : "single";
  els.bookStage.style.width = spread ? `${width * 2 + 14}px` : `${width}px`;
  els.bookStage.style.height = `${height}px`;
  document.querySelectorAll(".spread-pane .leaf, .pages .pdf-page").forEach((element) => applyPageBox(element, width, height));
  els.zoomLabel.textContent = `${Math.round(state.scale * 100)}%`;
  updateSpreadButtons();
}

function updateFitButtons() {
  const nearActual = Math.abs(state.scale - 1) < 0.02 && state.fitMode === "actual";
  els.fitPage.classList.toggle("active", state.fitMode === "page");
  els.fitWidth.classList.toggle("active", state.fitMode === "width");
  els.actualSize.classList.toggle("active", nearActual || state.fitMode === "actual");
}

async function setScale(scale, fitMode = "actual") {
  state.fitMode = fitMode;
  state.scale = Math.min(2.6, Math.max(0.45, scale));
  updateFitButtons();
  sizeLeaves();
  state.rendered.clear();
  if (state.viewMode === "page") {
    await showPageImmediate(state.currentPage);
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
  const extras = spreadActive() ? [pageNumber - 2, pageNumber + 3, pageNumber + 4] : [];
  [pageNumber - 1, pageNumber + 1, pageNumber + 2, ...extras].forEach((page) => {
    if (page >= 1 && page <= BOOK.pages) state.pdf.getPage(page).catch(() => {});
  });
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

async function paintSpread(page) {
  const pair = spreadPair(page);
  const jobs = [];
  if (pair.left) jobs.push(renderInto(els.left, pair.left));
  else clearLeaf(els.left);
  if (pair.right) jobs.push(renderInto(els.front, pair.right));
  else clearLeaf(els.front);
  await Promise.all(jobs);
  if (els.paneLeft) els.paneLeft.classList.toggle("is-empty", !pair.left);
  if (els.paneRight) els.paneRight.classList.toggle("is-empty", !pair.right);
  els.left.hidden = !pair.left;
  els.front.hidden = !pair.right;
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

const flip = {
  angle: 0,
  direction: 1,
  dragging: false,
  prepared: false,
  pendingFinish: null,
  usingCurl: false,
  corner: "br",
  target: 1,
};

let curlEngine = null;

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function flipTransform(angle) {
  const sweep = Math.sin((Math.abs(angle) * Math.PI) / 180);
  const twist = sweep * (angle < 0 ? -6 : 6);
  const lift = sweep * 58;
  return `rotateY(${angle}deg) rotateZ(${twist}deg) translateZ(${lift}px)`;
}

function setFlipAngle(angle) {
  flip.angle = angle;
  if (els.flipInner) els.flipInner.style.transform = flipTransform(angle);
  els.bookStage.style.setProperty("--flip-progress", String(Math.abs(angle) / 180));
}

function pagePointFromEvent(event, pane) {
  const rect = (pane || els.bookStage).getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
    width: rect.width,
    height: rect.height,
  };
}

function turningPane(direction = flip.direction) {
  if (!spreadActive()) return els.bookStage;
  return direction > 0 ? els.paneRight : els.paneLeft;
}

function resetOverlayBox(element) {
  if (!element) return;
  element.style.left = "0";
  element.style.top = "0";
  element.style.right = "";
  element.style.bottom = "";
  element.style.width = "100%";
  element.style.height = "100%";
}

function placeOverlayBox(element, direction) {
  if (!element) return;
  if (!spreadActive()) {
    resetOverlayBox(element);
    return;
  }
  const pane = turningPane(direction);
  const stage = els.bookStage.getBoundingClientRect();
  const rect = pane.getBoundingClientRect();
  element.style.right = "auto";
  element.style.bottom = "auto";
  element.style.left = `${rect.left - stage.left}px`;
  element.style.top = `${rect.top - stage.top}px`;
  element.style.width = `${rect.width}px`;
  element.style.height = `${rect.height}px`;
}

function placeCurlLayer(direction) {
  placeOverlayBox(els.curlLayer, direction);
  if (!curlEngine) return;
  if (spreadActive()) {
    const pane = turningPane(direction);
    curlEngine.resize(pane.clientWidth, pane.clientHeight);
  } else {
    syncCurlSize();
  }
}

function placeFlipSheet(direction) {
  placeOverlayBox(els.flipSheet, direction);
}

function cornerFromPoint(x, y, width, height, direction) {
  if (direction > 0) return y < height * 0.42 ? "tr" : "br";
  return y < height * 0.42 ? "tl" : "bl";
}

function ensureCurl() {
  if (curlEngine || !els.curlLayer) return curlEngine;
  curlEngine = createPageCurl(els.curlLayer);
  return curlEngine;
}

function syncCurlSize() {
  if (!curlEngine) return;
  if (spreadActive() && els.bookStage.classList.contains("is-curling")) {
    const pane = turningPane();
    curlEngine.resize(pane.clientWidth, pane.clientHeight);
    return;
  }
  curlEngine.resize(els.bookStage.clientWidth, els.bookStage.clientHeight);
}

async function prepareFlip(direction, pointer) {
  const target = stepPage(state.currentPage, direction);
  if (target === state.currentPage) return false;
  flip.direction = direction;
  flip.target = target;
  flip.usingCurl = Boolean(ensureCurl());
  const pane = turningPane(direction);
  const rect = pane.getBoundingClientRect();
  flip.corner = pointer
    ? cornerFromPoint(pointer.x, pointer.y, rect.width, rect.height, direction)
    : (direction > 0 ? "br" : "bl");

  const nextPair = spreadPair(target);
  const turningLeaf = !spreadActive() || direction > 0 ? els.front : els.left;
  const underLeaf = !spreadActive() || direction > 0 ? els.back : els.underLeft;
  const underPage = spreadActive()
    ? (direction > 0 ? nextPair.right : nextPair.left)
    : target;
  const backPage = spreadActive()
    ? (direction > 0 ? nextPair.left : nextPair.right)
    : null;
  const backLeaf = spreadActive()
    ? (direction > 0 ? els.underLeft : els.back)
    : null;

  const jobs = [];
  if (underPage) jobs.push(renderInto(underLeaf, underPage));
  else clearLeaf(underLeaf);
  if (backPage && backLeaf) jobs.push(renderInto(backLeaf, backPage));
  await Promise.all(jobs);
  if (underPage) {
    underLeaf.hidden = false;
    underLeaf.classList.add(underLeaf === els.back ? "under" : "under");
  }

  if (flip.usingCurl) {
    els.curlLayer.hidden = false;
    els.bookStage.classList.add("is-curling", direction > 0 ? "flip-next" : "flip-prev");
    placeCurlLayer(direction);
    const frontCanvas = turningLeaf.querySelector("canvas");
    if (!frontCanvas) return false;
    curlEngine.setCorner(flip.corner, direction);
    curlEngine.setTextures(frontCanvas, backLeaf?.querySelector("canvas"));
    const start = pointer || curlEngine.startPoint();
    curlEngine.setTouch(start.x, start.y);
    curlEngine.render();
    flip.prepared = true;
    return true;
  }

  placeFlipSheet(direction);
  els.flipFront.replaceChildren(...turningLeaf.childNodes);
  turningLeaf.hidden = true;
  els.flipSheet.hidden = false;
  els.flipInner.style.transition = "none";
  els.flipInner.style.transformOrigin = direction > 0 ? "left center" : "right center";
  els.bookStage.classList.add("is-flipping", direction > 0 ? "flip-next" : "flip-prev");
  setFlipAngle(0);
  flip.prepared = true;
  return true;
}

function teardownFlip() {
  if (els.front.dataset.page) {
    els.front.hidden = false;
    els.front.className = "leaf front pdf-page";
  }
  if (els.left?.dataset.page) {
    els.left.hidden = false;
    els.left.className = "leaf left pdf-page";
  }
  els.back.hidden = true;
  els.back.className = "leaf back pdf-page";
  if (els.underLeft) {
    els.underLeft.hidden = true;
    els.underLeft.className = "leaf under-left pdf-page";
  }
  if (els.flipSheet) {
    els.flipSheet.hidden = true;
    resetOverlayBox(els.flipSheet);
  }
  if (els.curlLayer) {
    els.curlLayer.hidden = true;
    resetOverlayBox(els.curlLayer);
  }
  if (els.flipFront) els.flipFront.replaceChildren();
  els.flipInner?.getAnimations().forEach((animation) => animation.cancel());
  if (els.flipInner) {
    els.flipInner.style.transition = "none";
    els.flipInner.style.transform = "";
  }
  els.bookStage.classList.remove("is-flipping", "is-curling", "flip-next", "flip-prev", "is-dragging", "preview-next", "preview-prev");
  els.bookStage.style.removeProperty("--flip-progress");
  flip.prepared = false;
  flip.dragging = false;
  flip.pendingFinish = null;
  flip.usingCurl = false;
  flip.angle = 0;
}

function commitTurnedPage(pushHistory) {
  const target = flip.target || stepPage(state.currentPage, flip.direction);
  if (spreadActive()) {
    const pair = spreadPair(target);
    if (flip.direction > 0) {
      adoptLeaf(els.underLeft, els.left);
      adoptLeaf(els.back, els.front);
    } else {
      adoptLeaf(els.underLeft, els.left);
      adoptLeaf(els.back, els.front);
    }
    if (els.paneLeft) els.paneLeft.classList.toggle("is-empty", !pair.left);
    if (els.paneRight) els.paneRight.classList.toggle("is-empty", !pair.right);
    if (!pair.left) clearLeaf(els.left);
    if (!pair.right) clearLeaf(els.front);
    commitPage(target, pushHistory);
    prefetchAround(target);
    return;
  }
  adoptLeaf(els.back, els.front);
  commitPage(Number(els.front.dataset.page), pushHistory);
  prefetchAround(state.currentPage);
}

async function finishFlip(complete, pushHistory = false) {
  if (!flip.prepared) return;
  if (flip.usingCurl && curlEngine) {
    const dest = complete ? curlEngine.finishPoint() : curlEngine.originPoint();
    const duration = complete ? 1120 : 580;
    await curlEngine.animateTo(dest.x, dest.y, duration);
    if (complete) commitTurnedPage(pushHistory);
    teardownFlip();
    return;
  }

  const start = flip.angle;
  const end = complete ? (flip.direction > 0 ? -180 : 180) : 0;
  const duration = Math.max(360, 260 + Math.abs(end - start) * 4.4);
  els.flipInner.style.transition = "none";
  const frames = [
    [0, 0],
    [0.16, 0.12],
    [0.34, 0.38],
    [0.5, 0.55],
    [0.66, 0.72],
    [0.84, 0.9],
    [1, 1],
  ];
  const animation = els.flipInner.animate(
    frames.map(([offset, t]) => ({
      transform: flipTransform(start + (end - start) * t),
      offset,
    })),
    { duration, easing: "cubic-bezier(0.37, 0.0, 0.22, 1)", fill: "forwards" },
  );
  await animation.finished.catch(() => {});
  animation.commitStyles?.();
  animation.cancel();
  setFlipAngle(end);
  if (complete) commitTurnedPage(pushHistory);
  else if (els.flipFront.childElementCount) {
    const turningLeaf = !spreadActive() || flip.direction > 0 ? els.front : els.left;
    turningLeaf.replaceChildren(...els.flipFront.childNodes);
    turningLeaf.hidden = false;
  }
  teardownFlip();
}

async function flipToPage(target, pushHistory, pointer) {
  const direction = Math.sign(target - state.currentPage);
  const ready = await prepareFlip(direction, pointer);
  if (!ready) {
    nudge(direction || 1);
    return;
  }
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await finishFlip(true, pushHistory);
}

function nudge(direction) {
  els.bookStage.classList.remove("nudge-next", "nudge-prev");
  void els.bookStage.offsetWidth;
  els.bookStage.classList.add(direction > 0 ? "nudge-next" : "nudge-prev");
}

async function showPageImmediate(page) {
  teardownFlip();
  if (spreadActive()) await paintSpread(page);
  else {
    clearLeaf(els.left);
    if (els.paneLeft) els.paneLeft.classList.remove("is-empty");
    if (els.paneRight) els.paneRight.classList.remove("is-empty");
    await renderInto(els.front, page);
    els.front.className = "leaf front pdf-page";
    els.front.hidden = false;
  }
  els.back.hidden = true;
  els.back.className = "leaf back pdf-page";
  prefetchAround(page);
  updateStatus();
}

async function turnBy(delta, pushHistory = false, pointer) {
  const target = stepPage(state.currentPage, delta);
  if (target === state.currentPage) {
    if (state.viewMode === "page") nudge(delta || 1);
    return;
  }
  await goToPage(target, { pushHistory, animate: true, pointer });
}

async function goToPage(page, options = {}) {
  const { pushHistory = false, animate = true } = options;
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
  const naturalTarget = stepPage(state.currentPage, Math.sign(distance) || 1);
  const shouldAnimate = animate && !reduceMotion && state.turnStyle !== "none" && document.body.classList.contains("is-ready") && target === naturalTarget && target !== state.currentPage;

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
    await flipToPage(target, pushHistory, options.pointer);
  } catch (error) {
    console.error(error);
    teardownFlip();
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

function applyPageFilter() {
  const night = state.theme === "night" ? 0.86 : 1;
  const ink = state.theme === "ink" ? 0.94 : 1;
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
  if (state.fitMode === "page" || state.fitMode === "width") {
    await setScale(measureScale(state.fitMode), state.fitMode);
  } else {
    sizeLeaves();
    await showPageImmediate(state.currentPage);
  }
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
  document.querySelectorAll(".sidebar-tab").forEach((button) => {
    button.classList.toggle("active", button.dataset.sidebarTab === tab);
    button.setAttribute("aria-selected", String(button.dataset.sidebarTab === tab));
  });
  document.querySelectorAll("[data-sidebar-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.sidebarPanel !== tab;
  });
}

function openSettings() {
  state.settingsOpen = true;
  state.chromeHidden = false;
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
    hideChrome();
  }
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
  goToPage(Math.round(ratio * (BOOK.pages - 1)) + 1, { pushHistory: true, animate: false });
}

function showChrome() {
  state.chromeHidden = false;
  document.body.classList.remove("chrome-hidden");
  scheduleHideChrome();
}

function hideChrome() {
  if (state.sidebarOpen || state.settingsOpen || state.hoveringChrome || !els.hint.hidden) return;
  state.chromeHidden = true;
  document.body.classList.add("chrome-hidden");
}

function scheduleHideChrome() {
  clearTimeout(hideTimer);
  hideTimer = setTimeout(hideChrome, isMobile() ? 2600 : 1600);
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

function handleStageTap(event) {
  if (state.viewMode !== "page") return;
  if (spreadActive()) {
    const stage = els.bookStage.getBoundingClientRect();
    const x = event.clientX - stage.left;
    const mid = stage.width / 2;
    if (x < mid * 0.55) {
      turnBy(-1, false, pagePointFromEvent(event, els.paneLeft));
    } else if (x > mid + mid * 0.45) {
      turnBy(1, false, pagePointFromEvent(event, els.paneRight));
    } else toggleChrome();
    return;
  }
  const pointer = pagePointFromEvent(event);
  const ratio = pointer.x / Math.max(1, pointer.width);
  if (ratio < 0.28) turnBy(-1, false, pointer);
  else if (ratio > 0.72) turnBy(1, false, pointer);
  else toggleChrome();
}

function bindGestures() {
  els.bookRoom.addEventListener("pointerdown", (event) => {
    if (event.target.closest("a")) return;
    gesture = { x: event.clientX, y: event.clientY, t: Date.now() };
  });
  els.bookRoom.addEventListener("pointermove", (event) => {
    if (!gesture || state.viewMode !== "page" || state.turnStyle !== "book" || state.turning) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!flip.dragging && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.05) {
      flip.dragging = true;
      state.turning = true;
      const direction = dx < 0 ? 1 : -1;
      const pointer = pagePointFromEvent(event, spreadActive() ? (direction > 0 ? els.paneRight : els.paneLeft) : els.bookStage);
      prepareFlip(direction, pointer).then((ready) => {
        if (!ready) {
          flip.dragging = false;
          flip.pendingFinish = null;
          state.turning = false;
          nudge(direction);
          return;
        }
        els.bookStage.classList.add("is-dragging");
        if (flip.pendingFinish !== null) {
          const complete = flip.pendingFinish;
          flip.pendingFinish = null;
          finishFlip(complete).finally(() => { state.turning = false; });
        }
      });
    }
    if (flip.dragging && flip.prepared) {
      if (flip.usingCurl && curlEngine) {
        const point = pagePointFromEvent(event, turningPane());
        curlEngine.setTouch(point.x, point.y);
        curlEngine.render();
      } else {
        const width = Math.max(1, els.bookStage.clientWidth);
        const raw = flip.direction > 0 ? (gesture.x - event.clientX) / width : (event.clientX - gesture.x) / width;
        setFlipAngle((flip.direction > 0 ? -180 : 180) * Math.min(1, Math.max(0, raw * 1.15)));
      }
    }
  });
  els.bookRoom.addEventListener("pointerup", (event) => {
    if (!gesture) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    const dt = Date.now() - gesture.t;
    const start = gesture;
    gesture = null;
    if (flip.dragging) {
      ignoreClick = true;
      const width = Math.max(1, els.bookStage.clientWidth);
      const progress = flip.usingCurl && curlEngine ? curlEngine.progress() : Math.abs(dx) / width;
      const velocity = dx / Math.max(1, dt);
      const complete = progress > 0.32 || (flip.direction > 0 ? velocity < -0.35 : velocity > 0.35);
      if (flip.prepared) finishFlip(complete).finally(() => { state.turning = false; });
      else flip.pendingFinish = complete;
      return;
    }
    if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.15 && dt < 800) {
      ignoreClick = true;
      turnBy(start && dx < 0 ? 1 : -1);
    }
  });
  els.bookRoom.addEventListener("pointercancel", () => {
    gesture = null;
    if (flip.dragging && flip.prepared) {
      finishFlip(false).finally(() => { state.turning = false; });
    } else {
      flip.dragging = false;
    }
  });

  els.bookStage.addEventListener("pointermove", (event) => {
    if (state.viewMode !== "page" || state.turnStyle !== "book" || state.turning || flip.dragging) return;
    const rect = els.bookStage.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / Math.max(1, rect.width);
    const canNext = stepPage(state.currentPage, 1) !== state.currentPage;
    const canPrev = stepPage(state.currentPage, -1) !== state.currentPage;
    els.bookStage.classList.toggle("preview-next", ratio > (spreadActive() ? 0.78 : 0.78) && canNext);
    els.bookStage.classList.toggle("preview-prev", ratio < (spreadActive() ? 0.22 : 0.22) && canPrev);
  });
  els.bookStage.addEventListener("pointerleave", () => {
    if (!state.turning) els.bookStage.classList.remove("preview-next", "preview-prev");
  });

  els.bookStage.addEventListener("click", (event) => {
    if (ignoreClick) {
      ignoreClick = false;
      return;
    }
    if (window.getSelection()?.toString()) return;
    handleStageTap(event);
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
      const jumped = Math.abs(width - lastStageSize.w) > 36 || Math.abs(height - lastStageSize.h) > 36;
      lastStageSize = { w: width, h: height };
      if (jumped && (state.fitMode === "page" || state.fitMode === "width")) {
        setScale(measureScale(), state.fitMode);
      }
      syncCurlSize();
    }, 180);
  });

  window.addEventListener("popstate", () => {
    goToPage(new URLSearchParams(location.search).get("page"), { animate: false });
  });

  document.addEventListener("mousemove", (event) => {
    const y = event.clientY;
    state.hoveringChrome = y < 52 || Boolean(event.target.closest(".reader-chrome"));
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
  ensureCurl();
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
    lastStageSize = { w: els.stage.clientWidth, h: els.stage.clientHeight };
    updateFitButtons();
    if (state.viewMode === "page") await showPageImmediate(state.currentPage);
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
