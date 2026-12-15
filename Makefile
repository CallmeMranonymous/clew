# Clew. Backend in api/ (FastAPI on HydraDB + SelfGraph), frontend in web/ (Next.js).
HYDRADB_BIN ?= graph-node

.PHONY: setup hydradb seed api web test eval eval-dev eval-score space space-run bundle-upload deploy-api deploy-web

setup:            ## Python venv and web dependencies
	cd api && uv venv .venv --python 3.12 && uv pip install --python .venv/bin/python -e '.[dev,eval]'
	cd web && npm install

hydradb:          ## Run a local HydraDB node (Bolt :7687). Set HYDRADB_BIN to the graph-node binary.
	HYDRADB_BIN=$(HYDRADB_BIN) api/scripts/hydradb.sh

seed:             ## Load the fictional sample corpus into the default workspace
	cd api && .venv/bin/python -m scripts.seed_sample

api:              ## Serve the API on :8000
	cd api && .venv/bin/uvicorn clew.api:app --port 8000

web:              ## Serve the UI on :3000 against the local API
	cd web && NEXT_PUBLIC_USE_MOCKS=false NEXT_PUBLIC_CLEW_API=http://localhost:8000 npm run dev

test:             ## Offline backend tests (scripted model, SQLite store)
	cd api && .venv/bin/python -m pytest -q

# Benchmark: Clew vs vector RAG on MultiHop-RAG, same articles, same answering model. Needs a running HydraDB.
# Options: EVAL_LIMIT=300 (stratified subset), EVAL_CONCURRENCY=12, EVAL_SYSTEMS=clew,rag.
eval:             ## Rerun every number: fetch data, index both systems, answer the test split, score
	cd api && .venv/bin/python -m eval.run all --split test

eval-dev:         ## The dev split (used while building; not reported)
	cd api && .venv/bin/python -m eval.run all --split dev

eval-score:       ## Rescore saved answers without calling any model
	cd api && .venv/bin/python -m eval.run score --split $${EVAL_SPLIT:-test}

# Deploy (see deploy/README.md). Stop the local HydraDB before `make space`: its files are copied as they are.
HF_SPACE ?= CallMeAnonymous/clew-api
HF_BUNDLE ?= CallMeAnonymous/clew-api-bundle
CLEW_API_URL ?=

space:            ## Stage the API Space (code, HydraDB binary, both workspaces) in deploy/build/space
	api/.venv/bin/python deploy/make_space.py

space-run:        ## Stage, then run the staged Space locally on :7860 (no Docker)
	api/.venv/bin/python deploy/make_space.py --run

bundle-upload: space ## Publish the staged folder to a Hugging Face repo, for Cloud Run (see deploy/README.md)
	uvx --from 'huggingface_hub[hf_xet]' hf upload $(HF_BUNDLE) deploy/build/space . --repo-type model --commit-message "Clew API bundle"

deploy-api: space ## Upload the staged Space to Hugging Face (needs HF_TOKEN with write access)
	uvx --from 'huggingface_hub[hf_xet]' hf upload $(HF_SPACE) deploy/build/space . --repo-type space --commit-message "Deploy Clew API"

deploy-web:       ## Deploy the UI to Vercel against the deployed API (needs VERCEL_TOKEN and CLEW_API_URL)
	test -n "$(CLEW_API_URL)"
	cd web && npx vercel deploy --prod --yes --token $$VERCEL_TOKEN \
	  --build-env NEXT_PUBLIC_USE_MOCKS=false --build-env NEXT_PUBLIC_CLEW_API=$(CLEW_API_URL)
