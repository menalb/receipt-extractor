# Receipt app (React)

The React rewrite of the Blazor SPA in `app/web/ReceiptApp`, run in parallel with it until cutover.
Same backend: the `receipt-api` REST API, the WebSocket notifications API and the Cognito user pool.

Stack: Vite, React 19, TypeScript, Tailwind + shadcn/ui, React Router (data router), TanStack Query,
react-hook-form + zod, react-oidc-context (Cognito hosted UI, code flow + PKCE), Recharts,
write-excel-file. Tests: Vitest, Testing Library, MSW.

## Setup

```bash
cp .env.example .env.local   # fill in; never commit it
npm install
npm run dev                  # http://localhost:5173 (signs in through Cognito, uses the live API)
```

`.env.local` needs the React app's **own** Cognito app client (code flow + PKCE, no secret) with
`http://localhost:5173/auth/callback` as a callback URL and `http://localhost:5173/` as a sign-out URL.

## Checks

```bash
npm run typecheck && npm run lint && npm test && npm run build
```

## Dependencies

New packages are added as of two weeks ago, so nothing freshly published lands in the lockfile:

```bash
npm install --before="$(date -v-14d +%Y-%m-%d)" <package>
```

`src/styles/shadcn-tailwind.css` is vendored from the shadcn CLI so the CLI isn't a dependency; add
components with a pinned `npx shadcn@<version> add <name>`.

## Layout

- `src/api` — fetch client (id_token as Bearer), wire types, TanStack Query hooks, S3 upload
- `src/auth` — OIDC provider, route guard, Cognito logout URL
- `src/lib` — pure logic (date ranges, search, grouping, totals, tags) and the Excel export
- `src/features` — receipts list page, receipt editor/pages, upload dialog, WebSocket notifications
