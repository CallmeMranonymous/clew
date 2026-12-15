# Clew API

FastAPI over **HydraDB** (graph store) and **SelfGraph** (text → graph). It serves the contract in
`web/lib/types.ts`, and every relationship it returns carries a `source_id` and an exact quote.

## Run

```bash
make setup                                   # from the repo root
make hydradb HYDRADB_BIN=/path/to/graph-node # HydraDB node on bolt://127.0.0.1:7687
cp api/.env.example api/.env                 # set OPENROUTER_API_KEY (or another litellm model)
make seed                                    # fictional sample corpus
make api                                     # http://localhost:8000
make web                                     # http://localhost:3000
make test                                    # offline tests, no network or keys
```

HydraDB comes from github.com/hydra-db/hydradb. Either take `graph-node` from its image, or build
it (`cargo build --release --features server-runtime --bin graph-node`). On Linux, the build also
needs LAGraph, from `scripts/install_lagraph.sh` in that repo. `CLEW_STORE=sqlite` runs without
HydraDB, for development only.

## How an article becomes facts (`clew/extract.py`, `clew/graph.py`)

1. **Propose.** The model reads numbered sentences and proposes entities and relations from the
   ontology (`clew/ontology.py`, 18 relation types). It ties each one to a sentence and the
   exact phrase in that sentence.
2. **Ground (code).** A relation is kept only if:
   - its phrase is a substring of its sentence;
   - both entities are named in the article;
   - the entity types fit the relation.
3. **Verify.** A separate model call answers yes or no for each relation. Rejected relations are
   counted on the ingest job, not repaired.
4. **Write.** Each article goes to SelfGraph with `insert.text(..., facts=...)`:
   - The sentence becomes the evidence quote, and the phrase offsets mark the span.
   - SelfGraph's `contradiction="supersede"` retires replaced facts, such as one CEO per company.
   - An ended role ("replacing X") marks the stored fact as ended, so it never retires the
     new holder.
   - A correction marks the earlier fact as retracted and links it to its replacement.
     Nothing is deleted.

## How a question is answered (`clew/ask.py`)

1. **Plan.** A tool-using planner calls `find_entities`, `facts_about` (with `as_of`),
   `find_paths` (HydraDB shortest path, plus all shortest paths) and `search_facts`. Each call
   becomes a planner step in the UI.
2. **Answer.** It ends with `final_answer`, made of claims that cite fact handles, plus any
   missing hops.
3. **Verify.** A claim fails if it cites a handle this run never issued, and a separate model
   call checks each remaining claim against its quotes.
4. **Show.** The answer text is built from verified claims only. With no verified claims, the
   status is `refused` and `missing` says what no source establishes.
5. **Report.** The receipt shows what the request spent: cost, tokens, latency, and model calls
   served from the LLM cache.

## Endpoints

`POST /ask` · `GET /entities?q=` · `GET /entities` · `GET /entity/{id}?as_of|known_at` ·
`GET /neighbours?ids=` · `GET /path?from=&to=&as_of=` · `GET /diff?since=&until=` · `GET /timeline` ·
`GET /sources` · `GET /sources/{id}` · `GET /ingest` · `POST /ingest` (multipart `files`: PDF,
HTML, Markdown or text, with optional `title`/`publisher`/`published_at`; or JSON `{url}` /
`{rss}`) · `GET /workspaces` · `GET /health`.

Each GET takes an optional `workspace` parameter. A document with no stated publisher is shown
as the URL's host, or "Unknown publisher". Clew never invents one.

## Benchmark: `make eval`

The benchmark is MultiHop-RAG: 609 news articles and 2,556 questions whose evidence spans 2–4 articles. The data is pinned to a
Hugging Face revision and checked by sha256 (`eval/data.py`). The dataset has no dev split, so a fixed 1-in-16 hash split (176
queries) was used while building. The 2,380 test questions were run once, at the end, and every number below comes from that
run.

| Test split, 2,380 questions | Clew | Vector RAG (k=10) | Vector RAG (k=20) |
|---|---:|---:|---:|
| **Accuracy, strict exact match** | **75.4%** | 59.1% | 68.2% |
| Accuracy, official metric | 76.3% | 59.6% | 68.3% |
| · inference / comparison / temporal / null | 88.7 / 65.1 / 59.5 / 98.9% | 85.8 / 38.2 / 31.0 / 99.3% | 88.7 / 53.1 / 45.2 / 98.9% |
| Cost per question | $0.0042 | $0.0006 | $0.0010 |
| Latency p50 / p95 | 10.2 / 21.0 s | 1.6 / 3.4 s | 1.7 / 3.5 s |
| Said "insufficient" on answerable questions | 13.3% | 39.0% | 27.5% |

**What is held equal:**
- The same article text.
- The same answering model (`claude-haiku-5.5` via OpenRouter).
- The same short-answer rules.

The RAG baseline chunks articles into about 256 tokens, as the MultiHop-RAG paper does. Each chunk carries the article's title,
publisher and publication time, and is embedded with `text-embedding-3-small`. It is run at k=10 and k=20, so the comparison
is not against a starved baseline.

**One-time indexing:**
- Clew: about $2.09 of extraction for 609 articles, giving 1,908 sourced facts, 3,252 entities and 5,316 entity→article
  mentions in HydraDB.
- RAG: $0.04 of embeddings.

**Where Clew wins.** It wins on comparison (+12 points over k=20) and temporal questions (+14). Those questions name
publishers and publication times. Clew's planner scopes its searches through the graph: by publisher, by entity, and through
entity→article mentions. Similarity search has no structure to scope by. On single-fact inference, Clew ties RAG at k=20, and
both refuse null questions correctly.

**What it costs.** Clew is about 4× the per-question cost of k=20 RAG and about 6× slower, because the planner makes several
model calls and every claim is verified.

Costs in this table were priced at run time from litellm's price table. Model calls now go to OpenRouter directly (importing
litellm cost ~200 MB of memory) and record the cost OpenRouter reports for each call, so a rerun prices calls from OpenRouter's
own figures.

**Honest-answer rule.** Clew's short answer counts only when every claim it rests on passed the verifier. Otherwise Clew
answers "Insufficient information" and is scored as wrong.

**Metrics (`eval/score.py`):**
- Strict: normalized exact match, with yes/no taken from the first word.
- Official: MultiHop-RAG's `qa_evaluate.py` rule, which counts any shared word.

**Commands.** These need a running HydraDB and an OpenRouter key:
- `make eval` reruns everything: fetch, index (resumable; index-time model calls are cached on disk), answer (cache off, so
  cost and latency are measured) and score.
- `make eval-score` rescores the saved answers in `eval/results/test/`.
- `EVAL_LIMIT=300 make eval` runs a stratified subset.

**Known issue.** Listing every relation through SelfGraph's HydraDB store takes about 5–40 s per page at this size, so Clew
snapshots its fact view to disk (`<CLEW_DATA_DIR>/views/`). The view rebuilds only when a workspace's documents change.
