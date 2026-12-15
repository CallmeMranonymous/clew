"""Grounded extraction: article text in, sourced facts out.

Three passes, each narrower than the last:

1. Propose (LLM). The model reads numbered sentences and names entities and relations, each tied to
   one sentence and the exact phrase in it that states the relation.
2. Ground (code). A relation survives only if its sentence exists, its phrase is a substring of that
   sentence, both entities are named in the article, and the entity types fit the relation.
3. Verify (LLM). A separate yes/no check per relation: does this sentence, on its own, state this?

What is dropped is counted, never silently patched. Nothing here invents a relation the text does
not state, and every kept relation carries the sentence as its quote and the phrase's offsets.
"""

from __future__ import annotations

import asyncio
import json
import re
from dataclasses import dataclass, field

from selfgraph.ids import entity_id

from . import llm
from .config import settings
from .ontology import ENTITY_TYPES, REL_BY_TYPE, prompt_catalog
from .text import Sentence, split_sentences


@dataclass
class Entity:
    id: str
    type: str
    name: str
    aliases: list[str] = field(default_factory=list)


@dataclass
class Fact:
    from_id: str
    rel: str
    to_id: str
    sentence: Sentence
    phrase_start: int
    phrase_end: int
    valid_from: str | None = None
    valid_to: str | None = None
    ended: bool = False


@dataclass
class Correction:
    """A retraction. Names are resolved when it is written, against every entity stored by then."""

    from_name: str
    rel: str
    to_name: str
    sentence: Sentence
    replaced_by: tuple[str, str, str] | None = None  # (from name, rel, to name)


@dataclass
class ExtractionResult:
    entities: dict[str, Entity]
    facts: list[Fact]
    corrections: list[Correction]
    dropped: dict[str, int]
    mentions: dict[str, list[int]] = field(default_factory=dict)  # entity id -> sentence indices


SYSTEM = """You extract facts from news articles for an intelligence graph that professionals audit.
Precision matters more than recall: a wrong fact is worse than a missing one.

Rules:
- Only extract a relation the given sentence states. Do not infer new facts, do not combine facts from two sentences, do not use outside knowledge.
- Do resolve references: pronouns, "the company", "its vessels" (→ the company was affected), and an unnamed "an inquiry" or "the fire"
  in an article about one incident refer to that incident. Resolving a reference is not inference.
- Extract every relation the ontology covers that a sentence states, including events: who was affected by, investigated, announced or sued.
- "phrase" must be copied character for character from that sentence: the shortest span that states the relation.
- A role that the sentence says has ended (e.g. "former CEO", "stepped down", "replacing X") is still a relation: set "ended": true for the person who left, and only that.
  A person being replaced is NOT the new holder of the role.
- Proposed, rumoured, denied or planned deals are not facts. "Weighing a bid" is not ACQUIRED. A denial is not a relation.
- Use the entity's full name as it appears in the article. If an entity matches one in KNOWN ENTITIES, use that exact name.
- Pronouns and short forms ("the company", "Kesselring") refer to an entity: use its full name.
- Dates (YYYY-MM-DD, YYYY-MM or YYYY): "valid_from" is when the relation began. Use a date the sentence states; if the sentence reports it
  beginning now (appointed, completed, signed, opened, filed, broke out), use the publication date; if it began at an unstated time, null.
  "valid_to" only when the sentence states when it ended; for an ended role reported now, the publication date.
- Corrections: if the article says an earlier report was wrong (e.g. "corrected", "did not", "erroneously reported"), add it to "corrections"
  with the wrong relation it retracts, and in "replaced_by" the correct relation if the article states one (also list that one in "relations").

Reply with one JSON object:
{"entities": [{"name": str, "type": EntityType, "aliases": [str]}],
 "relations": [{"from": name, "rel": RelationType, "to": name, "sentence": int, "phrase": str, "valid_from": str|null, "valid_to": str|null, "ended": bool}],
 "corrections": [{"from": name, "rel": RelationType, "to": name, "sentence": int, "replaced_by": {"from": name, "rel": RelationType, "to": name} | null}]}"""


VERIFY_SYSTEM = """You check extracted facts against their source sentence. For each item, answer whether the sentence,
read on its own (with the article title for context), explicitly states the relation between exactly these two entities in the stated direction,
under the given definition. Ended roles count as stated if the item says ended=true and the sentence says the role ended.
References in the sentence (pronouns, "its", "the company", an unnamed "the fire" or "an inquiry") may be resolved using the
preceding context; resolving a reference is fine, but the relation itself must be in the sentence. Hedged, proposed, denied or inferred relations are not stated. Reply with JSON: {"verdicts": [{"i": int, "stated": bool}]}"""


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip().lower()


def _named_in(name: str, aliases: list[str], body_l: str) -> bool:
    for n in [name, *aliases]:
        n = _norm(n)
        if n and n in body_l:
            return True
    # A multi-word name whose distinctive last word appears ("Kesselring", "Corvane").
    parts = [p for p in re.split(r"[\s\-]+", _norm(name)) if len(p) > 3]
    return any(re.search(rf"\b{re.escape(p)}\b", body_l) for p in parts[:1] + parts[-1:])


