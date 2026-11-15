# mongo-backfill

One-time (but safely re-runnable) backfill of DynamoDB `receipts-items` / `receipts-analyzer-jobs` into the MongoDB Atlas `receipts` / `jobs` collections used by the Track B (DynamoDB → MongoDB Atlas) migration.

Idempotent: upserts keyed by the same `_id` (`receipt_id` / `job_id`) the app's dual-write code already uses, so re-running it is always safe — it just re-converges Mongo to whatever is currently in DynamoDB.

`receipt-analyzer-raw` is intentionally not backfilled — it's write-only audit data (raw Textract blocks) that nothing reads.

## Usage

```bash
cd tools/mongo-backfill
npm install

# Dry run first - maps everything, prints a sample, writes nothing
AWS_PROFILE=<your profile> node backfill.js --dry-run

# Live run - fetch the connection string from SSM, never paste it into a file or chat
MONGO_URI="$(aws ssm get-parameter --name /receipt-extractor/mongo/connection-string \
  --with-decryption --region eu-west-1 --query Parameter.Value --output text)" \
  AWS_PROFILE=<your profile> node backfill.js
```

Needs AWS credentials with read access to the two DynamoDB tables (via your normal AWS CLI config/profile) and the `MONGO_URI` env var for the live run.

Table/collection names default to production values but can be overridden via env vars if ever needed against a different environment: `RECEIPT_ITEMS_TABLE_NAME`, `JOBS_TABLE_NAME`, `MONGO_DATABASE_NAME`, `MONGO_RECEIPTS_COLLECTION_NAME`, `MONGO_JOBS_COLLECTION_NAME`, `AWS_REGION`.
