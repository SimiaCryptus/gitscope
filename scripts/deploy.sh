#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TF_DIR="${ROOT_DIR}/terraform"

BUCKET="${S3_BUCKET:-}"
DIST_ID="${CLOUDFRONT_DISTRIBUTION_ID:-}"

if [[ -z "${BUCKET}" || -z "${DIST_ID}" ]] && command -v terraform >/dev/null 2>&1 && [[ -d "${TF_DIR}" ]]; then
  if [[ ! -d "${TF_DIR}/.terraform" ]]; then
    echo "Initializing Terraform remote S3 backend in ${TF_DIR}..."
    terraform -chdir="${TF_DIR}" init -input=false >/dev/null 2>&1 || true
  fi
  BUCKET="${BUCKET:-$(terraform -chdir="${TF_DIR}" output -raw s3_bucket_name 2>/dev/null || true)}"
  DIST_ID="${DIST_ID:-$(terraform -chdir="${TF_DIR}" output -raw cloudfront_distribution_id 2>/dev/null || true)}"
fi

BUCKET="${BUCKET:-gitscope.cognotik.com}"

if [[ -z "${DIST_ID}" ]]; then
  CF_ID="$(aws cloudfront list-distributions \
    --query "DistributionList.Items[?Aliases.Items && contains(Aliases.Items, '${BUCKET}')].Id | [0]" \
    --output text 2>/dev/null || true)"
  if [[ -n "${CF_ID}" && "${CF_ID}" != "None" && "${CF_ID}" != "null" ]]; then
    DIST_ID="${CF_ID}"
  fi
fi

if [[ -z "${DIST_ID}" ]]; then
  echo "ERROR: Could not determine CloudFront distribution ID for ${BUCKET}. Set CLOUDFRONT_DISTRIBUTION_ID or run terraform init/apply." >&2
  exit 1
fi

echo "Building GitScope PWA for root hosting (/)..."
cd "${ROOT_DIR}"
VITE_BASE_PATH=/ npm run build

echo "Syncing immutable hashed assets to s3://${BUCKET}/..."
aws s3 sync dist/ "s3://${BUCKET}/" \
  --delete \
  --exclude "index.html" \
  --exclude "sw.js" \
  --exclude "workbox-*.js" \
  --exclude "registerSW.js" \
  --exclude "manifest.webmanifest" \
  --cache-control "public, max-age=31536000, immutable"

echo "Uploading PWA entrypoints with no-cache headers..."
aws s3 sync dist/ "s3://${BUCKET}/" \
  --exclude "*" \
  --include "index.html" \
  --include "sw.js" \
  --include "workbox-*.js" \
  --include "registerSW.js" \
  --include "manifest.webmanifest" \
  --cache-control "no-cache, no-store, must-revalidate"

echo "Invalidating CloudFront entrypoints on distribution ${DIST_ID}..."
aws cloudfront create-invalidation \
  --no-cli-pager \
  --distribution-id "${DIST_ID}" \
  --paths "/index.html" "/sw.js" "/registerSW.js" "/manifest.webmanifest"

echo "Deployment complete: https://${BUCKET}"