def _date(v) -> str | None:
    if not isinstance(v, str):
        return None
    m = re.fullmatch(r"(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?", v.strip())
    if not m:
        return None
    y, mo, d = m.group(1), m.group(2) or "01", m.group(3) or "01"
    return f"{y}-{mo}-{d}"


class Resolver:
    """Maps names to entity ids: known entities first (exact name or alias), then a new id."""

    def __init__(self, known: list[Entity]) -> None:
        self.by_name: dict[str, Entity] = {}
        for e in known:
            self.add(e)

    def add(self, e: Entity) -> None:
        for n in [e.name, *e.aliases]:
            self.by_name.setdefault(_norm(n), e)

    def resolve(self, name: str, type_: str | None, aliases: list[str] | None = None) -> Entity | None:
        hit = self.by_name.get(_norm(name))
        if hit is None:
            for a in aliases or []:
                hit = self.by_name.get(_norm(a))
                if hit:
                    break
        if hit is not None:
            return hit
        if type_ not in ENTITY_TYPES:
            return None
        e = Entity(id=entity_id(type_, name), type=type_, name=name.strip(), aliases=[a for a in aliases or [] if a.strip()])
        self.add(e)
        return e


WINDOW = 45  # sentences per proposal call; long articles are read in windows, in parallel
VERIFY_BATCH = 30


def _relevant(known: list[Entity], body_l: str, limit: int = 150) -> list[Entity]:
    """Known entities this article plausibly names: hints for consistent names across articles."""
    out = [e for e in known if _named_in(e.name, e.aliases, body_l)]
    return out[:limit]


async def _propose(doc: dict, sents: list[Sentence], known_lines: str) -> dict:
    numbered = "\n".join(f"[{s.i}] {s.text}" for s in sents)
    user = (
        f"{prompt_catalog()}\n\nKNOWN ENTITIES:\n{known_lines or '(none yet)'}\n\n"
        f"ARTICLE\nTitle: {doc['title']}\nPublisher: {doc['publisher']}\nPublished: {doc['published_at']}\n\n{numbered}"
    )
    out = await llm.complete(settings().extract_model, [{"role": "system", "content": SYSTEM}, {"role": "user", "content": user}], json_mode=True, max_tokens=6000)
    return llm.parse_json(out["content"])


async def extract(doc: dict, known: list[Entity]) -> ExtractionResult:
    body: str = doc["body"]
    body_l = _norm(body)
    sents = split_sentences(body)
    dropped: dict[str, int] = {}

    def drop(why: str) -> None:
        dropped[why] = dropped.get(why, 0) + 1

    hints = _relevant(known, body_l)
    known_lines = "\n".join(f"- {e.name} ({e.type})" + (f" aka {', '.join(e.aliases)}" if e.aliases else "") for e in hints)
    windows = [sents[i : i + WINDOW] for i in range(0, len(sents), WINDOW)] or [[]]
    results = await asyncio.gather(*(_propose(doc, w, known_lines) for w in windows), return_exceptions=True)
    raw: dict = {"entities": [], "relations": [], "corrections": []}
    for r in results:
        if isinstance(r, BaseException) or not isinstance(r, dict):
            drop("unparseable_reply")
            continue
        for k in raw:
            raw[k] += [x for x in r.get(k) or [] if isinstance(x, dict)]

    resolver = Resolver(known)
    declared: dict[str, tuple[str, list[str]]] = {}
    for e in raw.get("entities") or []:
        if isinstance(e, dict) and isinstance(e.get("name"), str):
            declared[_norm(e["name"])] = (e.get("type"), [a for a in e.get("aliases") or [] if isinstance(a, str)])

    entities: dict[str, Entity] = {}

    def ent(name) -> Entity | None:
        if not isinstance(name, str) or not name.strip():
            return None
        type_, aliases = declared.get(_norm(name), (None, []))
        e = resolver.resolve(name, type_, aliases)
        if e is None:
            drop("unknown_entity_type")
            return None
        if not _named_in(e.name, e.aliases + [name], body_l):
            drop("entity_not_in_text")
            return None
        entities[e.id] = e
        return e

    candidates: list[Fact] = []
    seen: set[tuple] = set()
    for r in raw.get("relations") or []:
        if not isinstance(r, dict):
            continue
        rel = REL_BY_TYPE.get(str(r.get("rel", "")).upper())
        if rel is None:
            drop("unknown_relation")
            continue
        i = r.get("sentence")
        if not isinstance(i, int) or not 0 <= i < len(sents):
            drop("bad_sentence_index")
            continue
        s = sents[i]
        phrase = r.get("phrase") if isinstance(r.get("phrase"), str) else ""
        at = s.text.find(phrase) if phrase else -1
        if at < 0 and phrase:
            at = s.text.lower().find(phrase.lower())
        if at < 0:
            drop("phrase_not_in_sentence")
            continue
        a, b = ent(r.get("from")), ent(r.get("to"))
        if a is None or b is None:
            continue
        if a.id == b.id:
            drop("self_relation")
            continue
        if a.type not in rel.from_types or b.type not in rel.to_types:
            drop("type_mismatch")
            continue
        key = (a.id, rel.type, b.id, bool(r.get("ended")))
        if key in seen:
            drop("duplicate")
            continue
        seen.add(key)
        candidates.append(
            Fact(a.id, rel.type, b.id, s, s.start + at, s.start + at + len(phrase), _date(r.get("valid_from")), _date(r.get("valid_to")), bool(r.get("ended")))
        )

    corrections: list[Correction] = []
    for c in raw.get("corrections") or []:
        if not isinstance(c, dict):
            continue
        rel = REL_BY_TYPE.get(str(c.get("rel", "")).upper())
        i = c.get("sentence")
        if rel is None or not isinstance(i, int) or not 0 <= i < len(sents):
            drop("bad_correction")
            continue
        a, b = str(c.get("from", "")).strip(), str(c.get("to", "")).strip()
        if not a or not b:
            drop("bad_correction")
            continue
        rep = c.get("replaced_by") if isinstance(c.get("replaced_by"), dict) else None
        rep_key = None
        if rep and REL_BY_TYPE.get(str(rep.get("rel", "")).upper()):
            rep_key = (str(rep.get("from", "")), str(rep.get("rel", "")).upper(), str(rep.get("to", "")))
        corrections.append(Correction(a, rel.type, b, sents[i], rep_key))

    facts = await _verify(doc, sents, candidates, entities, drop) if candidates else []
    used = {f.from_id for f in facts} | {f.to_id for f in facts}

    # Mentions: every declared entity the article names, with the sentences that name it (found by code).
    mentions: dict[str, list[int]] = {}
    mentioned: dict[str, Entity] = {}
    for key, (type_, aliases) in declared.items():
        name = next((e["name"] for e in raw["entities"] if isinstance(e.get("name"), str) and _norm(e["name"]) == key), key)
        e = resolver.resolve(name, type_, aliases)
        if e is None:
            continue
        idx = _mention_sentences(e, sents)
        if idx:
            mentions[e.id] = idx
            mentioned[e.id] = e
    for k, e in entities.items():
        if k in used:
            mentioned[k] = e
    return ExtractionResult(mentioned, facts, corrections, dropped, mentions)


