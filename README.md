# Clew

A news and intel tool where every answer shows its path and its sources. Clew turns articles into a
knowledge graph on **HydraDB** with **SelfGraph**, answers questions by walking that graph, and backs
every claim with a stored relation or an exact quoted passage. When the sources don't establish
something, it says so and names what is missing.

**Live demo: https://clew-intel.vercel.app** (API: https://clew-api-15ic.onrender.com/health). Pick the
*MultiHop-RAG corpus* workspace to ask the benchmark's own questions. The API runs on a free instance
that sleeps when idle, so the first request can take about a minute.

- `web/`: the UI (Next.js). Answers are shown claim by claim, each with markers that open the
  relation or the quoted passage, down to the highlighted span in the article.
- `api/`: the API (FastAPI on HydraDB + SelfGraph), extraction, the question planner and the verifier.
  See `api/README.md`.
- `api/eval/`: the benchmark. `make eval` reruns every number.
- `deploy/`: how the public demo is deployed (`deploy/README.md`).

## Benchmark: MultiHop-RAG test split (2,380 questions)

Same articles, same answering model for every system.

| | Clew | Vector RAG (k=10) | Vector RAG (k=20) |
|---|---:|---:|---:|
| Accuracy, strict exact match | **75.4%** | 59.1% | 68.2% |
| Accuracy, official metric | **76.3%** | 59.6% | 68.3% |
| Cost per question | $0.0042 | $0.0006 | $0.0010 |
| Latency p50 | 10.2 s | 1.6 s | 1.7 s |

Method, per-type results and caveats are in `api/README.md`; raw answers are in `api/eval/results/test/`.

## Run locally

```bash
make setup
make hydradb HYDRADB_BIN=/path/to/graph-node
make seed && make api      # http://localhost:8000
make web                   # http://localhost:3000
make test
make eval                  # needs OPENROUTER_API_KEY and a running HydraDB
```

## Licences and data

HydraDB is used under the Elastic License 2.0. The MultiHop-RAG corpus is ODC-By (Tang & Yang, 2024).
Everything in the sample workspace (people, companies, publishers, articles) is fictional.
