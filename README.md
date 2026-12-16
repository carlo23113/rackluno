# RackLuno

RackLuno helps billiard hall operators run multiple branches. A cashier can start a table, add drinks, pause play, transfer the players and settle one accurate bill. Owners can compare branches without exposing data to other businesses.

Phases 1 and 2 cover sign-in, branch access, the live floor and hourly table billing. See [progress and verification](docs/progress.md). Later milestones below describe planned work.

## Local development

Tested with Node 24.16.0, pnpm 10.28.2 and PostgreSQL 18. Run commands from the workspace root. Turbo needs `pnpm` on your PATH even when you use `npm run dev`. If Turbo reports “Unable to find package manager binary”, enable the pinned version with Corepack on Node 24. With NVM, repeat this for each Node installation you use.

```sh
corepack install
corepack enable pnpm
pnpm --version
```

Verify that the version is 10.28.2. Use `pnpm run setup` with the word `run` to avoid the pnpm built-in command.

```sh
pnpm run setup
```

Setup installs the lockfile, creates a private local `.env` only if absent, generates Prisma Client and builds the shared schemas and pricing package. For an existing environment, check the required keys in `.env.example`. Keep the database password in sync with the URL. Use a random JWT secret of at least 32 characters and a local demo password of at least 16 characters.

Choose a new development database. The included Compose configuration uses loopback port 5434 and a named volume. With Docker running, use the following command. Only configuration validation was tested for Compose.

```sh
docker compose --env-file .env -f infrastructure/compose.yaml up -d --wait
```

Alternatively, point `DATABASE_URL` in the root `.env` at an empty local PostgreSQL database with migration privileges. This is the verified database path. Then run

```sh
pnpm migrate
pnpm seed
pnpm dev
```

