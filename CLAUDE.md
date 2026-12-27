# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A personal receipt tracker on AWS serverless, with **MongoDB Atlas** as the only data store: a **React SPA** (`app/web/receipt-app`) plus several **independently deployed AWS SAM stacks**. There is no root solution, no root build, and no CI (`.github/workflows` is empty) — every component is built, tested and deployed on its own.

The React app has replaced the old Blazor WebAssembly SPA (`app/web/ReceiptApp`), which is **legacy**: still deployed in parallel until it is retired (see TODO). New UI work goes in the React app only. The DynamoDB → Mongo migration is complete.

## Stacks and where they live

| Directory (holds `template.yaml` + `samconfig.toml`) | Stack name | Role |
| --- | --- | --- |
| `app/web/receipt-app` | — (Amplify app `ReceiptsReactApp`, branch `main`) | **React SPA** (Vite, phone-first) |
| `app/web/ReceiptApp` | — (Amplify app `ReceiptsApp`, branch `test`) | Legacy Blazor WASM SPA, to be retired |
| `app/api` | `receipt-api` | Hand-written API Gateway REST API — the public entry point |
| `backend/Commands/src/ReceiptCommands` | `receipt-command-stack` | Register (POST) / update (PUT) a receipt |
| `backend/Queries/src/ReceiptQueries` | `receipt-query-stack` | List / get / delete receipts, list jobs |
| `backend/Analyzer/src/ReceiptLoader` | `receipt-analyzer-stack` | Textract OCR pipeline + thumbnails; owns the upload + thumbnail S3 buckets |
| `images/ReceiptApp.Images/src/ReceiptApp.Images.Functions` | `receipt-upload-stack` | Presigned S3 upload URL, receipt image URL |
| `app/notification/connection` | `receipt-analyzer-ws-connections` | WebSocket API ($connect/$disconnect + Node Cognito JWT authorizer) |
| `app/notification/notifier/src/notifier` | `receipt-analyzer-ws-notifier` | Owns the `ReceiptAnalyzerNotification` SNS topic; pushes to open WebSockets |

Region is `eu-west-1` throughout. `tools/mongo-backfill/` is the (idempotent) one-off DynamoDB → Mongo copy script, kept for reference.

## Commands

```bash
# React app (app/web/receipt-app; http://localhost:5173, talks to the deployed API)
npm run dev
npm run typecheck && npm run lint && npm test -- --run && npm run build
./deploy.sh        # checks + build + manual zip deploy to the Amplify app ReceiptsReactApp

# Legacy Blazor app (https://localhost:5001)
dotnet run --project app/web/ReceiptApp

# Tests (one solution per component)
dotnet test backend/Commands/ReceiptApp.Commands.sln
dotnet test backend/Queries/ReceiptApp.Queries.sln
dotnet test backend/Analyzer/ReceiptApp.Analyzer.sln
dotnet test images/ReceiptApp.Images.sln
dotnet test app/notification/notification.sln
dotnet test backend/Commands/ReceiptApp.Commands.sln --filter "FullyQualifiedName~FunctionPostTest"   # single class

# WebSocket authorizer (app/notification/connection/authorizer)
npm test        # tsc (strict) + jest
npm run lint

# Deploy a Lambda stack — from the stack directory above; samconfig.toml holds every parameter
rm -rf .aws-sam && sam build && sam deploy

# Deploy the REST API — ALWAYS via the script, never plain `sam deploy` (see below)
app/api/deploy.sh
```

