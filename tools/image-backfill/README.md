# image-backfill

One-off repair for old receipts whose photo is in S3 but which the app can't show.

Early receipts were stored without an `image { path, thumbnail }` record, and no thumbnail was ever
generated for them, so `GET /upload-receipt/{receiptid}` returns 404. The link to the photo survives
only indirectly:

```
receipt ──job_id──▶ (on the receipt, or DynamoDB receipt-analyzer-raw[user_id, receipt_id])
        ──────────▶ Mongo jobs.file_path ──▶ uploads bucket object
```

For every Mongo receipt without an image link the tool resolves that chain, builds the thumbnail with
the analyzer's own `ThumbnailGenerator` (same NetVips code and upload checks as the Lambda), stores it
as `{user}/{year}/{month}/{file}` dated by the original upload, and sets `image` on the receipt.

- **Dry run by default**: resolves everything and test-builds every thumbnail in memory; writes nothing.
- `--apply`: uploads thumbnails (never overwrites an existing object) and updates only receipts that
  still have no image link, matched on `_id` **and** `user_id`. Re-running is a no-op.
- Receipts with no job (manual entries), a missing original, or an ambiguous match are skipped and
  listed in the CSV report with the reason.

## Usage

```bash
cd tools/image-backfill
dotnet run -- --report dry-run.csv          # dry run
dotnet run -- --apply --report apply.csv    # make the changes
dotnet run -- --limit 5 --apply             # try a handful first
```

Uses your normal AWS credentials (read: SSM parameter, `receipt-analyzer-raw`, both buckets; write:
thumbnails bucket). The Mongo connection string is read from SSM
(`/receipt-extractor/mongo/connection-string`) and never printed. Defaults are the production names;
override with `AWS_REGION`, `UPLOADS_BUCKET`, `THUMBNAILS_BUCKET`, `RAW_TABLE_NAME`,
`MONGO_CONNECTION_STRING_PARAM`, `MONGO_DATABASE_NAME`, `MONGO_RECEIPTS_COLLECTION_NAME`,
`MONGO_JOBS_COLLECTION_NAME`.

Depends on DynamoDB `receipt-analyzer-raw` — run it (if needed) **before** that table is deleted.