Open [RackLuno](http://localhost:3000) and [API health](http://localhost:3001/health). Use localhost consistently for cookies and origin validation. The API reads `WEB_ORIGIN`. The web app defaults to `http://localhost:3001` and accepts `NUXT_PUBLIC_API` at runtime.

Run `pnpm db:studio` from the workspace root to inspect the database configured in `.env`. Open the URL Prisma Studio prints in the terminal, usually [localhost:5555](http://localhost:5555). Press Ctrl+C to stop Studio.

### Demo accounts

Read `DEMO_PASSWORD` in the local root `.env` privately. Seed only a disposable development database. Rerunning the seed preserves existing passwords and additional assignments.

| Email | Business | Initial scope |
| --- | --- | --- |
| owner@rackluno.test | Corner Pocket | Owner, all branches |
| manager@rackluno.test | Corner Pocket | Manager, Makati and Pasig |
| cashier@rackluno.test | Corner Pocket | Cashier, Makati |
| other@rackluno.test | Blue Chalk | Owner, all branches |
| staff@rackluno.test | Blue Chalk | Staff, Cebu |

### Live floor

For an existing Phase 1 development database, run `pnpm run setup`, `pnpm migrate` and `pnpm seed` before restarting both apps. The seed adds six tables to each demo branch. Standard tables start at ₱200 per hour and premium tables at ₱300. Existing settings are preserved. New branches start empty.

Open Makati in separate owner and cashier browser profiles. Choose a table to start play, pause, resume, transfer or stop. A transfer keeps the original hourly rate, accumulated active time and pauses. A stopped table shows its final fee and stays unavailable until settlement. Settlement is scheduled for Phase 3. To keep testing, use an available table or add another.

Owners and assigned managers can add tables and use **Table settings** to change an hourly rate or toggle maintenance on an idle table. Rate edits apply to future sessions. Cashiers can operate sessions at assigned branches. Staff have read-only access. Actions require a live connection. The client refreshes its floor after reconnecting and restores an authorized selection in the same browser tab.

The API exposes GET and POST at `/businesses/:businessId/branches/:branchId/floor`. Request and response contracts are in `packages/shared/src/index.ts`. Socket.IO uses WebSocket transport on the same API port and the configured web origin. A single API process serves the live rooms.

### Checks

Keep the development servers running for integration and browser tests. The suites create branches, assignments, tables and sessions, including stopped sessions. Use a dedicated seeded database and ensure the API and tests use the same environment. Never run them against production.

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e
pnpm build
```

The browser command uses locally installed Google Chrome. For bundled Chromium, install it with `pnpm exec playwright install chromium` and run `pnpm test:e2e`.

## Architecture

Use a pnpm workspace with Turborepo and strict TypeScript. Keep the NestJS backend a modular monolith.

| Location | Responsibility |
| --- | --- |
| apps/web | Nuxt 4, Vue 3 Composition API, Nuxt UI, Tailwind CSS and Pinia. Cashier floor, owner dashboard and later customer display |
| apps/api | NestJS REST endpoints, authorization, transactions and Socket.IO events |
| packages/database | PostgreSQL, Prisma schema, migrations, client and development seed |
| packages/shared | Zod request and response schemas and public types |
| packages/billing | Pure pricing functions with an explicit clock input |
| infrastructure | Docker Compose for local PostgreSQL and later deployment configuration |

Create packages when first used. Introduce Redis, BullMQ and apps/worker only for concrete scaling or background job needs.

## Access model

A business is a tenant. A business owns branches. Users gain access through memberships and branch assignments.

| Role | Scope |
| --- | --- |
| Super Admin | Platform administration with audited access |
| Business Owner | All branches of their business |
| Branch Manager | Operations and reports at assigned branches |
| Cashier | Table sessions, orders, checkout and own shift |
| Staff | Orders and table assistance, no settlement |
| Customer | Own reservations and membership |

## Delivery milestones

1. **Access and branches.** Sign in, select an authorized branch, manage branches and assignments, and sign out. Prove isolation with two businesses.
2. **Live floor and billing.** Show interactive table cards with name, category, status, elapsed play time and current fee. Configure rates and maintenance. Start, pause, resume, transfer and stop play. Synchronize two browsers and recover after refresh.
3. **Cashier POS.** Add food and beverages to the session. Review itemized charges, split tender, print receipts and reconcile shifts. Record cash, GCash, Maya and card payments. Distinguish manually recorded payments from gateway confirmations. Require authorization and a reason for voids and refunds.
4. **Stock and expenses.** Track sales deductions, reversals, adjustments and branch expenses. Verify a retried sale deducts stock once.
5. **Owner reports.** Use ECharts for daily, weekly and monthly trends. Include occupancy, peak hours, table revenue, top products, employee activity, expenses and profit with documented cost assumptions. Reconcile totals against settled transactions.
6. **Bookings and memberships.** Prevent overlapping reservations, support customer accounts and apply eligible discounts once.
7. **Release readiness.** Automate checks in GitHub Actions. Document staging on AWS EC2 and RDS, backup restoration, migrations, rollback and monitoring. Keep production deployment separate.

The first three milestones form the cashier MVP. Later work includes PayMongo subscriptions, S3 uploads, automatic table lights and offline synchronization. Subscription prices remain undecided.

## Session rules and proposed defaults

Use PHP and Asia/Manila for the demo. Store timestamps in UTC. A table can have one open session. A stopped session awaits settlement with its final amount frozen. For the demo, keep that table unavailable until settlement. Transfers retain the session, orders and original rate. Reject occupied or unavailable destinations.

Persist start, stop, pause intervals and the price snapshot. Derive live timers from server time and timestamps. Recalculate on the server at checkout. Broadcast committed changes to authorized branch members and refetch on reconnect.

Start with an open-time hourly rate prorated by active seconds. Use integer centavos and round half up once at the end. At ₱200/hour, 90 minutes elapsed with a 15-minute pause costs ₱250. Adding two ₱35 drinks gives ₱320. A ₱200 cash payment and ₱120 GCash payment settle it exactly.

Before enabling per-minute rounding, packages, minimum charges, grace periods, happy hours, overtime or membership discounts, document rule precedence and test boundary examples. Keep unresolved policies disabled.
