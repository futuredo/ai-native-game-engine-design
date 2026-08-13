import * as pdfjsLib from "./vendor/pdf.min.mjs";
import { BOOK, ALL_SECTIONS } from "./book-data.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.mjs", import.meta.url).href;

const state = {
  pdf: null,
  currentPage: Math.min(BOOK.pages, Math.max(1, Number(new URLSearchParams(location.search).get("page")) || 1)),
  scale: 1,
  baseViewport: null,
  rendered: new Map(),
  rendering: new Set(),
  visible: new Set(),
  fitMode: true,
};

const els = {
  shell: document.querySelector("#reader-shell"),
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
  progressBar: document.querySelector("#progress-bar"),
  progressLabel: document.querySelector("#progress-label"),
  zoomLabel: document.querySelector("#zoom-label"),
  zoomIn: document.querySelector("#zoom-in"),
  zoomOut: document.querySelector("#zoom-out"),
  fitWidth: document.querySelector("#fit-width"),
  actualSize: document.querySelector("#actual-size"),
  fullscreen: document.querySelector("#fullscreen"),
  mobilePrevious: document.querySelector("#mobile-previous"),
  mobileNext: document.querySelector("#mobile-next"),
  error: document.querySelector("#error-toast"),
};

let pageObserver;
let resizeTimer;
let scrollTimer;

function createOutlineLink(item, className = "") {
  const anchor = document.createElement("a");
  anchor.href = `?page=${item.page}`;
  anchor.className = `outline-link ${className}`.trim();
  anchor.dataset.page = item.page;
  anchor.textContent = item.title;
  anchor.addEventListener("click", (event) => {
    event.preventDefault();
    goToPage(item.page, true);
    closeMobileSidebar();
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
  els.pageLabel.textContent = `第 ${state.currentPage} / ${BOOK.pages} 页`;
  els.mobilePageLabel.textContent = `${state.currentPage} / ${BOOK.pages}`;
  els.progressLabel.textContent = `${percent}%`;
  els.progressBar.style.width = `${percent}%`;
  updateChapterNavigation();
}

function pageElement(pageNumber) {
  return els.pages.querySelector(`.pdf-page[data-page="${pageNumber}"]`);
}

function measureScale() {
  if (!state.baseViewport) return 1;
  const mobileGutter = matchMedia("(max-width: 760px)").matches ? 22 : 92;
  const availableWidth = Math.max(320, els.stage.clientWidth - mobileGutter);
  return Math.min(1.38, availableWidth / state.baseViewport.width);
}

function setPageDimensions() {
  if (!state.baseViewport) return;
  const width = state.baseViewport.width * state.scale;
  const height = state.baseViewport.height * state.scale;
  document.querySelectorAll(".pdf-page").forEach((element) => {
    element.style.width = `${width}px`;
    element.style.height = `${height}px`;
  });
  els.zoomLabel.textContent = `${Math.round(state.scale * 100)}%`;
}

function setScale(scale, fitMode = false) {
  state.fitMode = fitMode;
  state.scale = Math.min(2, Math.max(0.55, scale));
  els.fitWidth.classList.toggle("active", fitMode);
  els.actualSize.classList.toggle("active", !fitMode && Math.abs(state.scale - 1) < 0.02);
  setPageDimensions();
  state.rendered.clear();
  document.querySelectorAll(".pdf-page").forEach((element) => {
    element.replaceChildren();
    element.classList.add("loading");
  });
  [...state.visible].forEach(renderPage);
}

async function renderPage(pageNumber) {
  if (!state.pdf || state.rendering.has(pageNumber)) return;
  const key = `${pageNumber}@${state.scale.toFixed(3)}`;
  if (state.rendered.get(pageNumber) === key) return;
  const element = pageElement(pageNumber);
  if (!element) return;

  state.rendering.add(pageNumber);
  try {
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

    if (`${pageNumber}@${state.scale.toFixed(3)}` !== key) return;
    const textLayer = document.createElement("div");
    textLayer.className = "textLayer";
    try {
      const textContent = await page.getTextContent();
      const layer = new pdfjsLib.TextLayer({ textContentSource: textContent, container: textLayer, viewport });
      await layer.render();
    } catch (textError) {
      console.warn("Text layer unavailable", textError);
    }

    element.replaceChildren(canvas, textLayer);
    element.classList.remove("loading");
    state.rendered.set(pageNumber, key);
  } catch (error) {
    showError(`第 ${pageNumber} 页渲染失败，请刷新重试。`);
    console.error(error);
  } finally {
    state.rendering.delete(pageNumber);
  }
}

function observePages() {
  pageObserver?.disconnect();
  pageObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      const page = Number(entry.target.dataset.page);
      if (entry.isIntersecting) {
        state.visible.add(page);
        renderPage(page);
      } else {
        state.visible.delete(page);
      }
    });
  }, { root: els.stage, rootMargin: "120% 0px", threshold: 0.01 });
  document.querySelectorAll(".pdf-page").forEach((page) => pageObserver.observe(page));
}

