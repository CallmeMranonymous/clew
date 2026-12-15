# Build Clew

You are building **Clew**, a news and intel workspace for analysts, for the HydraDB "Prove It" hackathon. Read this whole brief before writing code. Where it says "must", treat it as a hard requirement.

## 1. Context

**Hackathon rule:** build on **HydraDB** (github.com/hydra-db/hydradb) as the graph database, with **SelfGraph** (github.com/hydra-db/selfgraph) turning text into the graph.

**Challenge:** pick an industry, turn its documents into a graph, and build the tool a professional would trust. Every answer shows its path and its sources.

**Bar:** use a public benchmark with real documents, gold answers and an official test split. Beat vector RAG on the same text with the same LLM. Report accuracy, plus cost and latency per question. `make eval` must rerun every number.

**Judging (equal weight):**
- **Engineering:** real gain over a fair RAG baseline, a graph doing work a vector index couldn't, numbers the judges can rerun.
- **Go-to-market:** who in this industry needs it, and would they pay.

**Organizer's note:** "Everyone is focusing on benchmarks. Build the product, with an internal implementation so strong that it beats RAG on benchmarks." So **the product comes first, and the benchmark runs through the exact same engine the product uses.** There is no separate pipeline built just for the benchmark.

## 2. The product

**Clew** is named after the ball of thread that leads out of the labyrinth. Every answer is a thread you can follow back to its source.

**Users:** due-diligence analysts, investment research, compliance and KYC/AML teams, newsrooms. They need to know who is connected to whom, what changed, and when. A wrong or made-up link costs them money, so cited and auditable answers are the product.

**Core features, in priority order:**
1. **Ask with proof.** Each answer shows:
   - the path through the graph (for example `A -ACQUIRED-> C -CEO_OF<- B`), drawn as a small diagram;
   - for each edge, the quoted source sentence, the article, the publisher and the date.
2. **Honest refusal.** When the sources don't establish an answer, say so and say what is missing (from `check_answerable` and the verifier). Never guess.
3. **Entity profile.** Show the entity's connections grouped by relation type, a timeline of its facts, retired facts alongside what replaced them, and its sources.
4. **Time slider.** View the whole graph, or one entity, as of any date (`as_of`). Also show it as the corpus knew it then (`known_at`).
5. **Connection finder.** Find the shortest paths between any two entities, with sources (HydraDB `shortestPath` or SelfGraph `find_path`).
6. **What changed.** List links added, revised and retired between two dates (`graph.diff`).
7. **Ingestion.** Accept uploaded articles and PDFs, plus RSS feeds. GDELT and SEC EDGAR come later. Every fact keeps its source id.
8. **Later:** watchlists and alerts, exported cited dossiers (PDF or Markdown), and separate workspaces, each with its own SelfGraph namespace.

## 3. Engine design: how it beats RAG

**The central idea: the graph adds to RAG; it does not replace it.** Vector RAG is good at single-passage lookups. It fails on five kinds of question, and those kinds are where Clew must win:

| Question kind | Why RAG fails | What Clew uses |
|---|---|---|
| Multi-hop / connections | No single chunk holds the answer | Graph walk, `find_path`, `shortestPath` |
| Time ("before/after", "as of", "changed") | Similarity ignores time | `event_time`, `as_of`, supersede, `diff` |
| List / count / aggregate | Top-k never returns the full set | Cypher over every matching relation |
| Conflicts | Returns both chunks, and the LLM guesses | Retired facts linked to their replacement |
| Unanswerable | Always returns something | `check_answerable` and the verifier |

**Pipeline:**

1. **Ingest.**
   - Pass each article to SelfGraph `insert.text` with a stable `source_id`.
   - Set `event_time` to the article's `published_at`, and keep publisher, author, URL and title as source metadata.
   - Use the LLM extraction tier.
