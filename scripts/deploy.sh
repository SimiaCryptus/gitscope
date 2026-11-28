#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TF_DIR="${ROOT_DIR}/terraform"

BUCKET="${S3_BUCKET:-$(terraform -chdir="${TF_DIR}" output -raw s3_bucket_name)}"
DIST_ID="${CLOUDFRONT_DISTRIBUTION_ID:-$(terraform -chdir="${TF_DIR}" output -raw cloudfront_distribution_id)}"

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
  --distribution-id "${DIST_ID}" \
  --paths "/index.html" "/sw.js" "/registerSW.js" "/manifest.webmanifest"

echo "Deployment complete: https://${BUCKET}"