function createPagePlaceholders() {
  const fragment = document.createDocumentFragment();
  for (let page = 1; page <= state.pdf.numPages; page += 1) {
    const element = document.createElement("article");
    element.className = "pdf-page loading";
    element.dataset.page = page;
    element.setAttribute("aria-label", `第 ${page} 页`);
    fragment.append(element);
  }
  els.pages.append(fragment);
  setPageDimensions();
  observePages();
}

function goToPage(page, pushHistory = false) {
  const target = Math.min(BOOK.pages, Math.max(1, Number(page) || 1));
  const element = pageElement(target);
  if (!element) return;
  element.scrollIntoView({ block: "start", behavior: pushHistory ? "smooth" : "instant" });
  state.currentPage = target;
  updateStatus();
  const url = new URL(location.href);
  url.searchParams.set("page", target);
  history[pushHistory ? "pushState" : "replaceState"]({}, "", url);
}

function updateCurrentPageFromScroll() {
  const stageRect = els.stage.getBoundingClientRect();
  const probe = stageRect.top + Math.min(160, stageRect.height * 0.25);
  let closest = state.currentPage;
  let distance = Infinity;
  document.querySelectorAll(".pdf-page").forEach((element) => {
    const rect = element.getBoundingClientRect();
    const value = Math.abs(rect.top - probe);
    if (value < distance) {
      distance = value;
      closest = Number(element.dataset.page);
    }
  });
  if (closest !== state.currentPage) {
    state.currentPage = closest;
    updateStatus();
    const url = new URL(location.href);
    url.searchParams.set("page", closest);
    history.replaceState({}, "", url);
  }
}

function closeMobileSidebar() {
  els.shell.classList.remove("mobile-sidebar-open");
  els.backdrop.hidden = true;
  els.menu.setAttribute("aria-expanded", "false");
}

function toggleSidebar() {
  if (matchMedia("(max-width: 760px)").matches) {
    const open = els.shell.classList.toggle("mobile-sidebar-open");
    els.backdrop.hidden = !open;
    els.menu.setAttribute("aria-expanded", String(open));
  } else {
    const collapsed = els.shell.classList.toggle("sidebar-collapsed");
    els.menu.setAttribute("aria-expanded", String(!collapsed));
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state.fitMode) setScale(measureScale(), true);
    }, 230);
  }
}

function showError(message) {
  els.error.textContent = message;
  els.error.hidden = false;
  setTimeout(() => { els.error.hidden = true; }, 7000);
}

function bindControls() {
  els.menu.addEventListener("click", toggleSidebar);
  els.closeSidebar.addEventListener("click", () => {
    if (matchMedia("(max-width: 760px)").matches) closeMobileSidebar();
    else toggleSidebar();
  });
  els.backdrop.addEventListener("click", closeMobileSidebar);
  els.previousChapter.addEventListener("click", () => goToPage(ALL_SECTIONS[currentSectionIndex() - 1]?.page, true));
  els.nextChapter.addEventListener("click", () => goToPage(ALL_SECTIONS[currentSectionIndex() + 1]?.page, true));
  els.zoomIn.addEventListener("click", () => setScale(state.scale + 0.12));
  els.zoomOut.addEventListener("click", () => setScale(state.scale - 0.12));
  els.fitWidth.addEventListener("click", () => setScale(measureScale(), true));
  els.actualSize.addEventListener("click", () => setScale(1));
  els.mobilePrevious.addEventListener("click", () => goToPage(state.currentPage - 1, true));
  els.mobileNext.addEventListener("click", () => goToPage(state.currentPage + 1, true));
  els.fullscreen.addEventListener("click", async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { showError("当前浏览器不支持全屏阅读。 "); }
  });
  els.stage.addEventListener("scroll", () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(updateCurrentPageFromScroll, 80);
  }, { passive: true });
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state.fitMode) setScale(measureScale(), true);
    }, 180);
  });
  window.addEventListener("popstate", () => goToPage(new URLSearchParams(location.search).get("page"), false));
  document.addEventListener("keydown", (event) => {
    if (event.target.closest("button, a, input, textarea, select")) return;
    if (event.key === "ArrowLeft") goToPage(ALL_SECTIONS[currentSectionIndex() - 1]?.page, true);
    if (event.key === "ArrowRight") goToPage(ALL_SECTIONS[currentSectionIndex() + 1]?.page, true);
    if (event.key.toLowerCase() === "j") goToPage(state.currentPage + 1, true);
    if (event.key.toLowerCase() === "k") goToPage(state.currentPage - 1, true);
  });
}

async function init() {
  buildOutline();
  bindControls();
  updateStatus();
  try {
    const loadingTask = pdfjsLib.getDocument({ url: BOOK.pdf });
    state.pdf = await loadingTask.promise;
    const firstPage = await state.pdf.getPage(1);
    state.baseViewport = firstPage.getViewport({ scale: 1 });
    state.scale = measureScale();
    state.fitMode = true;
    createPagePlaceholders();
    els.loading.hidden = true;
    requestAnimationFrame(() => goToPage(state.currentPage, false));
  } catch (error) {
    els.loading.innerHTML = `<strong>无法载入 PDF</strong><small>请确认 book.pdf 与网站文件在同一目录。</small>`;
    showError("PDF 载入失败。请检查部署文件或网络连接。 ");
    console.error(error);
  }
}

init();
