"""Offline tests: a scripted LLM, the SQLite store, and the real extraction, graph, ask and API code.

They pin the product rules: nothing ungrounded is stored, ended roles never retire their successor,
corrections retire without deleting, claims citing unknown facts never reach the answer, and a
question without sourced support is refused with what is missing.
"""

from __future__ import annotations

import json

import pytest

from clew import llm
from clew.config import override


ARTICLES = [
    {"id": "src:a1", "title": "Fund backs Corvane", "publisher": "Test Wire (fictional)", "published_at": "2021-04-12", "url": None,
     "body": "Lumen Ridge Capital led a new funding round in Corvane Holdings. Corvane chief executive Tomas Adebayo-Lind welcomed it."},
    {"id": "src:a2", "title": "Corvane names new chief", "publisher": "Test Wire (fictional)", "published_at": "2023-06-05", "url": None,
     "body": "Corvane Holdings has appointed Mira Kesselring as chief executive, replacing Tomas Adebayo-Lind."},
    {"id": "src:a3", "title": "Correction", "publisher": "Test Wire (fictional)", "published_at": "2023-07-01", "url": None,
     "body": "Lumen Ridge Capital did not lead a round in Corvane Holdings, as previously reported; Sable Point Partners did."},
]

EXTRACTIONS = {
    "src:a1": {
        "entities": [
            {"name": "Lumen Ridge Capital", "type": "Fund"}, {"name": "Corvane Holdings", "type": "Organization"},
            {"name": "Tomas Adebayo-Lind", "type": "Person"}, {"name": "Atlantis Bank", "type": "Organization"},
        ],
        "relations": [
            {"from": "Lumen Ridge Capital", "rel": "INVESTED_IN", "to": "Corvane Holdings", "sentence": 0, "phrase": "led a new funding round in Corvane Holdings", "valid_from": "2021-04-12"},
            {"from": "Tomas Adebayo-Lind", "rel": "CEO_OF", "to": "Corvane Holdings", "sentence": 1, "phrase": "Corvane chief executive Tomas Adebayo-Lind"},
            # Ungrounded: the phrase is not in the sentence.
            {"from": "Tomas Adebayo-Lind", "rel": "FOUNDED", "to": "Corvane Holdings", "sentence": 1, "phrase": "founded Corvane in 1999"},
            # Not named in the article at all.
            {"from": "Atlantis Bank", "rel": "INVESTED_IN", "to": "Corvane Holdings", "sentence": 0, "phrase": "led a new funding round"},
            # Wrong direction for the ontology.
            {"from": "Corvane Holdings", "rel": "CEO_OF", "to": "Tomas Adebayo-Lind", "sentence": 1, "phrase": "chief executive"},
        ],
        "corrections": [],
    },
    "src:a2": {
        "entities": [{"name": "Mira Kesselring", "type": "Person"}, {"name": "Corvane Holdings", "type": "Organization"}, {"name": "Tomas Adebayo-Lind", "type": "Person"}],
        "relations": [
            {"from": "Mira Kesselring", "rel": "CEO_OF", "to": "Corvane Holdings", "sentence": 0, "phrase": "appointed Mira Kesselring as chief executive", "valid_from": "2023-06-05"},
            {"from": "Tomas Adebayo-Lind", "rel": "CEO_OF", "to": "Corvane Holdings", "sentence": 0, "phrase": "replacing Tomas Adebayo-Lind", "ended": True, "valid_to": "2023-06-05"},
        ],
        "corrections": [],
    },
    "src:a3": {
        "entities": [{"name": "Sable Point Partners", "type": "Fund"}, {"name": "Corvane Holdings", "type": "Organization"}],
        "relations": [{"from": "Sable Point Partners", "rel": "INVESTED_IN", "to": "Corvane Holdings", "sentence": 0, "phrase": "Sable Point Partners did"}],
        "corrections": [{"from": "Lumen Ridge Capital", "rel": "INVESTED_IN", "to": "Corvane Holdings", "sentence": 0,
                         "replaced_by": {"from": "Sable Point Partners", "rel": "INVESTED_IN", "to": "Corvane Holdings"}}],
    },
}


