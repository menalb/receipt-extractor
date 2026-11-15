// One-time (but safely re-runnable) backfill: copies everything in DynamoDB
// (receipts-items, receipts-analyzer-jobs) into the matching MongoDB Atlas collections
// (receipts, jobs), so data written before the dual-write existed isn't orphaned once a read
// path moves to Mongo. Part of the Track B DynamoDB -> MongoDB Atlas migration - see
// backend/Commands' MongoReceiptsGateway, backend/Analyzer's MongoWriter and
// backend/Queries' MongoReceiptsReader for the live code this mirrors the storage shape of.
//
// Idempotent: upserts keyed by the same _id the app's dual-write code already uses (receipt_id /
// job_id), so re-running it is always safe - it will just re-converge Mongo to match whatever is
// currently in DynamoDB for rows that still exist there.
//
// receipt-analyzer-raw is intentionally NOT backfilled here - it's write-only audit data (raw
// Textract blocks), never read by any app code path.
//
// Usage:
//   MONGO_URI=<connection string> node backfill.js --dry-run   # map + print a sample, write nothing
//   MONGO_URI=<connection string> node backfill.js             # actually write
//
// MONGO_URI should come from the SSM parameter this migration already uses, e.g.:
//   MONGO_URI="$(aws ssm get-parameter --name /receipt-extractor/mongo/connection-string \
//     --with-decryption --region eu-west-1 --query Parameter.Value --output text)" \
//     node backfill.js

const { DynamoDBClient, ScanCommand } = require("@aws-sdk/client-dynamodb");
const { MongoClient, Decimal128 } = require("mongodb");

const REGION = process.env.AWS_REGION || "eu-west-1";
const MONGO_DB_NAME = process.env.MONGO_DATABASE_NAME || "receipt-extractor";
const RECEIPTS_TABLE_NAME = process.env.RECEIPT_ITEMS_TABLE_NAME || "receipts-items";
const JOBS_TABLE_NAME = process.env.JOBS_TABLE_NAME || "receipts-analyzer-jobs";
const MONGO_RECEIPTS_COLLECTION_NAME = process.env.MONGO_RECEIPTS_COLLECTION_NAME || "receipts";
const MONGO_JOBS_COLLECTION_NAME = process.env.MONGO_JOBS_COLLECTION_NAME || "jobs";
const DRY_RUN = process.argv.includes("--dry-run");

const ddb = new DynamoDBClient({ region: REGION });

function attrString(attrs, key) {
    const v = attrs[key];
    return v && v.S !== undefined ? v.S : null;
}

function attrDecimal(attrs, key) {
    const v = attrs[key];
    return v && v.N !== undefined ? Decimal128.fromString(v.N) : null;
}

function attrStringSet(attrs, key) {
    const v = attrs[key];
    return v && v.SS !== undefined ? v.SS : [];
}

function attrMap(attrs, key) {
    const v = attrs[key];
    return v && v.M !== undefined ? v.M : null;
}

function attrList(attrs, key) {
    const v = attrs[key];
    return v && v.L !== undefined ? v.L : [];
}

