#!/usr/bin/env bash
set -euo pipefail

# Upload frontend/dist to an S3 website bucket.
# Usage:
#   BUCKET=myvault-web-subhayan-0312 REGION=ap-southeast-2 ./scripts/deploy-frontend-s3.sh

BUCKET="${BUCKET:?Set BUCKET=your-web-bucket-name}"
REGION="${REGION:-ap-southeast-2}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

cd "$ROOT/frontend"
npm run build

aws s3 sync dist/ "s3://${BUCKET}/" --delete --region "$REGION"

echo
echo "Uploaded. If static website hosting is enabled, open:"
echo "  http://${BUCKET}.s3-website-${REGION}.amazonaws.com"
echo
echo "Then set backend CORS_ORIGINS to include that URL and recreate myvault-api."
