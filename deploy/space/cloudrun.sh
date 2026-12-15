#!/usr/bin/env bash
# Deploy the Clew API in this folder to Google Cloud Run. Run it from Google Cloud Shell
# (already signed in), inside the downloaded bundle folder.
#
#   REGION=us-central1 SERVICE=clew-api bash cloudrun.sh
#
# Needs a Google Cloud project with billing enabled. The OpenRouter key is read with hidden
# input and stored in Secret Manager; it never goes into the image or the command line.
set -euo pipefail
REGION="${REGION:-us-central1}"
SERVICE="${SERVICE:-clew-api}"
SECRET="${SECRET:-openrouter-api-key}"

PROJECT="$(gcloud config get-value project 2>/dev/null || true)"
if [ -z "$PROJECT" ]; then
  echo "No project selected. Run: gcloud config set project YOUR_PROJECT_ID" >&2
  exit 1
fi
echo "Project: $PROJECT   Region: $REGION   Service: $SERVICE"

gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com

if ! gcloud secrets describe "$SECRET" >/dev/null 2>&1; then
  read -rsp "OpenRouter API key (input hidden): " KEY
  echo
  printf '%s' "$KEY" | gcloud secrets create "$SECRET" --data-file=- --replication-policy=automatic
  unset KEY
fi

# Cloud Run runs as the default compute service account; let it read the secret.
NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
gcloud secrets add-iam-policy-binding "$SECRET" \
  --member="serviceAccount:${NUMBER}-compute@developer.gserviceaccount.com" \
  --role=roles/secretmanager.secretAccessor >/dev/null

# One instance at most, so the per-IP limit and the daily model budget hold exactly.
gcloud run deploy "$SERVICE" \
  --source . \
  --region "$REGION" \
  --allow-unauthenticated \
  --port 7860 \
  --cpu 2 --memory 2Gi \
  --min-instances 0 --max-instances 1 \
  --timeout 300 \
  --set-secrets "OPENROUTER_API_KEY=${SECRET}:latest"

URL="$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)')"
echo
echo "Clew API: $URL"
curl -s "$URL/health" && echo
