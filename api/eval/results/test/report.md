# Clew vs vector RAG on MultiHop-RAG (test)

Same 609 articles, same answering model (`openrouter/anthropic/claude-haiku-5.5`), 2380 questions answered by every system.

| | Clew | Vector RAG (k=10) | Vector RAG (k=20) |
|---|---:|---:|---:|
| **Accuracy, strict exact match** | **75.4%** | **59.1%** | **68.2%** |
| Accuracy, official metric (any shared word) | 76.3% | 59.6% | 68.3% |
| · inference (strict, n=769) | 88.7% | 85.8% | 88.7% |
| · comparison (strict, n=799) | 65.1% | 38.2% | 53.1% |
| · temporal (strict, n=533) | 59.5% | 31.0% | 45.2% |
| · null (strict, n=279) | 98.9% | 99.3% | 98.9% |
| Cost per question | $0.00419 | $0.00055 | $0.00098 |
| Latency p50 / p95 | 10,245 / 21,038 ms | 1,594 / 3,385 ms | 1,660 / 3,535 ms |
| Input tokens per question | 30,137 | 4,470 | 8,693 |
| Said "insufficient" on answerable questions | 13.3% | 39.0% | 27.5% |
| Errors | 0 | 0 | 0 |

## Index (one-time)

- Clew: 609 articles → 1908 sourced facts, 3252 entities and 5316 entity→article mentions in HydraDB, plus 24153 exact-quote passages. Extraction cost $2.0927.
- Vector RAG: 7083 chunks (~256 tokens, with title/publisher/time headers) embedded with `openai/text-embedding-3-small`; cost $0.0385.

Clew's short answer is shown only when every claim it rests on passed the verifier; otherwise it answers "Insufficient information".
Rerun with `make eval`. Metrics: `eval/score.py`. Split: `eval/data.py`.
