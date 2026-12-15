# Clew API on Render (free plan: 512 MB, 0.1 CPU). HydraDB (Bolt on 127.0.0.1:7687) + FastAPI on $PORT.
# The code, the HydraDB binary and the prebuilt data come from the published bundle on Hugging Face
# (the same folder `make space` stages), pinned to one revision so every build is identical.
FROM ubuntu:24.04

ARG BUNDLE_REPO=CallMeAnonymous/clew-api-bundle
ARG BUNDLE_REV=edc015e83cb30e1d7d30d4a2da46bd6cba42347f

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv git ca-certificates libgraphblas7 libgomp1 \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
RUN python3 -m venv /opt/dl \
 && /opt/dl/bin/pip install --no-cache-dir -q 'huggingface_hub[hf_xet]' \
 && /opt/dl/bin/python -c "from huggingface_hub import snapshot_download as d; d('${BUNDLE_REPO}', revision='${BUNDLE_REV}', local_dir='/app')" \
 && rm -rf /opt/dl /app/.cache \
 && chmod +x /app/start.sh /app/api/scripts/hydradb.sh /app/api/bin/graph-node

# API code fixes made after the bundle was published: swap in api/clew from a pinned commit of the
# public GitHub repo, so a code-only change doesn't need a new 1 GB bundle upload. Bump CODE_REV to ship one.
ARG CODE_REPO=CallmeMranonymous/clew
ARG CODE_REV=f5a935299162bb275f8182270a00356ad72a75b9
RUN rm -rf /app/api/clew && mkdir -p /app/api/clew && python3 -c "import io,tarfile,urllib.request; \
r,s='${CODE_REPO}','${CODE_REV}'; n=r.split('/')[1]; p=f'{n}-{s}/api/clew/'; \
t=tarfile.open(fileobj=io.BytesIO(urllib.request.urlopen(f'https://codeload.github.com/{r}/tar.gz/{s}').read())); \
ms=[m for m in t.getmembers() if m.name.startswith(p) and m.isfile()]; [setattr(m,'name',m.name[len(p):]) for m in ms]; \
assert ms, 'no api/clew files at CODE_REV'; t.extractall('/app/api/clew', members=ms, filter='data'); print(len(ms), 'files from', s)"

RUN python3 -m venv /app/.venv && /app/.venv/bin/pip install --no-cache-dir /app/api
ENV PATH=/app/.venv/bin:$PATH

# Public-demo settings. OPENROUTER_API_KEY is set in Render's dashboard, never in this file.
ENV CLEW_STORE=hydradb \
    CLEW_DATA_DIR=/app/data \
    CLEW_LLM_CACHE=1 \
    CLEW_INGEST=0 \
    CLEW_ASK_PER_MINUTE=6 \
    CLEW_DAILY_BUDGET_USD=3 \
    CLEW_CORS_ORIGINS=https://clew.vercel.app,http://localhost:3000 \
    HYDRADB_BIN=/app/api/bin/graph-node \
    HYDRADB_DATA=/app/data/hydradb

CMD ["/app/start.sh"]
