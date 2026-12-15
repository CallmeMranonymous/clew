# Clew vs vector RAG on MultiHop-RAG (dev)

Same 609 articles, same answering model (`openrouter/anthropic/claude-haiku-5.5`), 176 questions answered by every system.

| | Clew | Vector RAG (k=10) |
|---|---:|---:|
| **Accuracy, strict exact match** | **72.7%** | **52.3%** |
| Accuracy, official metric (any shared word) | 75.0% | 52.8% |
| · inference (strict, n=47) | 89.4% | 89.4% |
| · comparison (strict, n=57) | 63.2% | 35.1% |
| · temporal (strict, n=50) | 58.0% | 18.0% |
| · null (strict, n=22) | 95.5% | 95.5% |
| Cost per question | $0.00440 | $0.00055 |
| Latency p50 / p95 | 10,878 / 20,536 ms | 1,627 / 3,517 ms |
| Input tokens per question | 31,918 | 4,440 |
| Said "insufficient" on answerable questions | 14.9% | 45.5% |
| Errors | 0 | 0 |

## Index (one-time)

- Clew: 609 articles → 1908 sourced facts, 3252 entities and 5316 entity→article mentions in HydraDB, plus 24153 exact-quote passages. Extraction cost $2.0927.
- Vector RAG: 7083 chunks (~256 tokens, with title/publisher/time headers) embedded with `openai/text-embedding-3-small`; cost $0.0385.

Clew's short answer is shown only when every claim it rests on passed the verifier; otherwise it answers "Insufficient information".
Rerun with `make eval`. Metrics: `eval/score.py`. Split: `eval/data.py`.
