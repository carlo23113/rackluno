# Working in RackLuno

Read README.md and the requested milestone before editing. Inspect the repository, nested instructions, existing scripts and Git status. Preserve user changes and reuse established patterns. Keep changes within the requested milestone.

## Implementation

- Use strict TypeScript, feature-oriented NestJS modules and Vue script setup. Keep controllers thin and business rules independently testable. Share schemas across the API boundary. Keep Prisma and secrets server-side.
- Use a reusable AppLogo.vue text wordmark reading RackLuno. Centralize typography, spacing and color tokens. Support light and dark themes, keyboard navigation, visible focus, labeled statuses and tablet touch controls. Handle loading, empty, error and reconnect states.
- Derive tenant and branch access from verified memberships. Validate every resource and Socket.IO room subscription on the server. Scope queries, unique constraints and relations to prevent cross-business references. Test denied access using real IDs from another tenant.
- Hash passwords with Argon2id. Use short-lived JWT access tokens and rotating, revocable refresh tokens. Keep refresh tokens in HttpOnly cookies with appropriate SameSite, CSRF protection and Secure in production. Never log tokens, credentials or payment details.
- Enforce session exclusivity in PostgreSQL. Use transactions for transfers, settlement and stock changes. Make checkout retries idempotent. Audit sensitive actions with actor, branch, timestamp and reason. Publish events after commit.
- Use integer centavos for money. Keep authoritative billing on the server. Test with deterministic timestamps. Avoid per-second database writes.
- Use versioned migrations. Never reset a populated database, overwrite local secrets or deploy without explicit authorization.

## Verification

Use Vitest for domain tests, PostgreSQL integration tests for constraints and isolation, and Playwright for user journeys. Run affected checks plus lint, typecheck and build. Fix regressions. Report exact commands, outcomes, skipped checks and blockers. Update README.md and docs/progress.md with verified setup, decisions and remaining work. Never mark an untested workflow as verified.