Deploy gotchas:
- The .NET templates use `CodeUri: ""`, so `sam build` only works from the directory holding `template.yaml` next to the `.csproj`.
- `sam deploy` will happily deploy a stale `.aws-sam` after a failed `sam build` — clear it and check the build succeeded first.
- Some `samconfig.toml`s set both `resolve_s3 = true` and an explicit `s3_bucket`, which current SAM CLI rejects; pass `--no-resolve-s3`.
- **`app/api`**: the template's `AWS::ApiGateway::Deployment` has a fixed logical id, so CloudFormation never re-deploys the stage — `sam deploy` alone leaves the `v1` stage serving the old snapshot. `deploy.sh` runs `sam deploy` and then `aws apigateway create-deployment`.
- **Thumbnails use NetVips (libvips)** in the Analyzer only (`ThumbnailGenerator.cs`). `NetVips.Native` ships every platform's binary; `sam build` publishes for linux-x64 so only `libvips.so.42` is bundled. Uploads are untrusted: keep the JPEG/PNG magic-byte allowlist, the byte/pixel limits checked before decoding, `BlockUntrusted`, and metadata stripping (`keep: None`) if touching it.

Everything targets **net10.0** (Lambda `Runtime: dotnet10`); Node Lambdas are `nodejs22.x`.

## Cross-stack wiring is manual — and `samconfig.toml` is gitignored

No `samconfig.toml` is committed. They carry hardcoded ARNs, names and IDs produced by *other* stacks (`parameter_overrides`), which means:

- **Deploy order matters.** Notifier (owns the SNS topic) → Analyzer (takes the topic ARN; creates the buckets) → Upload (takes the bucket names). Commands, Queries and Upload → `receipt-api` (takes their Lambda ARNs). Connections → Notifier (needs the WebSocket API id/URL).
- Redeploying a Lambda stack in a way that changes a function ARN breaks `receipt-api` until its `parameter_overrides` are updated and it is redeployed.
- A fresh clone has no deploy config at all; it must be reconstructed from stack outputs.

## Data: MongoDB Atlas

Database `receipt-extractor`, collections `receipts` (written by Commands *and* Analyzer, read/deleted by Queries), `jobs`, `receipts-raw` (raw Textract blocks, write-only audit) and `connections` (`_id` = WebSocket connectionId, `userId` field).

**Settings never go in git** — no connection strings or secrets in templates, appsettings or samconfig. Each Lambda gets `MONGO_CONNECTION_STRING_PARAM` naming an SSM SecureString (`/receipt-extractor/mongo/connection-string-iam`, see below); it's fetched once per cold start (cached `Lazy<Task<…>>` / module-level in Node) with an `ssm:GetParameter` policy scoped to that one ARN. Database/collection names are ordinary template parameters.

**Every stack signs in to Atlas with AWS IAM, no password** (since 2026-12-27; Flex cluster, MongoDB 8.0; the IP access list is `0.0.0.0/0` because the Lambdas have no fixed IP, so the login is the main protection). Each stack has one role that uses Mongo, registered in Atlas as an AWS IAM (Role) database user with access only to the collections it needs:
- Queries `QueriesFunctionRole`: `receipts` readWrite, `jobs` read
- Commands `CommandsFunctionRole`: `receipts` readWrite
- Images `ReceiptGetApiFunctionRole` (SAM-generated): `receipts` read
- Connections `ConnectionsFunctionRole`: `connections` readWrite
- Notifier `AnalyzerNotificationFunctionRole` (SAM-generated): `connections` read
- Analyzer `TextractAnalyzeRole`: `receipts`, `jobs`, `receipts-raw` readWrite

A Lambda that needs another collection needs its Atlas user updated too. Replacing a role (e.g. renaming its logical id) breaks the sign-in until the new ARN is added in Atlas. The connection string holds no credentials (`authSource=%24external&authMechanism=MONGODB-AWS`); the `-iam` parameter is the default in every template (the `samconfig.toml`s also set it). .NET needs `MongoDB.Driver.Authentication.AWS` and one `AddAWSAuthentication()` call before the first `MongoClient`; Node (driver 7) needs only `@aws-sdk/credential-providers` installed.

Mongo gotchas:
- `BsonDocument["x"] = (string)null` throws — use an explicit `BsonNull.Value` helper for nullable fields.
- Numeric receipt fields (item price/VAT, totals) must never be stored as null: the client models them as non-nullable `decimal` and fails deserializing a `null`. The Analyzer defaults unreadable numbers to 0.

