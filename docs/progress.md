# RackLuno progress

## Phase 1 · Access and branches · 2026-12-17

Implemented and verified against two fresh PostgreSQL 18 databases. Phase 2 has not started.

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

Docker startup and bundled Chromium remain unverified. Await an explicit Phase 2 request before implementing live floor and billing.
