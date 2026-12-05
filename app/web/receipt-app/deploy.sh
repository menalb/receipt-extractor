#!/usr/bin/env bash
# Build the React app and publish it to its Amplify app (manual deployment, no git connection).
#
# Build-time settings come from .env.local / .env.production.local (gitignored), exactly as in dev:
# the OIDC redirect and logout URLs use window.location.origin, so one build serves any domain.
# The Amplify app is looked up by name, so no IDs live in git.
set -euo pipefail

APP_NAME="${AMPLIFY_APP_NAME:-ReceiptsReactApp}"
BRANCH="${AMPLIFY_BRANCH:-main}"
REGION="${AWS_REGION:-eu-west-1}"

cd "$(dirname "$0")"

for var in VITE_COGNITO_AUTHORITY VITE_COGNITO_CLIENT_ID VITE_COGNITO_DOMAIN VITE_API_URL VITE_WS_URL; do
  if ! grep -hqs "^${var}=." .env.local .env.production.local; then
    echo "Missing ${var} in .env.local / .env.production.local" >&2
    exit 1
  fi
done

APP_ID=$(aws amplify list-apps --region "$REGION" \
  --query "apps[?name=='${APP_NAME}'].appId | [0]" --output text)
if [[ -z "$APP_ID" || "$APP_ID" == "None" ]]; then
  echo "Amplify app '${APP_NAME}' not found in ${REGION}" >&2
  exit 1
fi

echo "==> Checks"
npm run typecheck
npm run lint
npm test -- --run

echo "==> Build"
rm -rf dist
npm run build

ZIP="$(mktemp -d)/site.zip"
(cd dist && zip -qr "$ZIP" .)

echo "==> Deploy to ${APP_NAME} (${APP_ID}) / ${BRANCH}"
read -r JOB_ID UPLOAD_URL < <(aws amplify create-deployment --region "$REGION" \
  --app-id "$APP_ID" --branch-name "$BRANCH" --query '[jobId, zipUploadUrl]' --output text)
curl --fail --silent --show-error -X PUT -H "Content-Type: application/zip" --upload-file "$ZIP" "$UPLOAD_URL"
aws amplify start-deployment --region "$REGION" --app-id "$APP_ID" --branch-name "$BRANCH" \
  --job-id "$JOB_ID" >/dev/null

while :; do
  STATUS=$(aws amplify get-job --region "$REGION" --app-id "$APP_ID" --branch-name "$BRANCH" \
    --job-id "$JOB_ID" --query 'job.summary.status' --output text)
  case "$STATUS" in
    SUCCEED) break ;;
    FAILED | CANCELLED) echo "Deployment ${JOB_ID}: ${STATUS}" >&2; exit 1 ;;
    *) sleep 5 ;;
  esac
done
rm -f "$ZIP"

echo "Deployed: https://${BRANCH}.${APP_ID}.amplifyapp.com"
