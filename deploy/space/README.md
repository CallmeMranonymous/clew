---
title: Clew API
emoji: 🧶
colorFrom: yellow
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
short_description: News and intel graph on HydraDB; every answer cites sources.
---

# Clew API

The API behind Clew, a news and intel tool where every answer shows the path it took
through a knowledge graph and the exact sentences that support each hop.

- Graph store: HydraDB (one local node inside this container), written by SelfGraph.
- Workspaces: `default` (a small fictional sample corpus) and `multihoprag`
  (the MultiHop-RAG benchmark corpus, 609 news articles).
- Endpoints: `GET /health`, `GET /workspaces`, `POST /ask`, `GET /entities`, `GET /sources`, …

This public instance is read-only: adding sources is turned off. Questions are limited
per client and by a daily model budget.

Needs one secret: `OPENROUTER_API_KEY`.

Third-party components and data: see `NOTICE.md` (HydraDB under the Elastic License 2.0,
MultiHop-RAG under ODC-By).