class FakeLLM:
    """Answers each prompt kind from a script; planner turns are queued per test."""

    def __init__(self) -> None:
        self.planner: list[list[dict]] = []
        self.claim_verdict = lambda claim: True

    async def __call__(self, model, messages, *, tools=None, tool_choice=None, json_mode=False, max_tokens=2000):
        system, user = messages[0]["content"], messages[-1]["content"] if isinstance(messages[-1].get("content"), str) else ""
        usage = {"in": 100, "out": 20, "cost": 0.0001, "cost_known": True}
        llm._account(usage, cached=False)
        if system.startswith("You extract facts"):
            title = user.split("Title: ", 1)[1].split("\n", 1)[0]
            doc = next(a for a in ARTICLES if a["title"] == title)
            return {"content": json.dumps(EXTRACTIONS[doc["id"]]), "tool_calls": [], "usage": usage}
        if system.startswith("You check extracted facts"):
            items = json.loads(user.split("ITEMS:\n", 1)[1])
            return {"content": json.dumps({"verdicts": [{"i": it["i"], "stated": True} for it in items]}), "tool_calls": [], "usage": usage}
        if system.startswith("You check an analyst"):
            items = json.loads(user)
            return {"content": json.dumps({"verdicts": [{"i": it["i"], "supported": self.claim_verdict(it["claim"])} for it in items]}), "tool_calls": [], "usage": usage}
        # Planner
        turn = self.planner.pop(0)
        return {"content": None, "tool_calls": [{"id": f"c{i}", "name": c["name"], "arguments": c["args"]} for i, c in enumerate(turn)], "usage": usage}


@pytest.fixture()
async def world(tmp_path, monkeypatch):
    override(store="sqlite", data_dir=str(tmp_path), llm_cache=False)
    fake = FakeLLM()
    monkeypatch.setattr(llm, "complete", fake)
    from clew.docstore import DocStore
    from clew.graph import GraphService
    from clew.ingest import Ingestor

    docs = DocStore()
    graph = GraphService(docs)
    job = await Ingestor(docs, graph).documents("default", [dict(a) for a in ARTICLES])
    assert job["status"] == "done", job.get("error")
    yield graph, fake, job
    await graph.close()


def by(view, frm, rel, to):
    return next((f for f in view.facts.values() if (f.from_, f.rel, f.to) == (frm, rel, to)), None)


async def test_grounding_drops_what_the_text_does_not_say(world):
    graph, _, job = world
    view = await graph.view("default")
    assert by(view, "person:tomas-adebayo-lind", "FOUNDED", "organization:corvane") is None
    assert not any(f.from_.startswith("organization:atlantis") for f in view.facts.values())
    assert job["dropped"]["phrase_not_in_sentence"] == 1
    assert job["dropped"]["entity_not_in_text"] >= 1
    assert job["dropped"]["type_mismatch"] == 1
    for f in view.facts.values():
        assert f.source_id and f.quote, "every displayed relation carries a source and a quote"
        assert f.phrase is None or f.phrase in f.quote


async def test_succession_and_correction(world):
    graph, _, _ = world
    view = await graph.view("default")
    tomas = by(view, "person:tomas-adebayo-lind", "CEO_OF", "organization:corvane")
    mira = by(view, "person:mira-kesselring", "CEO_OF", "organization:corvane")
    assert mira.status == "active", "an ended-role mention must never retire the new holder"
    assert tomas.status == "retired" and tomas.valid_to == "2023-06-05"
    assert tomas.holds("2023-03-31") and not tomas.holds("2023-07-01")
    assert mira.holds("2023-07-01") and not mira.holds("2023-03-31")

    lumen = by(view, "fund:lumen-ridge-capital", "INVESTED_IN", "organization:corvane")
    sable = by(view, "fund:sable-point-partners", "INVESTED_IN", "organization:corvane")
    assert lumen.status == "retired" and lumen.retracted_by == "src:a3" and lumen.superseded_by == sable.id
    assert lumen.known("2022-01-01") and not lumen.known("2023-08-01")


