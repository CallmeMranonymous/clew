from clew.passages import PassageIndex
from eval.score import official, strict

DOCS = [
    {"id": "d1", "title": "Bonus bets", "publisher": "Sporting News", "published_at": "2023-10-04T10:00:00+00:00",
     "body": "Caesars Sportsbook offers new users up to $1000 in bonus bets. The offer runs all week. It covers NBA games. Vermont launches soon."},
    {"id": "d2", "title": "Other", "publisher": "CBSSports.com", "published_at": "2023-10-13T09:00:00+00:00",
     "body": "FanDuel ran a different promotion. Nothing about bonuses here. Another sentence follows. And one more."},
]


def test_passages_are_exact_quotes_and_scoped():
    idx = PassageIndex(DOCS)
    for p in idx.passages:
        assert idx.docs[p.source_id]["body"][p.start : p.end] == p.text
    hits = idx.search("bonus bets new users")
    assert hits[0][1].source_id == "d1"
    scoped = idx.search("bonus", docs=idx.docs_where(publisher="CBSSports"))
    assert all(p.source_id == "d2" for _, p in scoped)
    assert idx.publisher_match("cbssports.com") == {"CBSSports.com"}
    assert idx.docs_where(after="2023-10-10") == ["d2"]
    assert idx.docs_where(before="2023-10-04") == ["d1"]


def test_metrics():
    assert official("Caesars Sportsbook", "Caesars Sportsbook") and strict("caesars sportsbook.", "Caesars Sportsbook")
    assert strict("Yes, it does", "Yes") and not strict("No", "Yes")
    assert strict("Insufficient information", "Insufficient information.")
    assert not strict("Caesars", "Caesars Sportsbook") and official("Caesars", "Caesars Sportsbook")
