#!/usr/bin/env python3
"""Build the v0.3 PDF on macOS without paid APIs (Chrome and pinned pypdf via uv).

The Markdown subset is intentionally narrow: page breaks, h1–h2, plain
paragraphs, lists, tables, blockquotes, code, emphasis and links.
Usage: python3 scripts/build_v03.py (optionally CHROME_BIN=/path/to/chrome)
"""
from __future__ import annotations

import html
import os
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "editions/v0.3/revision.md"
V02 = ROOT / "AI原生游戏引擎设计-从调度能力边界到可审计智能体-v0.2.pdf"
V03 = ROOT / "AI原生游戏引擎设计-从调度能力边界到可审计智能体-v0.3.pdf"
CHROME = os.environ.get("CHROME_BIN", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")

STYLE = '''
@page { size: A5; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; color: #242b30; background: white; }
body { font-family: "Songti SC", "STSong", "Noto Serif CJK SC", serif;
       font-size: 10.3pt; line-height: 1.46; }
.page { position: relative; width: 148mm; height: 210mm; padding: 12.5mm 13mm 15mm;
        break-inside: avoid; break-after: page; }
.page:last-child { break-after: auto; }
.running { display: flex; justify-content: space-between; font-family: "PingFang SC", sans-serif;
           color: #65727b; font-size: 8pt; border-bottom: .75pt solid #cbd5db;
           padding-bottom: 2mm; margin-bottom: 4.3mm; letter-spacing: .02em; }
.content { display: flow-root; }
h1, h2 { font-family: "PingFang SC", "Noto Sans CJK SC", sans-serif; color: #182f3b; margin: 0; }
h1 { font-size: 17.5pt; line-height: 1.25; font-weight: 600; margin-bottom: 3.5mm; }
h2 { font-size: 12pt; line-height: 1.4; margin: 3.1mm 0 1.5mm; font-weight: 600; }
p { margin: 0 0 2.15mm; text-align: justify; text-indent: 2em; overflow-wrap: break-word; }
strong { font-weight: 700; color: #152a34; }
blockquote { margin: 2.5mm 0 0; border-left: 1.5pt solid #6d929c; background: #eef4f5;
             padding: 1.6mm 3mm; font-family: "PingFang SC", sans-serif;
             font-size: 9.8pt; line-height: 1.46; }
blockquote p { text-indent: 0; margin: 0; }
ul, ol { margin: 2mm 0 2.25mm; padding-left: 5mm; }
li { padding-left: 1mm; margin: 0 0 .75mm; overflow-wrap: break-word; }
table { width: 100%; border-collapse: collapse; margin: 2.4mm 0; font-size: 9.1pt;
        line-height: 1.36; table-layout: auto; font-family: "PingFang SC", sans-serif; }
th { text-align: left; font-weight: 600; background: #e6eff2; color: #223d49; }
th, td { padding: 1.2mm 1.65mm; border-bottom: .65pt solid #cbd5db; vertical-align: top; }
tr:last-child td { border-bottom: .8pt solid #adbcc3; }
code { font-family: "Menlo", "PingFang SC", monospace; font-size: .92em; color: #304951; }
pre { white-space: pre-wrap; background: #f2f5f5; border: .6pt solid #d4dee2; padding: 2mm;
      margin: 2.4mm 0; font-size: 8.8pt; line-height: 1.45; }
a { color: #315f77; text-decoration: underline; text-underline-offset: .12em; overflow-wrap: anywhere; }
footer { position: absolute; left: 13mm; right: 13mm; bottom: 7mm; text-align: right;
         font-family: "PingFang SC", sans-serif; font-size: 8pt; color: #65727b;
         padding-top: 2.5mm; border-top: .65pt solid #cbd5db; }
.cover .running { margin-bottom: 13mm; }
.cover h1 { font-size: 24pt; }
.cover h2 { margin-top: 0; font-size: 15pt; margin-bottom: 7mm; }
.cover p:nth-of-type(1), .cover p:nth-of-type(2) { text-indent: 0; text-align: left;
  font-family: "PingFang SC", sans-serif; color: #526875; margin-bottom: 3mm; }
.cover p:nth-of-type(2) { margin-bottom: 9mm; }
.references { font-size: 10.15pt; line-height: 1.51; }
.references li { margin-bottom: 2mm; }
.references h1 { margin-bottom: 4mm; }
.references h2 { margin-top: 3mm; }
'''


def inline(s: str) -> str:
    # Fresh output is escaped; only explicitly parsed Markdown creates markup.
    s = html.escape(s, quote=True)
    s = re.sub(r"\[([^\[\]\n]+)\]\((https://[^\s)]+)\)", r'<a href="\2">\1</a>', s)
    s = re.sub(r"`([^`]+)`", r"<code>\1</code>", s)
    s = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", s)
    s = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<em>\1</em>", s)
    return s


def render_page(s: str) -> str:
    out = []
    lines = s.strip().splitlines()
    i = 0
    while i < len(lines):
        line = lines[i]
        if not line.strip():
            i += 1
            continue
        if line.startswith("``` ") or line.startswith("```"):
            i += 1
            chunk = []
            while i < len(lines) and not lines[i].startswith("```"):
                chunk.append(lines[i]); i += 1
            out.append("<pre><code>" + html.escape("\n".join(chunk)) + "</code></pre>")
            i += 1
        elif line.startswith("| "):
            rows = []
            while i < len(lines) and lines[i].startswith("| "):
                rows.append([x.strip() for x in lines[i].strip().strip("|").split("|")]); i += 1
            out.append("<table><thead><tr>" + "".join("<th>" + inline(x) + "</th>" for x in rows[0]) + "</tr></thead><tbody>")
            for row in rows[1:]:
                out.append("<tr>" + "".join("<td>" + inline(x) + "</td>" for x in row) + "</tr>")
            out.append("</tbody></table>")
        elif line.startswith("- ") or re.match(r"\d+\. ", line):
            ordered = not line.startswith("- ")
            tag = "ol" if ordered else "ul"
            pattern = r"^\d+\. " if ordered else r"^- "
            out.append(f"<{tag}>")
            while i < len(lines) and re.match(pattern, lines[i]):
                out.append("<li>" + inline(re.sub(pattern, "", lines[i])) + "</li>"); i += 1
            out.append(f"</{tag}>")
        elif line.startswith("# "):
            out.append("<h1>" + inline(line[2:]) + "</h1>"); i += 1
        elif line.startswith("## "):
            out.append("<h2>" + inline(line[3:]) + "</h2>"); i += 1
        elif line.startswith("> "):
            out.append("<blockquote><p>" + inline(line[2:]) + "</p></blockquote>"); i += 1
        else:
            chunk = [line]; i += 1
            while i < len(lines) and lines[i].strip() and not lines[i].startswith(("# ", "## ", "> ", "| ", "- ", "```")) and not re.match(r"\d+\. ", lines[i]):
                chunk.append(lines[i]); i += 1
            out.append("<p>" + inline(" ".join(chunk)) + "</p>")
    return "\n".join(out)


def main() -> None:
    chapters = SOURCE.read_text().split("\n<!-- page -->\n")
    pages = []
    for i, chapter in enumerate(chapters):
        n = i + 157
        classes = "page" + (" cover" if i == 0 else " references" if n >= 173 else "")
        pages.append(f'<section class="{classes}" data-page="{n}"><header class="running"><span>AI 原生游戏引擎设计</span><span>v0.3　年末增补</span></header><article class="content">{render_page(chapter)}</article><footer>增补 · {n}</footer></section>')
    document = f'<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>AI 原生游戏引擎设计 · 2026 年末增补</title><style>{STYLE}</style></head><body>{"".join(pages)}</body></html>'
    # Check each fixed A5 page has at least 1 mm between content and footer.
    # Headless Chrome dump-dom does not access the user's profile or sessions.
    check_js = '''<script>document.fonts.ready.then(()=>{const failures=[...document.querySelectorAll('.page')].filter(p=>p.querySelector('.content').getBoundingClientRect().bottom+4>p.querySelector('footer').getBoundingClientRect().top).map(p=>p.dataset.page+':'+Math.round(p.querySelector('.content').getBoundingClientRect().bottom-p.querySelector('footer').getBoundingClientRect().top));document.body.dataset.layoutCheck=failures.length?failures.join(','):'ok';})</script>'''
    with tempfile.TemporaryDirectory(prefix="ainge-v03-") as d:
        temp = Path(d)
        html_path = temp / "supplement.html"
        html_path.write_text(document)
        check_path = temp / "check.html"
        check_path.write_text(document.replace("</body>", check_js + "</body>"))
        chrome = [CHROME, "--headless", "--no-first-run", "--disable-features=Translate", f"--user-data-dir={temp / 'profile'}"]
        check = subprocess.run(chrome + ["--dump-dom", "--virtual-time-budget=4000", check_path.as_uri()], capture_output=True, text=True, check=True).stdout
        status = re.search(r'data-layout-check="([^"]+)"', check)
        if not status or status.group(1) != "ok":
            raise SystemExit(f"Page layout overflow/unverified: {status.group(1) if status else 'missing result'}")
        supplement = temp / "supplement.pdf"
        subprocess.run(chrome + ["--no-pdf-header-footer", f"--print-to-pdf={supplement}", html_path.as_uri()], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        subprocess.run(["uv", "run", "--no-project", "--with", "pypdf==7.4.2", "--", "python", str(ROOT / "scripts/merge_v03.py"), str(V02), str(supplement), str(V03), str(len(chapters))], check=True)
        print(f"v0.3 rebuilt at {V03.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
