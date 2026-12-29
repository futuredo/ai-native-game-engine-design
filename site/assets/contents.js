import { BOOK } from "./book-data.js";

try {
  const prefs = JSON.parse(
    localStorage.getItem(`ai-native-reader:${BOOK.version}`)
      || localStorage.getItem("ai-native-reader:0.2")
      || localStorage.getItem("ai-native-reader")
      || "{}"
  );
  const lastPage = Number(prefs.lastPage);
  if (lastPage > 1 && lastPage <= BOOK.pages) {
    const href = `reader.html?page=${lastPage}`;
    const start = document.querySelector("#start-reading");
    const nav = document.querySelector("#nav-reading");
    if (start) {
      start.href = href;
      start.textContent = `继续阅读 · 第 ${lastPage} 页`;
    }
    if (nav) {
      nav.href = href;
      nav.textContent = "继续阅读";
    }
  }
} catch {
  /* ignore broken local progress */
}

const list = document.querySelector("#contents-list");

const link = (item, className = "") => {
  const anchor = document.createElement("a");
  anchor.href = `reader.html?page=${item.page}`;
  anchor.className = className;
  anchor.innerHTML = `<span>${item.title}</span><small>第 ${item.page} 页</small>`;
  return anchor;
};

const prelim = document.createElement("div");
prelim.className = "contents-prelim";
BOOK.prelim.slice(1).forEach((item) => prelim.append(link(item)));
list.append(prelim);

const renderPart = (part, index) => {
  const section = document.createElement("section");
  section.className = "part-block";
  const number = String(index + 1).padStart(2, "0");
  const heading = document.createElement("div");
  heading.className = "part-heading";
  heading.innerHTML = `<span>${number}</span><a href="reader.html?page=${part.page}">${part.title}</a>`;
  const chapters = document.createElement("div");
  chapters.className = "chapter-links";
  part.chapters.forEach((chapter) => chapters.append(link(chapter)));
  section.append(heading, chapters);
  list.append(section);
};

const originalParts = BOOK.parts.filter((part) => part.page < BOOK.appendices[0].page);
originalParts.forEach(renderPart);

const appendix = document.createElement("section");
appendix.className = "part-block appendix-block";
appendix.innerHTML = `<div class="part-heading"><span>A—F</span><strong>附录与版本说明</strong></div>`;
const appendixLinks = document.createElement("div");
appendixLinks.className = "chapter-links";
BOOK.appendices.forEach((item) => appendixLinks.append(link(item)));
appendix.append(appendixLinks);
list.append(appendix);

BOOK.parts.filter((part) => part.page > BOOK.appendices[BOOK.appendices.length - 1].page).forEach((part, i) => renderPart(part, originalParts.length + i));