Leftover DynamoDB: `receipts-items`, `receipts-analyzer-jobs` and `receipt-analyzer-raw` are no longer read or written but their resources are **still declared in the Analyzer template on purpose** as a safety net. Removing those resources deletes the live tables — an explicit, separate decision. Always review the changeset for table resources before deploying that stack.

## End-to-end flow

SPA calls `GET /upload-receipt` for a presigned URL → PUTs the image to the `receipts-load-bucket-2021` bucket under `{userId}/…` → S3 event triggers the Analyzer's `FunctionHandler`, which starts an **async Textract** `StartDocumentAnalysis` (TABLES+FORMS), logs the job to `jobs` and writes a grayscale 200×200 centre-cropped thumbnail → Textract publishes completion to `StartAnalyzeTopic` → `SNSFunctionHandler` fetches the blocks, runs `Analyzer/BlocksAnalyzer.cs` (`TextAnalyzer`: Italian-receipt heuristics for shop header, date line before `DOCUMENTO N`/`DOC.`, items table, `TOTALE`/`DI CUI IVA`), writes `receipts-raw` + `receipts`, publishes `{userId, receiptId}` to `ReceiptAnalyzerNotification` → the notifier finds that user's connections in Mongo and calls `PostToConnection` → the SPA (which opened the socket when the upload started: `src/features/notifications/ReceiptNotifications.tsx` in React) shows "Receipt processed" with a link to the receipt.

A receipt's fields (`ReceiptDetails`/`Shop`/`ReceiptItem`, mirrored in `app/web/receipt-app/src/api/types.ts`, `backend/Commands/src/ReceiptCommands/Model/`, the Queries DTOs and the legacy `app/web/ReceiptApp/Model/Receipt.cs`): shop name, owner, address; receipt date (`day`); line items (name, VAT, price); total (+ total VAT); notes and tags. Textract fills most of these; manual entry ("Enter manually") goes through Commands instead.

## The REST API (`app/api/template.yaml`)

Raw CloudFormation (not SAM `Serverless::Function`), all `AWS_PROXY` Lambda integrations:

- `GET /receipts?from&to`, `GET|DELETE /receipts/receipt/{receiptid}`, `GET /jobs` → Queries
- `POST /receipts`, `PUT /receipts/receipt/{receiptid}` → Commands
- `GET /upload-receipt` (presigned PUT URL), `GET /upload-receipt/{receiptid}` (presigned image/thumbnail GET URL) → Images
- `GET /items/search?q=`, `GET /items/prices?key=…&key=…` (price tracker; repeated `key`, since a spelling can contain commas) → Queries. Both scan the user's receipts at request time and parse line names with `Pricing/ItemNameParser.cs` (digits in its regexes are `[0-9]`, never `\d`: OCR produces non-ASCII digits that `\d` matches)

