# Deploying Clew

Two pieces:

| Piece | Where | What runs |
|---|---|---|
| API | Render free web service `clew-api` (`render.yaml`, `deploy/render/Dockerfile`), built from the bundle in `CallMeAnonymous/clew-api-bundle` on Hugging Face. Also runs on Cloud Run (`cloudrun.sh`) or as a Hugging Face Docker Space | HydraDB (one node, Bolt on 127.0.0.1:7687) and the FastAPI app on :7860, in one container |
| Web | Vercel → `https://clew.vercel.app` (or the domain Vercel assigns) | The Next.js UI, built with `NEXT_PUBLIC_USE_MOCKS=false` and `NEXT_PUBLIC_CLEW_API` pointing at the Space |

## What the API Space contains

`make space` stages `deploy/build/space` from what is already built locally. The same folder runs
as a Hugging Face Docker Space (which needs a PRO plan) or on Cloud Run (`cloudrun.sh`):

- `api/clew`: the API code. Dependencies are installed in the image from `api/pyproject.toml`, with SelfGraph pinned to a commit.
- `api/bin/graph-node`: the HydraDB binary (Elastic License 2.0, see `deploy/space/NOTICE.md`).
- `data/`: one docstore with two workspaces, the HydraDB data directory holding both graphs, graph view snapshots and the LLM cache:
  - `default`: the fictional sample corpus.
  - `multihoprag`: the 609-article MultiHop-RAG corpus exactly as `make eval` indexed it, so what you can browse is what was benchmarked.

Nothing is re-extracted at deploy time, and the image makes no model calls until someone asks a question.

## Public-demo guards (set in `deploy/space/Dockerfile`)

| Variable | Value | Effect |
|---|---|---|
| `CLEW_INGEST` | `0` | `POST /ingest` returns 403; the UI shows a read-only notice. No URL fetching or uploads from strangers. |
| `CLEW_ASK_PER_MINUTE` | `6` | Per client IP. |
| `CLEW_DAILY_BUDGET_USD` | `3` | Model spend per UTC day; past it `/ask` returns 503 until midnight UTC. |

All three are off by default, so local runs and `make eval` are unaffected.

If the OpenRouter key is missing or rejected (401), or the account is out of credit (402), `/ask`
returns 503 straight away with `reason` set to `key` or `credit`. If OpenRouter stays busy or
down through every retry, the reason is `busy`. The message says that browsing and cached answers
still work. OpenRouter's own error text goes to the server log, not to the client. To swap the
key: Render → clew-api → Environment → edit `OPENROUTER_API_KEY` → Save (choose
the option that deploys, so the service picks up the new key).

## Steps (Render, free, no card)

The API peaks at about 320 MB with both workspaces loaded (LLM calls go straight to OpenRouter over
HTTP; importing litellm alone cost ~200 MB), so it fits Render's free 512 MB instance.

1. Sign up at render.com with GitHub (the free plan needs no card).
2. **New → Blueprint**, pick this repository. Render reads `render.yaml`.
3. When asked, paste the value for `OPENROUTER_API_KEY` (stored in Render, never in the repo). Apply.
4. The first build takes about 10 minutes. The service URL looks like `https://clew-api-xxxx.onrender.com`;
   check `/health`.
5. `CLEW_API_URL=<that URL> VERCEL_TOKEN=… make deploy-web`.

Free instances sleep after 15 minutes without traffic; the next request wakes it in about a minute.
To change the data or code, run `make bundle-upload`, then set `BUNDLE_REV` in `deploy/render/Dockerfile`
to the new commit and redeploy.

## Steps (Cloud Run; needs a billing account, which may require a prepayment)

1. Stop the local HydraDB, then `make space-run` and check `http://localhost:7860/health` (optional smoke test).
2. `HF_TOKEN=… make bundle-upload` publishes the staged folder to the Hugging Face repo `CallMeAnonymous/clew-api-bundle`.
3. In Google Cloud Shell, with a billing-enabled project selected (`gcloud config set project …`), run:

   ```bash
   python3 -m pip install --user -q 'huggingface_hub[hf_xet]' && python3 -c "from huggingface_hub import snapshot_download as d; d('CallMeAnonymous/clew-api-bundle', local_dir='clew-api')" && cd clew-api && bash cloudrun.sh
   ```

   It enables the needed APIs, asks for the OpenRouter key with hidden input, stores it in Secret Manager,
   builds the image with Cloud Build and deploys it with at most one instance, then prints the service URL.
4. `CLEW_API_URL=<that URL> VERCEL_TOKEN=… make deploy-web`.
5. If Vercel assigns a domain other than `clew.vercel.app` or `clew-*.vercel.app`, add it to `CLEW_CORS_ORIGINS` in the Dockerfile and redeploy the API.

Cloud Run scales to zero when idle. The first request after that starts the container, which takes about 10–20 seconds.