2. **Schema and ontology** (SelfGraph `Schema`):
   - **Entity types:** Person, Organization, Event, Location, Product, Role, Fund, Publication.
   - **Relation types:** `CEO_OF`, `FOUNDED`, `WORKS_AT`, `BOARD_MEMBER_OF`, `OWNS`, `ACQUIRED`, `INVESTED_IN`, `PARTNERED_WITH`, `SUED`, `REGULATED_BY`, `SANCTIONED_BY`, `ANNOUNCED`, `REPORTED_BY`, `LOCATED_IN`, `PARTICIPATED_IN`.
   - Add **synonyms** for every type ("chief executive" → `CEO_OF`, "firm" → Organization).
   - Use `max_count: 1` with `contradiction="supersede"` wherever only one fact can hold at a time (current CEO, headquarters, and so on).
3. **Extraction quality.**
   - Do the extraction in passes: entities first, then relations with `event_time`.
   - Then run a grounding pass that drops any fact the cited sentence does not support.
   - Track how many facts are dropped.
4. **Entity resolution.** Use the SelfGraph `llm` resolution tier, so aliases across articles merge ("Altman", "Sam Altman", "OpenAI's CEO"). Keep the merge history. This is the main lever for multi-hop accuracy, so measure it.
5. **Query router.** A cheap classifier labels each question with one of:
   - `lookup`
   - `multi_hop`
   - `temporal`
   - `comparison`
   - `aggregate`
   - `unanswerable_check`

   Routing rules:
   - `lookup` goes to SelfGraph `retrieve`, using its cited source passages. Do not make it worse than RAG.
   - Every other label goes to the planner.
6. **Planner.**
   - Break the question into graph steps: resolve entities → follow relations → filter by time → aggregate.
   - Run the steps with SelfGraph tools (`find_entities`, `neighbors`, `find_path`, `retrieve` with `as_of`, read-only Cypher through the guarded query tool).
   - If a step returns nothing, fall back to `retrieve`.
7. **Answer and verify.**
   - The LLM answers only from the gathered context, which is the path plus the quoted passages.
   - The verifier checks that every claim maps to a cited edge or passage. If any claim does not, the answer becomes a refusal or a partial answer that says what is missing.
8. **Structured output.** Every answer returns:

   ```json
   {
     "answer": "...",
     "status": "answered | partial | refused",
     "path": [
       { "from": "...", "rel": "...", "to": "...", "source_id": "...", "quote": "...", "published_at": "..." }
     ],
     "sources": [],
     "route": "...",
     "tiers": {},
     "cost_usd": 0,
     "latency_ms": 0,
     "tokens": { "in": 0, "out": 0 }
   }
   ```

## 4. Proof: the benchmarks

**Primary: MultiHop-RAG** (Tang and Yang, COLM 2024). The corpus is 609 news articles from 2023 with 2,556 questions. Question types are inference, comparison, temporal and null.

- It has no official train/test split; the whole set is the evaluation set.
- Make a **fixed, seeded development slice** (about 15%) for tuning, and report results on the rest.
- Write this down clearly in the README.

**Secondary: MuSiQue and 2WikiMultihopQA.** These carry the "who is connected to whom" multi-hop questions.

- Use the official split that has public labels (dev). Say so in the README.
- Build each corpus from the paragraphs of the sampled questions, pooled together (HippoRAG-style).

**Fair baseline (vector RAG):**
- Same documents.
- Same answer LLM and same answer prompt template.
- Same context-token budget.
- A tuned chunk size, top-k and embedding model, chosen on the development slice only.
- Optionally a reranker, applied to both systems or to neither.

**Rules:**
- Never tune on the reported split.
- Use the same LLM for both systems.
- Fix temperature at 0 and log seeds.
- Cache LLM calls by content hash, so reruns are cheap and identical.

**Metrics:**
- Accuracy overall and per question type, with 95% intervals.
- A paired comparison against the baseline.
- Cost in USD per question. Report ingestion cost separately as a one-off; also amortize it.
- Latency per question: p50 and p95.
- Refusal precision and recall on null questions.