Each resource also has a hand-written `OPTIONS` MOCK method for CORS. Adding a receipt field means changing the models on every side listed above (C# and the React wire types) (and the Analyzer's Mongo document if Textract should populate it).

## Auth and user scoping

One Cognito user pool (`eu-west-1_ilTwAs35c`, created by hand, **not** in any CloudFormation stack; self-signup disabled) backs everything. The SPA sends the **id_token** as `Bearer` — the API Gateway Cognito authorizer and the WebSocket authorizer (`?idToken=` query string) both validate it. Never log the event/token in the authorizer: the token is in the query string. The WebSocket authorizer accepts only the app clients listed in the Connections stack's `AppClientIds` parameter (comma-separated, set in samconfig); a new client must be added there or its notifications silently never arrive.

- **React** uses its own app client `receipts_react`: authorization code flow + PKCE only, no secret, scopes `openid email` (the client doesn't allow `profile`). Callback `<origin>/auth/callback`, sign-out `<origin>/` — both registered for localhost:5173 and the Amplify URL; a new domain needs both added. Cognito has no OIDC end-session endpoint, so sign-out goes through the hosted UI's `/logout` (`src/auth/cognito.ts`).
- **Legacy Blazor** uses the `receipts_ui` client (implicit flow); `Services/TokenService.cs` reads the OIDC entry from `sessionStorage`. That client is deleted together with the Blazor app.
- `aws cognito-idp update-user-pool` / `update-user-pool-client` reset every setting you don't pass back: read the full config, change one thing, write it all back, diff before/after.

User identity always comes from the token, never the request: Lambdas read `request.RequestContext.Authorizer.Claims["sub"]` (use `TryGetValue`), and the Analyzer takes it from the S3 key prefix. The `{userid}` path segment in the Commands stack's own SAM template is vestigial — the public API never passes one.

## Testing conventions

xUnit + Moq for .NET, jest + ts-jest for the authorizer, Vitest + Testing Library + MSW for the React app (`src/test/`; MSW fails on any unmocked request). Lambdas expose a second constructor taking interfaces (`ISaveReceiptsGateway`, `IReceiptStore`, `IConnectionStore`, AWS SDK client interfaces) so tests never touch AWS or Atlas. Analyzer extraction tests build synthetic Textract block graphs with `test/ReceiptLoader.Tests/TextractBlocks.cs` — don't commit real receipt data as fixtures.

## React app notes (`app/web/receipt-app`)

- Vite + React 19 + TypeScript, React Router 7 data router (lazy route per page; needed for `useBlocker`), TanStack Query, react-hook-form + zod, shadcn/ui on Tailwind 4, Recharts (lazy chunk), react-oidc-context.
- Settings come from `.env.local` (gitignored; template in `.env.example`): Cognito authority/client/domain, API and WebSocket URLs. They're baked in at build time.
- **Dependency policy:** install with `npm install --before=<today minus 14 days>` and run `npm audit`. shadcn components are added with the pinned CLI (`npx shadcn@4.23.0 add …`), never installed as a dependency; its base CSS is vendored in `src/styles/`.
- **Style conventions the owner chose:**
  - All buttons are solid orange (`--primary` `#fd7e14`, near-black text), except the destructive delete (red), the per-row remove-item bin (ghost) and dialog Cancel (outline).
  - Tag icons and chart bars use the soft orange `--brand-soft` (`#f8bb86`); the emphasised chart bar is `--chart-emphasis` (`#ea580c`, contrast-validated against it).
  - Buttons and inputs share one height (40px on phones, 36px from `md`).
  - Dark mode follows the OS (media-query `dark` variant).
- **Layout:**
  - Phone-first, with a bottom tab bar (Overview, +, Receipts) that is hidden on editor pages, which have a sticky bottom Save bar.
  - From 768px the receipts list shows the editor in a side panel, and the selected receipt is the `?receipt=` URL param.
- Deletes are optimistic (`useDeleteReceipt`): the delete Lambda was measured at ~9 s on a cold start, so the UI doesn't wait on it.

## Legacy Blazor app notes (`app/web/ReceiptApp`, to be retired)

- **In Development, `ReceiptQuery` returns hardcoded mock receipts** (`_useMockedReceipts = env.IsDevelopment()`), so `dotnet run` never calls the real API for the list/detail pages. Uploads, commands and the WebSocket still go to the deployed stacks.
- `wwwroot/appsettings*.json` are gitignored local files (OIDC redirect at `localhost:5001` in Development, the Amplify domain otherwise; plus the deployed API and WebSocket URLs).
- UI uses Blazorise (Bootstrap + FontAwesome providers, registered in `Program.cs`); `ReceiptExport` builds XLSX with EPPlus and hands bytes to `wwwroot/js/utils.js` for download.
- `ReceiptLoaderStateService` is the event bus between an in-progress upload and the notification component.

## TODO

- [ ] **Retire the Blazor app** (the React app is at parity and live): delete the Amplify app `ReceiptsApp` (`d217t1ub1ttl70`), the `app/web/ReceiptApp` code, and the `receipts_ui` Cognito app client (this also retires the implicit flow; remove its id from the Connections stack's `AppClientIds` too); then drop the legacy notes above.
- [ ] **Cold starts:** the delete Lambda (Queries) took ~9 s on a cold call (measured 2026-12-05), mostly the SSM fetch + new Mongo connection; other rarely used Lambdas (e.g. the Commands save) likely behave the same — measure first. Options: more memory (256 → 1024 MB, also more CPU) or SnapStart. Backend deploy; needs an explicit go-ahead.
- [ ] **WCAG 2.2 AA (React app)** — the audit of 2026-12-05 found issues; all were fixed on 2026-12-06 with tests (border contrast and scroll padding are checked in `src/test/accessibility-css.test.ts`). Deployed and checked on 2026-12-06 (Chrome desktop + a 390px frame; light and dark mode checked by the owner); still to do: a **VoiceOver pass on the phone**, 320px reflow / 400% zoom, and text spacing (1.4.12). Conventions that came out of it:
  - Input borders use `--input`, which must stay ≥ 3:1 against background and card in both themes; dark input/outline-button fills use `bg-white/5`, not `bg-input/…`.
  - `html` `scroll-padding` keeps focus clear of the sticky bars; the receipts list opts into a taller top via `data-sticky-search`.
  - `AppLayout` focuses the page `<h1>` (or `<main>`) when the path changes, so every page needs an `<h1>` (sr-only on the editor pages).
  - Loading skeletons are `role="status"` with sr-only text; charts get `title`/`desc` and a visible focus outline (`chart.tsx`).
  - Recharts 3 renders layers into `<g>` portal containers that Chrome makes tabbable (React puts focus listeners on portal roots): `ChartContainer` sets `tabindex="-1"` on them so each chart is one Tab stop.
  - Dialogs opened from a menu item return focus to the menu's button (`DeleteReceiptDialog` `returnFocusTo`).
- [ ] **Price tracker feature** — track an item's price over time (e.g. espresso), proven by a one-off read-only analysis on 2026-12-05: espresso at the regular bar €1.20 → €1.30 (17 Jun 2024) → €1.40 (13 Feb 2026); Conad Classico pack €3.75 → €6.25. Matching rules come from that analysis:
  - **Name parser (C#, shared, unit-tested with synthetic examples):** normalise (upper-case, strip accents È/É→E, drop `'` `’` `*`, collapse spaces), strip VAT tails (`10%`, `10,00%`, `22.00%`), parse quantities (`1 X Caffe`, `2 CAFFE'`, `4 CAFE`, `3 X E 1.20`) and unit prices written in the name (`CAFFE 1.40` at €5.60 → 4 × €1.40). Variants like ORZO / DECA / MAC. / AMERICANO / CAFFETTERIA are separate spellings, not the same product.
  - **Backend (Queries, read-only; routes added to `app/api` + `deploy.sh`):** `GET /items/search?q=` → the user's distinct normalised spellings with counts and price ranges; `GET /items/prices?key=…&key=…` → matching lines (day, shop, receiptId, raw text, qty, unit price). Scans only the user's items at query time (no migration; ~2.3k receipts is fine); if it gets slow, store a normalised name on write.
  - **Saved products:** `tracked_products` collection (user_id, name, search term, included spellings, rejected spellings), written via Commands. Matching happens at read time, so new/edited/deleted receipts are reflected automatically.
  - **New spellings review:** lines that match the search term but are in neither list → "N new items might be <product>" badge; tick or reject once and that spelling is handled from then on.
  - **UI:** `/prices` page reached from the Overview: search → tick spellings → step line per shop (3 + Other, lazy Recharts) → detected price steps ("€1.20 → €1.30 on 17 Jun 2024 at Bar Bristol") → an "Excluded" list for implausible points (OCR misreads such as €101.40 on a €1.40 receipt, ambiguous multi-coffee lines) that the user can include. Saved products get an Overview card ("Espresso €1.40, +17% since 2023").
  - **Steps:** ~~(1) parser + endpoints + tests~~ and ~~(2) Prices page with locally remembered choices~~ done on 2026-12-23 (`/prices`, linked from the Overview; choices in `localStorage` `price-tracker:v1`); still to do: (3) saved products in Mongo + Overview card + new-spellings badge. Later, optionally: "Added to Espresso: €1.40" in the receipt-processed notification.
  - **As built:** a point is excluded when ambiguous or ≥ 1.8× / ≤ 1/1.8 of its spelling's median (catches €101.40 misreads and two coffees on one line); a step counts when the new price holds for 2+ receipts or is the latest. The chart shows 3 named shops + grey "Other shops" (dots only): only 3 hues pass the dataviz validator all-pairs, so the `--series-*` tokens in `index.css` have 3 slots. Both item Lambdas cold-start in ~11 s.
- [ ] **Retire the Atlas password login** (this app is fully on IAM since 2026-12-27). **Don't delete that Atlas user or change its password yet:** Lambdas of the owner's other projects sign in with it (`spacenews-api`, `spacenews-updater` Scraper + Summary, `newsapp-scraper`; connection string directly in their env vars).
  - [ ] In Atlas, limit that user to the databases the news projects need, with no access to `receipt-extractor`.
  - [ ] Move the news projects to IAM (or their own users), then delete the user. Its SSM parameter `/receipt-extractor/mongo/connection-string` was deleted on 2026-12-27; the one-off tools in `tools/` still name it, so they need another connection string if ever run again.
- [ ] **MFA + pool safety (Cognito `eu-west-1_ilTwAs35c`)** — state on 2026-12-05: MFA `OFF`, Lite tier, classic hosted UI (managed login v1), no SMS, 2 users, and **deletion protection `INACTIVE`** on a pool that isn't in CloudFormation.
  - [ ] Turn on deletion protection (one flag; still needs the read-all / write-all-back / diff pattern since it goes through `update-user-pool`).
  - [ ] Require **authenticator-app (TOTP) MFA**: `aws cognito-idp set-user-pool-mfa-config --mfa-configuration ON --software-token-mfa-configuration Enabled=true` (MFA-only API, doesn't reset other pool settings; record before/after). Free on Lite, no app code or deploy: the hosted UI shows the QR enrolment at each user's next sign-in. Tell the other user to have an authenticator app ready first. Verify live on the first sign-in; if the classic hosted UI doesn't offer enrolment, roll back at once with `--mfa-configuration OFF`. Lost phone → reset that user's MFA via console/CLI.
  - [ ] Later, optionally: **passkeys** (Face ID / Touch ID, phishing-resistant) — needs the Essentials plan and managed login v2 (re-do the login page branding); the `receipts_react` client already allows `ALLOW_USER_AUTH`. Email OTP and SMS MFA are not worth the setup (SES/SNS, SMS charges).
- [ ] **Dependency follow-ups** (from the 2026-12-23 update round; patches were applied then):
  - [ ] **Unpin `write-excel-file`** (React, pinned to exactly `4.1.1`): 4.1.2–4.1.17 pull a vulnerable `minimatch` through `archiver-node`; 4.1.18+ is fixed but only passes the 14-day rule from 2026-12-31. Then go back to a `^4` range and re-run `npm audit`.
  - [ ] **AWS SDK 3.7 → 4.x and `Amazon.Lambda.*` 2 → 3** in every Lambda: breaking (SDK v4 null/empty-collection defaults, among others); one stack at a time, with tests and a changeset review each.
  - [ ] **Authorizer toolchain:** `aws-jwt-verify` 3 → 5 (the runtime dependency that validates tokens), TypeScript 4.9 → 7, eslint 8 → 10, jest 30.
  - [ ] **Test SDKs:** `Microsoft.NET.Test.Sdk` 17 → 18, `xunit.runner.visualstudio` 2 → 4 (majors; check xunit v2 support first).
  - [ ] **Blazor (only if it outlives the retirement):** `Microsoft.Extensions.Validation` 10.0.15 has a high-severity DoS advisory (CVE-2026-136568), fixed by bumping the 10.0.x packages to 10.0.16 and redeploying `ReceiptsApp`. Not applied on 2026-12-23 by choice.
- [ ] **Leftover DynamoDB tables** (`receipts-items`, `receipts-analyzer-jobs`, `receipt-analyzer-raw`): unused; deleting them (removing the resources from the Analyzer template) needs an explicit go-ahead.
