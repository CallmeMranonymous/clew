"""The Clew intel ontology: entity types, relation types, and which relations hold one value at a time.

The same definitions feed three places: the extraction prompt (what each relation means and its
direction), the SelfGraph schema (types, synonyms, max_count for supersede), and the planner's tools.
"""

from __future__ import annotations

from dataclasses import dataclass

ENTITY_TYPES: dict[str, str] = {
    "Person": "A named individual.",
    "Organization": "A company, group, regulator, bank, agency, newsroom or other named body.",
    "Fund": "An investment fund, venture or private-equity firm acting as an investor.",
    "Event": "A named or clearly described incident: a fire, a lawsuit, a deal announcement, a sanction.",
    "Location": "A city, port, country or other place.",
    "Product": "A named product, platform or service.",
}


@dataclass(frozen=True)
class Rel:
    type: str
    from_types: tuple[str, ...]
    to_types: tuple[str, ...]
    definition: str
    synonyms: tuple[str, ...] = ()
    # Functional: the target holds at most one current source of this relation (e.g. one CEO per company).
    # A newer fact then retires the older one ("supersede").
    one_per_target: bool = False
    one_per_source: bool = False


RELATIONS: list[Rel] = [
    Rel("CEO_OF", ("Person",), ("Organization",), "The person is the chief executive of the organization.", ("chief executive", "ceo", "runs", "heads"), one_per_target=True),
    Rel("CHAIR_OF", ("Person",), ("Organization",), "The person chairs the organization's board (not deputy chair).", ("chairs", "chairman", "chairwoman", "chair"), one_per_target=True),
    Rel("DEPUTY_CHAIR_OF", ("Person",), ("Organization",), "The person is deputy or vice chair of the organization.", ("deputy chair", "vice chair")),
    Rel("BOARD_MEMBER_OF", ("Person",), ("Organization",), "The person sits on the organization's board or is named a director of it.", ("director", "board member", "sits on the board")),
    Rel("WORKS_AT", ("Person",), ("Organization",), "The person is employed by or works at the organization, in a role other than CEO/chair/board.", ("employee", "works for", "ran operations at")),
    Rel("FOUNDED", ("Person", "Organization"), ("Organization", "Product"), "The source founded or created the target.", ("founder", "co-founded", "set up")),
    Rel("OWNS", ("Organization", "Fund", "Person"), ("Organization", "Product"), "The source holds or bought a controlling or full ownership stake in the target (e.g. \"completed its purchase of a controlling stake\").", ("controlling stake", "owner", "parent of", "subsidiary")),
    Rel("ACQUIRED", ("Organization", "Fund"), ("Organization",), "The source completed (not merely proposed) an acquisition of the whole target company. Buying a controlling or partial stake is OWNS or INVESTED_IN, not ACQUIRED.", ("bought", "takeover", "purchase", "acquisition")),
    Rel("INVESTED_IN", ("Fund", "Organization", "Person"), ("Organization",), "The source invested in, funded or backs the target (a minority or unspecified stake).", ("backer", "investor", "funding round", "led a round")),
    Rel("PARTNERED_WITH", ("Organization",), ("Organization",), "The two organizations have a stated partnership, supply or joint-venture agreement.", ("partnership", "supply deal", "joint venture")),
    Rel("SUED", ("Person", "Organization", "Fund"), ("Person", "Organization", "Fund"), "The source filed a lawsuit or legal claim against the target.", ("lawsuit", "filed suit", "legal action")),
    Rel("SANCTIONED_BY", ("Person", "Organization", "Fund"), ("Organization",), "The source is under sanctions imposed by the target authority.", ("sanctions", "designated", "blacklisted")),
    Rel("REGULATED_BY", ("Organization",), ("Organization",), "The source is regulated or supervised by the target authority.", ("regulator", "supervised by", "licensed by")),
    Rel("INVESTIGATED", ("Organization", "Person"), ("Organization", "Person", "Event", "Fund"), "The source opened or ran an investigation or inquiry into the target.", ("inquiry", "investigation", "probe")),
    Rel("AFFECTED_BY", ("Organization", "Person", "Location"), ("Event",), "The source was directly affected or harmed by the event.", ("hit by", "delayed by", "disrupted")),
    Rel("LOCATED_IN", ("Organization", "Event", "Fund", "Product"), ("Location",), "The source is headquartered, based or took place in the location.", ("headquartered", "based in", "took place in")),
    Rel("DEVELOPS", ("Organization", "Person"), ("Product",), "The source makes, develops or sells the product.", ("makes", "builds", "platform")),
    Rel("ANNOUNCED", ("Organization", "Person"), ("Event", "Product"), "The source publicly announced the event or product.", ("unveiled", "launched", "announced")),
]

REL_BY_TYPE = {r.type: r for r in RELATIONS}

# Internal layer, not offered to the extractor: one Article node per source, and a MENTIONED_IN edge from
# every entity an article names, carrying the sentence indices. It lets the planner go from an entity to
# the articles (and publishers, and dates) that discuss it, inside HydraDB.
ARTICLE = "Article"
MENTIONED_IN = "MENTIONED_IN"
INTERNAL_RELS = {MENTIONED_IN}


def selfgraph_schema() -> dict:
    """The SelfGraph schema: types, synonyms, and max_count so supersede retires replaced facts."""
    rels = []
    for r in RELATIONS:
        spec: dict = {
            "type": r.type,
            "description": r.definition,
            "synonyms": list(r.synonyms),
            "from": {"types": list(r.from_types)},
            "to": {"types": list(r.to_types)},
        }
        if r.one_per_target:
            spec["to"]["max_count"] = 1
        if r.one_per_source:
            spec["from"]["max_count"] = 1
        rels.append(spec)
    rels.append({"type": MENTIONED_IN, "description": "The entity is named in the article.", "from": {"types": list(ENTITY_TYPES)}, "to": {"types": [ARTICLE]}})
    return {
        "version": "2",
        "entities": [{"name": n, "description": d} for n, d in ENTITY_TYPES.items()] + [{"name": ARTICLE, "description": "A source article."}],
        "relations": rels,
    }


def prompt_catalog() -> str:
    lines = ["Entity types:"]
    lines += [f"- {n}: {d}" for n, d in ENTITY_TYPES.items()]
    lines.append("\nRelation types (direction is FROM → TO):")
    for r in RELATIONS:
        lines.append(f"- {r.type} ({'/'.join(r.from_types)} → {'/'.join(r.to_types)}): {r.definition}")
    return "\n".join(lines)