Scoring:
- Use exact match after normalization where the benchmark defines it.
- Otherwise use an LLM judge from a **different model family**, with a random sample of 30 judged answers exported for hand audit.

**Reuse** the harness in `selfgraph/benchmarks/agent` (litellm, cost, intervals) where it fits.

**`make eval`** must:
1. download the data;
2. build both indexes;
3. run both systems;
4. write `results/*.json`;
5. print a Markdown table.

**Expected result, to be reported honestly:** Clew should win on multi-hop, temporal, comparison and null questions, and tie on simple lookups. Show the breakdown by type, not only one headline number.

## 5. Stack

- **Graph:** HydraDB 0.5.0 or later, run with the Docker image `ghcr.io/hydra-db/hydradb` (Bolt on 7687, HTTP on 8443). Connect through SelfGraph `HydraDBStore`. Use one namespace per workspace or benchmark.
- **Engine and API:** Python 3.11, `selfgraph[llm,mcp]`, FastAPI, litellm.
- **LLM:** call models through OpenRouter. Make both models configurable through env vars:
  - `CLEW_MODEL` for answering;
  - `CLEW_EXTRACT_MODEL` for extraction.

  Default to a cheap, strong model.
- **Frontend:** Next.js plus TypeScript on Vercel at `clew.vercel.app`. Use Cytoscape.js or a similar library for path and graph views.
- **Backend hosting:** HydraDB and the API need a long-running server (Fly.io, Render or a VM). Vercel serves only the UI.
- **Config:** use env vars only and commit no secrets. Provide `.env.example`.

## 6. Repository layout

```
clew/
  engine/            # ingest, schema, router, planner, verifier, answer
  api/               # FastAPI: /ask /entity/{id} /path /diff /ingest /timeline
  web/               # Next.js app
  eval/
    datasets/        # loaders for MultiHop-RAG, MuSiQue, 2Wiki
    baseline_rag/    # the fair vector RAG
    run.py           # runs both systems, writes results/
    report.py        # Markdown tables
  docker-compose.yml # HydraDB + API
  Makefile           # setup, ingest, serve, eval, test
  README.md          # problem, users, pricing, architecture, results, how to rerun
```

## 7. Phases and acceptance criteria

1. **Engine plus MultiHop-RAG.**
   - HydraDB is running, and SelfGraph ingests all 609 articles.
   - The fair baseline is built.
   - `make eval` prints a per-type table for both systems.
   - **Gate:** Clew beats the baseline on at least the temporal, comparison and null types on the reported split. If it does not, improve the engine before building any UI.
2. **Secondary benchmarks.**
   - MuSiQue and 2Wiki loaders and results are in place.
   - Do an error analysis: for each failure, label whether extraction, resolution, routing or the answer step caused it. Fix the largest bucket first.
3. **API:** `/ask`, `/entity`, `/path`, `/diff`, `/timeline` and `/ingest`, returning the structured answer format from section 3.
4. **Web app:**
   - ask with path and sources;
   - entity profile;
   - time slider;
   - connection finder;
   - what changed;
   - deployed at `clew.vercel.app`.
5. **Ingestion:** upload, RSS, then watchlists and alerts, then exported dossiers.
6. **Ship:**
   - README with go-to-market: target buyers, per-seat plus ingestion pricing, and KYC/sanctions screening as the entry point.
   - A two-minute demo script.
   - An X article.
   - Upstream SelfGraph fixes for any gaps found. Follow their CONTRIBUTING rule: open an issue first.

## 8. Non-goals and guardrails

- No pipelines tuned for the benchmark that the product doesn't use.
- No tuning on the reported split.
- No made-up citations. Every quote must be a real substring of its source.
- Don't hide results where Clew loses. Report them and explain them.
- Keep reruns deterministic: pin versions, seed, cache, and keep `make eval` working from a clean clone.
