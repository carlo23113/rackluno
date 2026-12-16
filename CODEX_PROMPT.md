# RackLuno implementation prompt

Act as the senior full-stack engineer for RackLuno. Read AGENTS.md and README.md, inspect this workspace and briefly summarize your plan. Then implement the requested milestone in the repository. Default to milestone 1 for a new project. If the user requests the next milestone, consult docs/progress.md and verify the current implementation first.

## First session — implement milestone 1

1. Preserve existing files. If starting from these documents alone, scaffold the pnpm and Turborepo workspace, Nuxt web app, NestJS API, shared validation and Prisma database packages. Pin compatible versions and commit the dependency choices to the lockfile. Provide Docker Compose for PostgreSQL, an environment example without secrets and a health endpoint.
2. Model users, businesses, branches, memberships, role assignments and revocable authentication sessions. Add migrations and a repeatable development seed with two unrelated businesses, two branches for the first and one for the second. Include an owner, manager and cashier with distinct scopes. Generate or accept development passwords locally.
3. Implement sign-in, refresh, logout, current user, authorized branch listing, branch creation and staff assignment. Enforce permissions on the API. Owners can manage their own branches and assign existing staff. Managers and cashiers can only select assigned branches. Reject unauthorized role escalation.
4. Build a responsive sign-in screen, authenticated shell, branch switcher, owner branch and staff controls, and a branch home showing the selected branch and signed-in role. Use the temporary RackLuno wordmark. Avoid fabricated revenue and inactive navigation.
5. Add runnable root scripts for setup, migrations, seeding, development, lint, type checks, tests, browser tests and builds. Document exact commands, local URLs and how to obtain demo credentials. Verify from a clean disposable database.

## Milestone 1 acceptance checks

- An owner creates a branch and assigns an existing cashier. The cashier can select it after refreshing permissions.
- Another business's branch cannot be listed, read or changed by substituting its ID. An unassigned branch in the same business is also denied to the cashier.
- A cashier cannot grant themselves owner access. A revoked refresh token fails after logout. Protected pages return signed-out users to sign-in.
- Verify the login and branch switching flow in Playwright. Run the API isolation tests against PostgreSQL and report actual results.

## Subsequent sessions

For each requested milestone, convert its README requirements into testable scenarios, then implement database, API, UI and tests together. For milestone 2 include concurrent session starts, a paused transfer, a reconnect and the ₱250 billing example. For milestone 3 reproduce the ₱320 split payment and retry checkout without duplicating the payment or receipt.

Finish the requested milestone before expanding scope. Record progress, assumptions, commands run and a short manual walkthrough. If a dependency blocks verification, complete independent work and describe the exact limitation. Do not provision paid services or deploy.
