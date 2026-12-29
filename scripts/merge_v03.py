"""Append the supplement using unchanged page content streams (pypdf 7.4.2)."""
import os
import pathlib
import sys
import tempfile
from pypdf import PdfReader, PdfWriter


def content_bytes(page):
    contents = page.get_contents()
    return contents.get_data() if contents else b""


def annotations(page):
    value = page.get("/Annots")
    return list(value.get_object()) if value is not None else []


def main() -> None:
    original, supplement, output = map(pathlib.Path, sys.argv[1:4])
    expected = int(sys.argv[4])
    if original.resolve() == output.resolve():
        raise ValueError("Original edition must never be overwritten")
    old = PdfReader(original)
    new = PdfReader(supplement)
    assert len(old.pages) == 156
    assert len(new.pages) == expected, ("Supplement page count", len(new.pages))
    writer = PdfWriter(clone_from=original)
    writer.append(new, outline_item="2026 年末增补（v0.3）", import_outline=True)
    writer.add_metadata({"/Title": "AI 原生游戏引擎设计 · v0.3", "/Subject": "v0.2 原书及 2026 年末增补"})
    with tempfile.NamedTemporaryFile(prefix=".v03-", suffix=".pdf", dir=output.parent, delete=False) as temp:
        temp_path = pathlib.Path(temp.name)
        writer.write(temp)
    try:
        merged = PdfReader(temp_path)
        assert len(merged.pages) == len(old.pages) + len(new.pages)
        for index, (src, dest) in enumerate(zip([*old.pages, *new.pages], merged.pages), 1):
            assert src.mediabox == dest.mediabox, ("Page dimensions", index)
            assert src.cropbox == dest.cropbox, ("Crop dimensions", index)
            assert content_bytes(src) == content_bytes(dest), ("Content stream changed", index)
            assert len(annotations(src)) == len(annotations(dest)), ("Annotations", index)
        # A successful rebuild replaces only the generated version.
        os.replace(temp_path, output)
    finally:
        temp_path.unlink(missing_ok=True)
    print(f"Verified {len(old.pages)} original and {expected} supplement page content streams and annotation counts; total {len(merged.pages)} pages.")


if __name__ == "__main__":
    main()