async function scanAll(tableName) {
    const items = [];
    let ExclusiveStartKey;
    do {
        const res = await ddb.send(new ScanCommand({ TableName: tableName, ExclusiveStartKey, Limit: 200 }));
        items.push(...(res.Items || []));
        ExclusiveStartKey = res.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return items;
}

function mapReceipt(item) {
    const shopM = attrMap(item, "shop");
    // DynamoDB has an existing inconsistency between write paths: the analyzer stores the shop
    // phone number under "phone_number", the Commands stack's manual-entry path under "phone",
    // in the very same table. Normalized to "phone" here, same as the live dual-write code.
    const phone = shopM ? (attrString(shopM, "phone") ?? attrString(shopM, "phone_number")) : null;
    const imageM = attrMap(item, "image");
    const itemsL = attrList(item, "items");

    return {
        _id: attrString(item, "receipt_id"),
        user_id: attrString(item, "user_id"),
        job_id: attrString(item, "job_id"),
        day: attrString(item, "day"),
        shop: shopM ? {
            name: attrString(shopM, "name"),
            owner: attrString(shopM, "owner"),
            vat: attrString(shopM, "vat"),
            phone,
            address: attrString(shopM, "address"),
            city: attrString(shopM, "city")
        } : null,
        items: itemsL.map(i => {
            const m = (i && i.M) || {};
            return {
                name: attrString(m, "name"),
                vat: attrDecimal(m, "vat"),
                price: attrDecimal(m, "price")
            };
        }),
        total: attrDecimal(item, "total"),
        total_vat: attrDecimal(item, "total_vat"),
        image: imageM ? {
            path: attrString(imageM, "path"),
            thumbnail: attrString(imageM, "thumbnail")
        } : null,
        tags: attrStringSet(item, "tags"),
        notes: attrString(item, "notes"),
        timestamp: attrString(item, "timestamp")
    };
}

function mapJob(item) {
    return {
        _id: attrString(item, "job_id"),
        user_id: attrString(item, "user_id"),
        file_path: attrString(item, "file_path"),
        job_status: attrString(item, "job_status"),
        submission_time: attrString(item, "submission_time"),
        completed_time: attrString(item, "completed_time")
    };
}

async function bulkUpsert(collection, docs) {
    if (docs.length === 0) return { matched: 0, upserted: 0 };
    const batchSize = 500;
    let matched = 0;
    let upserted = 0;
    for (let i = 0; i < docs.length; i += batchSize) {
        const batch = docs.slice(i, i + batchSize);
        const ops = batch.map(doc => ({
            replaceOne: { filter: { _id: doc._id }, replacement: doc, upsert: true }
        }));
        const result = await collection.bulkWrite(ops, { ordered: false });
        matched += result.matchedCount || 0;
        upserted += result.upsertedCount || 0;
        console.log(`  ...${Math.min(i + batchSize, docs.length)}/${docs.length}`);
    }
    return { matched, upserted };
}

async function main() {
    console.log(`Mode: ${DRY_RUN ? "DRY RUN (no writes)" : "LIVE"}`);

    console.log(`Scanning ${RECEIPTS_TABLE_NAME}...`);
    const receiptItems = (await scanAll(RECEIPTS_TABLE_NAME)).map(mapReceipt).filter(d => d._id);
    console.log(`Mapped ${receiptItems.length} receipts`);

    console.log(`Scanning ${JOBS_TABLE_NAME}...`);
    const jobItems = (await scanAll(JOBS_TABLE_NAME)).map(mapJob).filter(d => d._id);
    console.log(`Mapped ${jobItems.length} jobs`);

    if (DRY_RUN) {
        console.log("\n=== sample receipt ===");
        console.log(JSON.stringify(receiptItems[0], null, 2));
        console.log("\n=== sample job ===");
        console.log(JSON.stringify(jobItems[0], null, 2));
        return;
    }

    if (!process.env.MONGO_URI) {
        throw new Error("MONGO_URI env var is required for a live run (fetch it from SSM - see the usage comment at the top of this file).");
    }

    const client = new MongoClient(process.env.MONGO_URI);
    try {
        await client.connect();
        const db = client.db(MONGO_DB_NAME);

        console.log("Writing receipts...");
        const receiptsResult = await bulkUpsert(db.collection(MONGO_RECEIPTS_COLLECTION_NAME), receiptItems);
        console.log(`receipts: matched=${receiptsResult.matched} upserted=${receiptsResult.upserted}`);

        console.log("Writing jobs...");
        const jobsResult = await bulkUpsert(db.collection(MONGO_JOBS_COLLECTION_NAME), jobItems);
        console.log(`jobs: matched=${jobsResult.matched} upserted=${jobsResult.upserted}`);
    } finally {
        await client.close();
    }
}

main().catch(err => {
    console.error("ERROR:", err);
    process.exit(1);
});
