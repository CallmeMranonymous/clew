"""Sentence splitting with character offsets, and turning raw documents into clean text."""

from __future__ import annotations

import html
import io
import re
from dataclasses import dataclass
from html.parser import HTMLParser


@dataclass(frozen=True)
class Sentence:
    i: int
    start: int
    end: int
    text: str


# Abbreviations that end with a period but do not end a sentence.
_ABBR = {"mr", "mrs", "ms", "dr", "st", "co", "inc", "ltd", "corp", "jr", "sr", "no", "vs", "u.s", "u.k", "e.g", "i.e", "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec"}
_END = re.compile(r'([.!?])(["”’)\]]*)\s+(?=["“‘(\[]?[A-Z0-9])')


def split_sentences(text: str) -> list[Sentence]:
    out: list[Sentence] = []
    start = 0
    for m in _END.finditer(text):
        word = re.search(r"([A-Za-z.]+)$", text[start : m.start()])
        if m.group(1) == "." and word and word.group(1).lower().rstrip(".") in _ABBR:
            continue
        end = m.end(2) if m.group(2) else m.end(1)
        _push(out, text, start, end)
        start = m.end()
    _push(out, text, start, len(text))
    return out


def _push(out: list[Sentence], text: str, a: int, b: int) -> None:
    seg = text[a:b]
    lead = len(seg) - len(seg.lstrip())
    seg = seg.strip()
    if seg:
        out.append(Sentence(len(out), a + lead, a + lead + len(seg), seg))


def sentence_at(sentences: list[Sentence], offset: int) -> Sentence | None:
    for s in sentences:
        if s.start <= offset < s.end:
            return s
    return None


class _Text(HTMLParser):
    SKIP = {"script", "style", "nav", "footer", "header", "aside", "noscript", "form", "svg"}
    BLOCK = {"p", "div", "br", "li", "h1", "h2", "h3", "h4", "article", "section", "blockquote", "tr"}

    def __init__(self) -> None:
        super().__init__()
        self.parts: list[str] = []
        self.skip = 0
        self.title = ""
        self._in_title = False
        self.meta: dict[str, str] = {}

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in self.SKIP:
            self.skip += 1
        if tag == "title":
            self._in_title = True
        if tag == "meta":
            k = a.get("property") or a.get("name")
            if k and a.get("content"):
                self.meta[k.lower()] = a["content"]
        if tag in self.BLOCK:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in self.SKIP and self.skip:
            self.skip -= 1
        if tag == "title":
            self._in_title = False
        if tag in self.BLOCK:
            self.parts.append("\n")

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        elif not self.skip:
            self.parts.append(data)


@dataclass
class Extracted:
    text: str
    title: str | None = None
    published_at: str | None = None
    publisher: str | None = None


def normalize(text: str) -> str:
    text = html.unescape(text).replace("\r\n", "\n").replace(" ", " ")
    paras = [re.sub(r"[ \t]+", " ", p).strip() for p in re.split(r"\n\s*\n|\n", text)]
    # Keep paragraphs that read like prose; drop menu crumbs.
    paras = [p for p in paras if len(p) > 40 or p.endswith((".", "?", "!"))]
    return "\n\n".join(paras)


def from_html(raw: str) -> Extracted:
    p = _Text()
    p.feed(raw)
    m = p.meta
    return Extracted(
        text=normalize("".join(p.parts)),
        title=(m.get("og:title") or p.title or "").strip() or None,
        published_at=(m.get("article:published_time") or m.get("date") or m.get("pubdate") or "")[:10] or None,
        publisher=m.get("og:site_name"),
    )


def from_pdf(data: bytes) -> Extracted:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    text = "\n\n".join((page.extract_text() or "") for page in reader.pages)
    info = reader.metadata or {}
    return Extracted(text=normalize(text), title=(info.get("/Title") or None))


def from_upload(name: str, data: bytes) -> Extracted:
    lower = name.lower()
    if lower.endswith(".pdf"):
        return from_pdf(data)
    raw = data.decode("utf-8", errors="replace")
    if lower.endswith((".html", ".htm")):
        return from_html(raw)
    text = normalize(raw)
    first = text.split("\n", 1)[0].lstrip("# ").strip()
    return Extracted(text=text, title=first[:160] if first else None)
