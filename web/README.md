# Clew · web

The investigation workspace for Clew: source-grounded answers drawn as threads you can follow back to the sentence that supports them.

## Run

```bash
npm install
cp .env.example .env.local   # NEXT_PUBLIC_USE_MOCKS=true by default
npm run dev                  # http://localhost:3000
```

With `NEXT_PUBLIC_USE_MOCKS=true` every call answers from `/mocks` and the UI shows **Sample data**. All sample entities, publishers and quotes are fictional (publishers use `.example` domains), and `mocks/world.ts` checks at load that every quote is a substring of its article and every highlighted phrase a substring of its quote.

Set `NEXT_PUBLIC_USE_MOCKS=false` and `NEXT_PUBLIC_CLEW_API` to point at the FastAPI backend.

## API contract (`lib/types.ts`)

| Endpoint | Used by |
|---|---|
| `POST /ask` → `AskResponse` | Ask Clew, Overview |
| `GET /entity/{id}` → `EntityProfile` | Entity profile |
| `GET /entities?q=` | Search, pickers, Entities |
| `GET /neighbours?ids=` | Neighbourhood graphs |
| `GET /path?from=&to=` → `PathsResponse` | Connection finder |
| `GET /diff?since=&until=` → `DiffResponse` | What changed, Overview |
| `GET /timeline` → `TimelineResponse` | Timeline |
| `GET /sources`, `GET /sources/{id}` | Sources |
| `GET /ingest`, `POST /ingest` | Ingestion |

`AskResponse` keeps the required fields from the brief (`answer, status, path[], sources[], route, tiers, cost_usd, latency_ms, tokens`). Optional extensions (`entities`, `context`, `missing`, `verification`, `planner_steps`, `fact_id` on path items) are used when present and hidden when absent. Receipt metrics may be `null`; the UI then shows nothing for them. Verified green appears only when `verification.passed` is true.

## Map

- `app/system` — tokens, type, node and edge styles, thread states.
- `app/ask` — graph (Cytoscape), evidence panel, summary and receipt; answered / partial / refused.
- `app/entities/[id]` — connections by relation, retired facts beside replacements, fact timeline, neighbourhood (fcose, capped, expand).
- `app/timeline` — date scrubber with animated transitions; What changed between two dates.
- `app/graph` — connection finder (shortest sourced paths) and neighbourhood explorer.
- `app/sources`, `app/ingestion`.
- `components/graph/ClewGraph.tsx` — every graph: sentence layout for answers, path reveal (300 ms per hop), keyboard navigation (arrows, Enter, Escape, `0` to fit), frayed overlay for missing hops, zoom-compensated labels.