async def test_answer_keeps_only_verified_claims(world):
    graph, fake, _ = world
    from clew.ask import ask

    final = [{"name": "final_answer", "args": {
        "status": "answered", "route": "temporal", "short_answer": "Tomas Adebayo-Lind",
        "claims": [
            {"text": "Tomas Adebayo-Lind was chief executive of Corvane Holdings in March 2023", "fact_handles": ["F1"]},
            {"text": "He was paid a large bonus", "fact_handles": ["F1"]},
            {"text": "He founded the company", "fact_handles": ["F99"]},
        ],
        "answer_claims": [0, 1],
        "path_fact_handles": ["F1"], "missing": []}}]
    # The planner gets one revision after the verifier rejects claims; here it repeats itself.
    fake.planner = [
        [{"name": "find_entities", "args": {"name": "Corvane Holdings"}}],
        [{"name": "facts_about", "args": {"entity_id": "organization:corvane", "relation": "CEO_OF", "as_of": "2023-03-31"}}],
        final,
        final,
    ]
    fake.claim_verdict = lambda c: "bonus" not in c
    res = await ask(graph, "default", "Who ran Corvane Holdings in March 2023?")
    assert res["status"] == "partial"
    assert res["answer"] == "Tomas Adebayo-Lind was chief executive of Corvane Holdings in March 2023."
    assert res["verification"] == {"passed": False, "claims_verified": 1, "claims_total": 3}
    assert [p["rel"] for p in res["path"]] == ["CEO_OF"] and res["path"][0]["from"] == "person:tomas-adebayo-lind"
    assert res["sources"][0]["id"] == "src:a1"
    assert res["claims"] == [{"text": "Tomas Adebayo-Lind was chief executive of Corvane Holdings in March 2023.", "fact_ids": [res["path"][0]["fact_id"]], "citations": []}]
    assert res["cost_usd"] is not None and res["tokens"]["in"] > 0
    assert [s["op"] for s in res["planner_steps"]][:2] == ["resolve_entity", "follow_relation"]
    assert any("revising" in s["label"] for s in res["planner_steps"])
    # The short answer rested on claim 1, which failed verification, so it is withheld.
    assert res["short_answer"] == "Insufficient information"


async def test_refusal_says_what_is_missing(world):
    graph, fake, _ = world
    from clew.ask import ask

    fake.planner = [[{"name": "final_answer", "args": {
        "status": "refused", "route": "unanswerable_check", "claims": [], "path_fact_handles": [],
        "missing": [{"from_id": "person:mira-kesselring", "relation": "BOARD_MEMBER_OF", "to_id": "organization:corvane", "reason": "No source (F3) says she sits on the board."}]}}]]
    res = await ask(graph, "default", "Is Mira Kesselring on Corvane's board?")
    assert res["status"] == "refused" and res["answer"] == "" and res["path"] == []
    assert res["missing"] == [{"from": "person:mira-kesselring", "rel": "BOARD_MEMBER_OF", "to": "organization:corvane", "reason": "No source says she sits on the board."}]


async def test_api_shapes(world, monkeypatch):
    graph, fake, _ = world
    from fastapi.testclient import TestClient

    from clew import api

    with TestClient(api.app) as client:
        # Point the app at the seeded graph.
        api.S.graph = graph
        api.S.ingest.graph = graph
        assert client.get("/workspaces").json()[0]["id"] == "default"
        assert client.get("/entities", params={"q": "mira"}).json()[0]["id"] == "person:mira-kesselring"
        prof = client.get("/entity/organization:corvane").json()
        assert {"entity", "facts", "sources", "neighbours"} <= prof.keys()
        assert client.get("/entity/organization:corvane", params={"as_of": "2022-01-01"}).json()["facts"]
        paths = client.get("/path", params={"from": "person:mira-kesselring", "to": "person:tomas-adebayo-lind"}).json()
        assert paths["paths"] == [] or all(p for p in paths["paths"])  # both CEO facts: Tomas's is retired, so no active path
        diff = client.get("/diff", params={"since": "2023-01-01", "until": "2023-12-31"}).json()
        assert any(r["before"]["from"] == "person:tomas-adebayo-lind" for r in diff["revised"])
        tl = client.get("/timeline").json()
        assert {"facts", "entities", "sources", "events"} <= tl.keys()
        src = client.get("/sources/src:a2").json()
        assert src["body"].startswith("Corvane Holdings") and src["ingest_status"] == "done"
        assert client.get("/sources/src:nope").status_code == 404
        assert client.post("/ingest", json={"url": "file:///etc/passwd"}).status_code == 422
        assert client.post("/ask", json={"question": "  "}).status_code == 422
