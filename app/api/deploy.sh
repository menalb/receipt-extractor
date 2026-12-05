#!/usr/bin/env bash
# Deploys the receipt-api stack AND pushes the result to the live stage.
#
# Why this exists: the template's AWS::ApiGateway::Deployment has a fixed logical id, so
# CloudFormation never replaces it when methods/integrations change. `sam deploy` updates
# those resources but the stage keeps serving the old deployment snapshot. Creating a new
# deployment after every stack update is what actually makes the changes live.
#
# Usage (from anywhere): app/api/deploy.sh [extra `sam deploy` args]
# Reads stack_name/region from samconfig.toml like plain `sam deploy` does.
set -euo pipefail
cd "$(dirname "$0")"

read_config() {
    sed -n "s/^$1 *= *\"\(.*\)\"/\1/p" samconfig.toml | head -1
}

STACK_NAME="$(read_config stack_name)"
REGION="$(read_config region)"
STAGE_NAME="${STAGE_NAME:-v1}"

: "${STACK_NAME:?stack_name missing from samconfig.toml}"
: "${REGION:?region missing from samconfig.toml}"

sam deploy --no-fail-on-empty-changeset "$@"

REST_API_ID="$(aws cloudformation describe-stack-resource \
    --region "$REGION" \
    --stack-name "$STACK_NAME" \
    --logical-resource-id Api \
    --query 'StackResourceDetail.PhysicalResourceId' \
    --output text)"

echo "Publishing a new deployment of $REST_API_ID to stage '$STAGE_NAME'..."
aws apigateway create-deployment \
    --region "$REGION" \
    --rest-api-id "$REST_API_ID" \
    --stage-name "$STAGE_NAME" \
    --description "deploy.sh $(git rev-parse --short HEAD 2>/dev/null || echo unknown)" \
    --query '{id: id, createdDate: createdDate}' \
    --output table
