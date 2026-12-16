# RackLuno progress

## Prisma Studio · 2026-12-17

Added `pnpm db:studio` at the root. Verified `pnpm db:studio --browser none` loaded the database schema and served the Studio page on port 5556 because 5555 was occupied. Stopped the test instance. `pnpm lint`, `pnpm typecheck`, `pnpm test` (9 passed) and `pnpm build` passed. Database integration and browser suites were skipped for this script-only change.

## Local startup · 2026-12-17

Reproduced Turbo's missing binary error with `npm run dev`. Earlier checks used a temporary pnpm executable. Ran `corepack install` and `corepack enable pnpm` under NVM Node 24.16.0. Verified `pnpm --version` returned 10.28.2 in the normal shell.

Started the existing temporary PostgreSQL cluster on loopback port 5434. Ran `pnpm migrate` and `pnpm seed` for its local RackLuno demo database. Verified `npm run dev`, `curl -fsS http://localhost:3001/health` and a Playwright Chrome smoke test covering cashier sign-in, six connected Makati tables and sign-out. Left the local servers running. Temporary cluster storage can be cleared by the OS. Use the README database setup for persistent development.

`pnpm lint`, `pnpm typecheck`, `pnpm test` (9 passed) and `pnpm build` passed. Turbo reused cached workspace checks and builds. The full database and browser suites were skipped for this environment-only fix to avoid adding test records to the demo database.

## Phase 2 · Live floor and billing · 2026-12-17

Implemented and verified. Phase 3 has not started. The original Phase 1 checks passed before implementation on a fresh PostgreSQL 18 database. Verification covered upgrading that database and applying both migrations to a second empty database.

### Decisions

- Owners and assigned managers can add tables and manage rates and maintenance. They and assigned cashiers can operate play. Staff can view their assigned floors. Each API request and Socket.IO subscription verifies membership and branch scope.
- A short PostgreSQL branch row lock serializes floor commands. Version checks guard against stale controls. Composite references enforce business and branch boundaries. Partial unique indexes allow one unsettled session per table and one open pause per session. Keep these indexes when changing the schema.
- Mutations and audit entries commit together. The server rechecks connected viewers before signaling a change. Browsers fetch a fresh snapshot after each signal or reconnect. The single-process Socket.IO server uses WebSocket transport. The selected branch ID is remembered per business in session storage and checked against the authorized list on reload.
- The server stores UTC timestamps, pause intervals and the start rate in centavos per hour. Billing totals active milliseconds, drops the remaining fraction of a second once and rounds the prorated charge half up to the nearest centavo. The browser advances a local estimate from server snapshots without timer writes. Stop closes any pause and stores the definitive fee.
- Transfers stay within one branch and keep the same session. Occupied, maintenance and awaiting-settlement destinations are unavailable. The per-table rate input accepts ₱0.01 through ₱1,000,000 per hour. Changes only affect new sessions.

### Verification

Node 24.16.0, pnpm 10.28.2, local PostgreSQL 18 and installed Google Chrome. Each test database used an exported DATABASE_URL. No populated database was reset. The compiled test servers and disposable cluster have been stopped.

| Command | Result |
| --- | --- |
| `pnpm run setup` | Frozen lockfile install, environment preservation, client generation and package builds passed |
| `pnpm migrate` | Applied 202612170002_floor over Phase 1 and both migrations from empty |
| `pnpm seed` | Passed twice on each database |
| `pnpm lint` | Passed with zero warnings |
| `pnpm typecheck` | Seven Turbo tasks and root TypeScript passed |
| `pnpm test` | 9 passed, covering access policy, time boundaries, rounding, pauses and ₱250 for 90 minutes less 15 paused minutes |
| `pnpm build` | All four build tasks passed after moving multiline Vue click expressions into a function |
| `node --env-file=.env apps/api/dist/main.js` and `node apps/web/.output/server/index.mjs` | Compiled local servers used for the following checks |
| `pnpm test:integration` | 9 passed, including concurrent starts, direct database constraint violations, tenant and room denials, unavailable destinations, paused transfers, audit and persisted 25,000-centavo stop fee |
| `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` | 3 passed, including two isolated contexts, tablet controls, maintenance, offline recovery, reload, resume and stop |
| `git diff --check` | Passed |