def _mention_sentences(e: Entity, sents: list[Sentence]) -> list[int]:
    names = [n for n in {_norm(x) for x in [e.name, *e.aliases]} if len(n) > 2]
    parts = [p for p in re.split(r"[\s\-]+", _norm(e.name)) if len(p) > 3]
    if e.type == "Person" and len(parts) > 1:
        names.append(parts[-1])  # surname
    pats = [re.compile(rf"(?<![a-z0-9]){re.escape(n)}(?![a-z0-9])") for n in names]
    return [s.i for s in sents if any(p.search(s.text.lower()) for p in pats)]


async def _verify(doc: dict, sents: list[Sentence], facts: list[Fact], entities: dict[str, Entity], drop) -> list[Fact]:
    batches = [list(range(i, min(i + VERIFY_BATCH, len(facts)))) for i in range(0, len(facts), VERIFY_BATCH)]
    verdicts: dict[int, bool] = {}
    for got in await asyncio.gather(*(_verify_batch(doc, sents, facts, entities, b) for b in batches)):
        verdicts.update(got)
    kept = []
    for i, f in enumerate(facts):
        if verdicts.get(i):
            kept.append(f)
        else:
            drop("verifier_rejected" if i in verdicts else "verifier_no_verdict")
    return kept


async def _verify_batch(doc: dict, sents: list[Sentence], facts: list[Fact], entities: dict[str, Entity], idx: list[int]) -> dict[int, bool]:
    items = []
    for i in idx:
        f = facts[i]
        items.append(
            {
                "i": i,
                "preceding_context": " ".join(x.text for x in sents[max(0, f.sentence.i - 2) : f.sentence.i]),
                "sentence": f.sentence.text,
                "from": entities[f.from_id].name,
                "relation": f.rel,
                "definition": REL_BY_TYPE[f.rel].definition,
                "to": entities[f.to_id].name,
                "ended": f.ended,
            }
        )
    user = f"Article title: {doc['title']}\n\nITEMS:\n" + json.dumps(items, ensure_ascii=False, indent=1)
    try:
        out = await llm.complete(settings().verify_model, [{"role": "system", "content": VERIFY_SYSTEM}, {"role": "user", "content": user}], json_mode=True, max_tokens=2000)
        return {v["i"]: bool(v.get("stated")) for v in llm.parse_json(out["content"]).get("verdicts", []) if isinstance(v, dict) and isinstance(v.get("i"), int)}
    except (llm.LLMError, json.JSONDecodeError, KeyError):
        return {}
