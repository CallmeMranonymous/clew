# Clew API for a Hugging Face Docker Space: HydraDB (Bolt on 127.0.0.1:7687) + FastAPI on :7860.
# Assembled by `make space` (deploy/make_space.py), which copies the API, the graph-node binary
# and the prebuilt data bundle next to this file.
FROM ubuntu:24.04

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv git ca-certificates libgraphblas7 libgomp1 \
 && rm -rf /var/lib/apt/lists/*

# Spaces run the container as uid 1000, which is the "ubuntu" user in this image.
WORKDIR /app
RUN chown 1000:1000 /app
USER 1000
ENV HOME=/home/ubuntu PATH=/app/.venv/bin:$PATH

COPY --chown=1000:1000 api/pyproject.toml api/README.md /app/api/
COPY --chown=1000:1000 api/clew /app/api/clew
RUN python3 -m venv /app/.venv && pip install --no-cache-dir /app/api

COPY --chown=1000:1000 api/bin /app/api/bin
COPY --chown=1000:1000 api/scripts/hydradb.sh /app/api/scripts/hydradb.sh
COPY --chown=1000:1000 data /app/data
COPY --chown=1000:1000 start.sh /app/start.sh

# Public-demo settings. OPENROUTER_API_KEY comes from the Space's secrets, never from this file.
ENV CLEW_STORE=hydradb \
    CLEW_DATA_DIR=/app/data \
    CLEW_LLM_CACHE=1 \
    CLEW_INGEST=0 \
    CLEW_ASK_PER_MINUTE=6 \
    CLEW_DAILY_BUDGET_USD=3 \
    CLEW_CORS_ORIGINS=https://clew.vercel.app,http://localhost:3000 \
    HYDRADB_BIN=/app/api/bin/graph-node \
    HYDRADB_DATA=/app/data/hydradb

EXPOSE 7860
CMD ["/app/start.sh"]