Used local PostgreSQL and Chrome. Docker startup, bundled Chromium and a deployed environment were not exercised. No remaining Phase 2 test blockers.

### Walkthrough

1. Follow [local setup](../README.md#local-development). Open Makati in separate owner and cashier profiles.
2. Toggle maintenance on an idle table, then restore it. Start a standard table, watch the clock and fee, and pause with a reason.
3. Take the cashier offline. Transfer the paused session from the owner profile to an available premium table. Reconnect and refresh the cashier. Confirm the session is paused at the original ₱200 hourly rate.
4. Resume from the cashier and stop with a reason. Both profiles should show **Awaiting settlement** with the same frozen amount.

Settlement, orders and payments remain for Phase 3. Await an explicit request before starting that milestone.

## Phase 1 · Access and branches · 2026-12-17

Implemented and verified against two fresh PostgreSQL 18 databases. Phase 2 is recorded above.

### Decisions

- One role per business membership. Owners manage every branch in their business. Other roles require explicit assignments. Branch grants preserve existing roles. Composite foreign keys bind both sides to the same business.
- Creation and assignment require a reason. The API records the actor, branch, time, action and applicable staff ID in the same transaction. Duplicate grants do not duplicate audit entries.
- Passwords use Argon2id. Five-minute JWTs stay in memory. Each request checks its database session. Refresh cookies are HttpOnly, SameSite Strict, scoped to /auth and Secure in production. Rotation swaps a SHA-256 digest atomically within a fixed seven-day lifetime. Mutations require the configured origin and X-RackLuno header.
- Nuxt runs client-side and imports the shared Zod source. Nest consumes its built CommonJS package. The branch home selects the first authorized branch on initial load and preserves selection when refreshing permissions. Full reloads reselect the first authorized branch.
- The seed creates local demo accounts only. No platform administration, customer accounts, billing, live tables or deployment work was added.

### Verification

Run from the root with Node 24.16.0 and pnpm 10.28.2. The initial directory had no Git metadata. The dependency lockfile is present on disk.

| Command | Result |
| --- | --- |
| `pnpm run setup` | Frozen install, environment preservation, Prisma client generation and shared build passed |
| `docker compose --env-file .env -f infrastructure/compose.yaml config -q` | Passed. Docker daemon unavailable, so container startup was skipped |
| `pnpm migrate` | Applied migration 202612170001_access to both empty databases. Repeat reported no pending migrations |
| `pnpm seed` | Passed twice per database |
| `pnpm dev` | Both servers started and served the test journeys |
| `pnpm lint` | Passed with zero warnings |
| `pnpm typecheck` | All workspaces and root tests passed |
| `pnpm test` | 5 Vitest policy and validation cases passed |
| `pnpm test:integration` | 4 PostgreSQL API cases passed against development and compiled servers |
| `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` | Both journeys passed against development and compiled servers |
| `pnpm build` | Shared, NestJS and Nuxt builds passed |

The compiled pass used `node --env-file=.env apps/api/dist/main.js` and `node apps/web/.output/server/index.mjs` with a second database URL exported for migration, seed, servers and tests. The local servers and disposable cluster were stopped after testing.

The default `pnpm test:e2e` lacked a matching Chromium executable. The `pnpm exec playwright install chromium` download stalled during installation and was canceled. Installed Chrome was used for all successful browser checks. The browser run exposed a shared-module import error that was fixed before the final runs. No deployment or production environment was tested.

### Walkthrough

1. Follow the [local setup](../README.md#local-development). Open two separate browser profiles and sign in as owner and cashier.
2. As owner, create a uniquely named branch and supply a reason. Select the cashier under Staff, enter a reason and grant access.
3. As cashier, refresh permissions and switch to the new branch. Confirm the cashier role appears and management controls are absent.
4. Sign out and revisit the root. Confirm the sign-in screen appears. Sign in as the Blue Chalk owner and check that only Cebu appears.

The API suite additionally substitutes real foreign IDs, verifies database rejection of mismatched assignments, checks same-business denials, rejects role injection and tests concurrent refresh and post-logout rejection. Test branches and audit entries remain in the disposable databases.

### Remaining work

Docker startup and bundled Chromium remain unverified. The Phase 2 request has since been completed.
