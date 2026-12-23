# RackLuno progress

## Priority 2 · Excel and PDF report exports · 2026-12-23

Open **Reports → Overview** or **Reports → Daily closing** and select **Export Excel** or **Export PDF** after the data loads. Overview requires rerunning the report after edits to branch, dates, interval or cost estimates. Files use the same authorized snapshot as the screen, with no additional data endpoint, database change or deployment. Charts are represented by the data tables. Generated files stay on the user's device. Dates and times are Manila text, amounts are PHP and unavailable drawer counts and variances stay blank in Excel.

Added web dependencies with `pnpm --filter @rackluno/web add -E exceljs@4.4.0 pdfmake@0.2.20` and `pnpm --filter @rackluno/web add -DE @types/pdfmake@0.2.12`. Passed `pnpm lint`, `pnpm typecheck`, `pnpm test` (66), `pnpm build`, `pnpm migrate`, `pnpm seed` on isolated databases and `pnpm test:integration` (43). The build warns about large client chunks. The PDF and Excel libraries load on demand for the selected format.

Both browser download workflows passed. Chrome tests check report scope, numeric profit and expenses, zero drawer variance, PDF structure, and unavailable exports after filter edits or failed refresh. A development smoke check at 390px found no horizontal overflow on either report. A synthetic 366-row workbook reopened with numeric negative values and literal formula-like text. macOS PDFKit counted 366 values over 14 pages, with table headings on every page. Desktop Microsoft Excel and physical printing were not tested.

The first Chrome suite with `--output=/private/tmp/rl-exp1-results` passed both export journeys and timed out in the separate cashier POS flow with a floor connection error (15/16). On a fresh database all 16 passed with `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --output=/private/tmp/rl-exp2-results --workers=1 --global-timeout=240000`. No POS changes were made. `git diff --check` passed.

## Sales history component resolution · 2026-12-23

The running Nuxt development server emitted a runtime lookup for `LazySalesHistory`. The workspace now imports `SalesHistory.vue` using Vue's `defineAsyncComponent`. Verified the transformed workspace with `curl -fsS http://localhost:3000/_nuxt/pages/index.vue`. A local Playwright Chrome smoke test using `node --env-file=.env` opened Sales history from the sidebar and reloaded `/sales`. Both displayed the receipts heading without a component resolution warning or page error.

Passed `pnpm lint`, `pnpm typecheck`, `pnpm test` (64), `pnpm build` and `git diff --check`. The full browser and PostgreSQL suites were not rerun for this import-only fix.

## Priority 2 · Sales transaction history · 2026-12-23

Open **Sales history** beside **POS**, select a branch and search by partial receipt ID, table name or cashier email. Filter by Manila sale dates, type, payment method and refund status. Open a matching receipt to review the order and reprint it, including after shift close. The page is read-only. Refunds remain in Register. The list uses the same POS entitlement, operations permission, branch and selling-shift restrictions as receipt details. Register administrators see branch sales. Other operators see only their own.

Results are ordered by sale time and ID, 25 at a time. The method filter matches any part of a split payment. Refunded receipts show the original amount. No migration, reseed or deployment is needed for this change.

Passed `pnpm --filter @rackluno/shared build`, `pnpm --filter @rackluno/api build`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (64), `pnpm build`, `pnpm migrate` and `pnpm seed` on isolated databases, `npm run monitor:check` and `pnpm test:integration` (43). PostgreSQL tests cover cross-business and unassigned branch denial, selling cashier restrictions, split payments, refund status, literal search, Manila midnight and pagination with tied timestamps.

Passed `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --output=/private/tmp/rl-hist-results --workers=1 --global-timeout=240000` (16). After filter layout changes and additional cashier coverage, the first focused run reloaded POS before navigation completed. The test now waits for the sales URL. Both workflows passed on the final build with `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1 --output=/private/tmp/rl-hist4-test-results -g "record, print and refund|cashier sells from POS"`. Verified mobile receipt lookup after reload, failure and retry, branch switching, reconnect and refunded print output. Hardware printing was not tested. Lint, type checking and `git diff --check` passed after the test correction.

## Priority 2 · Daily sales closing report · 2026-12-23

Open **Reports → Daily closing**, choose a branch and Manila date, review discrepancies and print or save a PDF. A repeatable-read snapshot reconciles receipt totals, items, table fees, payments by method and cash movements across shifts. The report separates opening float and prior net cash from current-day activity. Each shortage or overage remains visible even if the total variance is zero. Open drawers and unsettled sessions are flagged at the cutoff. Expenses and recorded product costs inform estimated profit independently of the drawer. Missing costs use a zero estimate. Closing is read-only. No transaction lockout, permanent close record, provider verification, migration or deployment was added.

Passed `pnpm --filter @rackluno/shared build`, `pnpm --filter @rackluno/api build`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (64), `pnpm build`, `pnpm migrate` and `pnpm seed` on isolated databases, `pnpm test:integration` (42), `npm run monitor:check` and `git diff --check`. Tests cover Manila midnight, overnight cash, offsetting variances, cross-tenant and unassigned branch denial, future dates, separate refund shifts and split tenders. The local development API denied an anonymous report request with 401.

Passed `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1 --output=/private/tmp/rl-daily2-test-results -g "record, print and refund"` (1) with open and balanced drawers, 390px layout, A4 PDF generation, empty date, failed refresh and automatic recovery. Hardware printing was not tested. The first full browser run found that a supplier test assumed an empty Makati directory after integration fixtures created another supplier. Updated it to search for the specific Pasig supplier and verify isolation. All 16 browser tests passed on the full rerun with `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --output=/private/tmp/rl-daily3-results --workers=1 --global-timeout=240000`.

## Priority 2 · Supplier management · 2026-12-23

Added **Stock & expenses → Suppliers** for each branch with Inventory and stock management access. Add a supplier, assign it as a product’s preferred supplier in Stock, then search the supplier directory for that product. Expand linked products and select **Restock** to open the adjustment form with the supplier selected. The actual delivery supplier is optional. Movement history retains the original supplier name after edits or archival. Archived suppliers keep existing links and can be restored. No purchase orders, automatic contact, cost recalculation or expense creation are included.

Passed `pnpm generate`, `pnpm --filter @rackluno/shared build`, `pnpm --filter @rackluno/api build`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (62), `pnpm build`, `pnpm migrate` and `pnpm seed` on isolated databases, `pnpm test:integration` (41), `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1 --global-timeout=240000` (16) and `git diff --check`. Tests cover denied assignments and deliveries with real foreign and sibling branch IDs, PostgreSQL constraints, duplicate names, stale edits, delivery retries, unchanged purchase costs and audit records. The extended mobile check initially reloaded before navigation completed. After waiting for the Suppliers URL, `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1 --output=/private/tmp/rl-supp3-test-results -g "manager adjusts stock"` passed (1), including reload, edit, archive, restore and switching branches at 390 pixels.

Ran `pnpm db:backup` with successful isolated restore verification and applied the only pending migration `202612230027_suppliers` on the local development database with `pnpm migrate`. Passed `npm run monitor:check`. No local reseed or production deployment.

## Priority 2 · Product purchase costs · 2026-12-23

Set an optional cost per sellable unit in Products or the Register shortcut. The product form previews unit gross profit and margin. Table orders and counter sales retain the cost at order creation. The API excludes costs from register menus, floor responses and receipts. Reports split recorded costs from estimates, show product gross profit and reverse costs on the refund date. The percentage applies only to unknown costs. An explicit zero is preserved. Costs are maintained manually per branch product. Stock deliveries do not recalculate cost. Avoid duplicate expense entries for purchases included in unit costs.

Passed `pnpm generate`, `pnpm --filter @rackluno/shared build`, `pnpm --filter @rackluno/api build`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (61), `pnpm build`, `pnpm migrate` and `pnpm seed` on disposable databases, `pnpm test:integration` (40), `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1 --global-timeout=240000` (16) and `git diff --check`. A focused Chrome rerun with `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1 --output=/private/tmp/rl-cost2-test-results -g "record, print and refund"` passed the added checks for ₱21 cost and ₱49 gross profit on a ₱70 table sale and exclusion of the unit cost from the print view. Tests also cover edits, mixed-cost receipts, free items, rounding, cross-branch denials and refunds after a cost change.

Ran `pnpm db:backup` with isolated restore verification before applying the single pending local development migration `202612230026_product_cost` with `pnpm migrate`. Verified existing product and order costs stayed unset and `npm run monitor:check` passed. No historical cost backfill, local reseed or production deployment.

## Priority 2 · Low-stock alerts · 2026-12-23

Added branch-specific in-app alerts for active products in **Stock & expenses → Stock**. The sidebar badge refreshes every 30 seconds while visible and receives Stock page updates. Choose **Alerts only** to sort by availability. A product with five available units or fewer triggers the default alert. Selecting a product lets authorized staff adjust that threshold. Zero limits alerts to unavailable items. Changes are audited and stale writes are rejected. Open bills reduce availability before checkout. Archived products stay out of the count. No email, SMS or push delivery was added.

Passed `pnpm generate`, `pnpm --filter @rackluno/shared build`, `pnpm --filter @rackluno/api build`, `pnpm migrate` and `pnpm seed` on isolated databases, `pnpm lint`, `pnpm typecheck`, `pnpm test` (60), `pnpm test:integration` (40), `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1 --global-timeout=240000` (16), `pnpm build` and `git diff --check`. Integration tests covered cross-tenant IDs, permissions, stale edits, audit deduplication, reservation thresholds, restocking and archiving. A build after formatting exposed a multiline inline Vue handler. Moved the filter toggle into a function, repeated build, lint, typecheck and unit tests, then passed `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1 -g "manager adjusts stock"` (1) against the rebuilt app.

Verified a local backup via `pnpm db:backup`, applied the only pending local development migration `202612230025_low_stock` via `pnpm migrate` and verified the five-unit default on existing products. `npm run monitor:check` passed and the running local API rejected an unauthenticated alert request with 401. No local reseed or production deployment.

## Production monitoring and error tracking · 2026-12-23

Added platform-owner Monitoring at `/platform?view=monitoring`, API request references, bounded incident grouping, structured stderr events, a PostgreSQL readiness probe and a token-protected Prometheus endpoint. The browser sends only a portal and an error category while signed in. Tenant accounts cannot read the dashboard or report platform errors. The dashboard refreshes every 30 seconds. Readings are local to each API process. External log collection, Prometheus scraping, retention and alert delivery remain unconfigured and untested. No deployment, migration or production secrets changed.

Passed `pnpm --filter @rackluno/shared build`, `pnpm --filter @rackluno/api build`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (59), `pnpm build`, `pnpm migrate` and `pnpm seed` on disposable databases, `pnpm test:integration` (39), `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1 --global-timeout=240000` (16) and `git diff --check`. The first monitoring test tried a session revoked by an earlier test. Moving it before revocation verified 403 for both businesses. The final authorization check was covered by a fresh integration run and `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1 -g "platform owner onboards"` (1), including the 390px layout, stale state and reconnect. Browser verification checked that a synthetic error message never entered the report payload.

Passed `npm run monitor:check` against a healthy isolated API. With a separate API configured for an unreachable database, `NUXT_PUBLIC_API=http://localhost:3195 npm run monitor:check` exited nonzero as expected. Verified HTTP 200 for liveness, 503 for readiness, 404 for disabled metrics and a matching incident reference without the query marker. Integration tests also verified authenticated metrics with a temporary token.

## Automated PostgreSQL backups and restore testing · 2026-12-23

Installed the local macOS LaunchAgent for 03:00 daily with hourly catch-up. It retains 14 encrypted, restore-tested archives per database by default. No application migration, live database writes, production deployment or external storage changes.

On the isolated PostgreSQL database, three runs of `pnpm db:backup` with `BACKUP_RETENTION=2` kept two archives. Passed `pnpm db:restore:test`, `pnpm db:backup:status`, `pnpm db:restore:export <older-filename> /private/tmp/rl-backup-test/recovery.dump` and `pg_restore -l /private/tmp/rl-backup-test/recovery.dump`. Unit tests cover tampering, wrong keys, overwrites, database separation, rotation selection and missed runs.

Ran `pnpm db:backup:install`. The first restore rejected an incompatible pg_attver parameter from Homebrew pg_dump 18.4 against Compose PostgreSQL 18.7. Using Compose's matching pg_dump fixed it. Verified the installed job with `launchctl kickstart gui/$(id -u)/com.rackluno.backup` twice. The first retry published a verified archive and the next skipped duplicate creation. Passed `pnpm db:restore:test` again on that saved local archive and `pnpm db:backup:status`. Key and archive permissions were 0600.

Passed `pnpm lint`, `pnpm typecheck`, `pnpm test` (57), `pnpm build`, `pnpm migrate` and `pnpm seed` on an isolated database, `pnpm test:integration` (38), `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1 --global-timeout=240000` (16) and `git diff --check`. The actual overnight trigger, uninstall, off-site recovery and production cutover remain untested. Keep a separate secure key copy and arrange off-site storage before relying on this for disaster recovery.

## Development API restart recovery · 2026-12-23

The API watcher stalled during shutdown while an established display connection continued polling after Prisma disconnected. The web app and PostgreSQL remained reachable. Restarted the stalled API child and verified local owner sign-in, audit history, session refresh and live floor connectivity. Nest now closes lingering connections on non-production shutdown. Prisma disconnects after the HTTP server closes. Production retains graceful HTTP shutdown.

An isolated restart with Chrome on the live floor and display polling active completed in 7 ms with no server errors on the polling requests. The floor reconnected automatically. A separate PostgreSQL deadlock during verification exposed a conflicting lock order for employee creation. The employee transaction now takes the branch key lock before creating the business membership. A disposable concurrency check verified that the competing business lock could be acquired immediately and the pending employee creation completed after branch release.

Passed `pnpm lint`, `pnpm typecheck`, `pnpm test` (53), `pnpm build`, `pnpm migrate` and `pnpm seed` on isolated databases, `pnpm test:integration` (38), `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1 --global-timeout=240000` (16) and `git diff --check`. No schema changes or deployment.

## Dedicated audit log viewer · 2026-12-23

Business owners can review the existing business and branch audit events at `/audit`. The new `AUDIT` employee permission is opt-in and limited to assigned branches. Platform owners review platform events at `/platform?view=audit`. The two authenticated feeds stay separate. Personal account events remain private. The viewer adds no write operations, migration or new event collection.

Both views support scope, actor, action, reason or ID and inclusive Manila dates. Results use a descending timestamp and event ID cursor. Open an event to see its recorded action, IDs and UTC timestamp. Names and emails come from the current related records.

Passed `pnpm --filter @rackluno/shared build`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (53), `pnpm build`, `pnpm migrate` and `pnpm seed` on disposable databases, `pnpm test:integration` (38), `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1 --global-timeout=240000` (16) and `git diff --check`. PostgreSQL tests covered denied cross-tenant and unassigned branch access, permission revocation, Manila midnight boundaries and 27 events at the same timestamp. Chrome covered employee grants, mobile filtering in both portals, keyboard expansion and empty results. Additional isolated Chrome checks covered reload, older and newer pages and dark mode at 390 pixels. Earlier tests reused a logged-out session and queried dropdowns or results before the expected state. The corrected suite passed in full. No live data changes or deployment.

## Reservation conflict improvements · 2026-12-23

Calendar and Bookings check the complete interval before enabling confirmation. The branch-scoped preview identifies the first conflicting booking, maintenance or walk-in and offers up to three other tables without exposing customer details. Confirmation repeats the checks under the existing branch lock. Adjacent bookings remain valid. No database migration is required.

Checked-in transfers now respect upcoming bookings at the destination. The calendar and reservation checks protect the remaining booked time there while the session is active. The original booking remains in place. Manual stop and overrun policies are unchanged.

Passed `pnpm --filter @rackluno/shared build`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (52), `pnpm build`, `pnpm migrate` and `pnpm seed` on disposable databases, `pnpm test:integration` (37), `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1 --global-timeout=240000` (16) and `git diff --check`. Tests covered overnight intervals, operating hours, tenant isolation, checked-in transfers, open walk-ins, adjacent slots, alternative selection and a booking made by another user after preview. The first browser run assumed suggested tables had default names. The corrected test accepts custom names. An intermediate run required stopping a stalled worker after all assertions passed. The final run exited cleanly in 1.9 minutes.

## Inventory stock reservation · 2026-12-23

For Inventory-enabled plans, the API totals non-voided lines on unsettled sessions by business, branch and product. The same branch lock protects order entry, counter sales, adjustments and checkout. This includes existing bills without a backfill. Draft carts do not hold units. Pauses, transfers and stops retain reservations. Voids release units and settlement converts them into a single deduction per product. Existing stock movements and refund rules stay unchanged.

POS and table menus use the branch’s available quantity. Products shows availability and any held units. Stock shows on-hand, reserved and available counts, flags pre-existing shortages and blocks removals that would consume reserved units.

Passed `pnpm --filter @rackluno/shared build`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (52), `pnpm build`, `pnpm migrate` and `pnpm seed` on isolated databases, `pnpm test:integration` (37), `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1` (16) and `git diff --check`. PostgreSQL tests covered concurrent orders for the last unit, counter sales, stock removals, transfers, voids, failed settlements and recovery from existing overbooked stock. Chrome verified that adding two of eight teas left six available and prevented removing seven. No deployment or changes to live data.

## Cash received and change · 2026-12-23

Counter sales, table checkout and subscription closeout share a live cash calculator. It uses integer centavos, preserves electronic amounts when filling exact cash, and blocks settlement for short payments, invalid amounts and excess electronic payments. Only cash retained goes into the existing server-validated payment list. Gross cash received and change are transient and do not appear on reprinted receipts. No schema change is required.

Passed `pnpm lint`, `pnpm typecheck`, `pnpm test` (52), `pnpm build`, `pnpm migrate` and `pnpm seed` on an isolated database, `pnpm test:integration` (36), `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1` (16) and `git diff --check`. Chrome covered table change, counter split payments, short cash, exact cash and receipt totals. Subscription closeout uses the same form and had no separate calculator journey.

## Calendar availability by Manila date · 2026-12-23

The calendar clips opening windows to the selected Manila date and skips closure calculations on fully open days. The heading identifies the branch, date and hours. Returning to the tab or reconnecting refreshes the schedule.

The original unexpected closures could not be reproduced. With Makati’s saved schedule unchanged, Chrome at mobile width showed Monday 09:00–22:00 and zero Closed blocks across all four time ranges each day from Tuesday, December 29 through Sunday, January 3. Regression tests cover all 336 half-hour slots across the week and overnight windows.

The first mobile regression run counted the Time header as an extra table. The corrected test counts table cells in the first time row and passed in the full checkout verification run above.

## Configurable operating hours · 2026-12-22

Owners can configure a Manila-time week in Settings and override it by branch. Each day supports one custom window, 24 hours or closed. Overnight windows carry into the following day. The API checks reservations, walk-in starts and extensions under the existing transaction locks. The calendar splits partial slots, the floor and public board show closures, and new receipts use the effective schedule. Existing reservations remain valid. Closing does not automatically stop timers or billing. Occupancy reporting retains its existing elapsed-time calculation.

Applied `202612220024_operating_hours` locally and verified with `cd packages/database && node --env-file=../../.env node_modules/prisma/build/index.js migrate status`. No existing hours were inferred from receipt text. Passed `pnpm generate`, `pnpm --filter @rackluno/shared build`, `pnpm migrate`, `pnpm seed` (isolated databases only), `pnpm lint`, `pnpm typecheck`, `pnpm test` (47), `pnpm build`, `pnpm test:integration` (36), `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1` (16) and `git diff --check`. Additional isolated checks verified inherited closure, public board statuses and check-in for an existing reservation during a closed period. No production deployment.

## Business and branch settings · 2026-12-22

Added owner-only Settings and a Branches shortcut. Owners can rename the business and branches and customize the address, phone, contact email and receipt footer. Blank branch fields inherit business defaults. Opening hours are informational. New POS receipts store their original details for reprinting. The API checks ownership, branch scope and edit versions, and audits each save. Applied migration `202612220023_store_settings` locally. Confirmed with `cd packages/database && node --env-file=../../.env node_modules/prisma/build/index.js migrate status`.

Passed `pnpm generate`, `pnpm --filter @rackluno/shared build`, `pnpm migrate`, `pnpm seed` (isolated databases only), `pnpm lint`, `pnpm typecheck`, `pnpm test` (44), `pnpm build`, `pnpm test:integration` (35), `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1` (16) and `git diff --check`. Covered owner and tenant isolation, concurrent saves, receipt reprints after editing, default inheritance and mobile branch switching. Inspected desktop light and mobile dark layouts in Chrome, and verified renames, reload and duplicate-name handling with disposable records. Physical receipt printing and production deployment were not tested.

## Force logout from all devices · 2026-12-22

The header offers local and all-device sign-out. Business owners can select **Users → Force logout** for active employees and customers whose accounts belong exclusively to the business. A reason is required. The server protects owners, platform administrators and accounts with multiple memberships. Session revocation and audit recording commit together. Live floor connections disconnect after commit. Foreground portals recheck on focus, reconnect and at 20-second intervals. Shifts and account status remain unchanged.

Passed `pnpm generate`, `pnpm --filter @rackluno/shared build`, `pnpm migrate` and `pnpm seed` (isolated database), `pnpm lint`, `pnpm typecheck`, `pnpm test` (43), `pnpm build`, `pnpm test:integration` (34), `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1` (15), and `git diff --check`. Verified separate Chrome contexts for an owner and two employee devices, self-service logout, fresh sign-in, cross-business denial, open shift preservation, token rejection and a live socket disconnect. No production deployment.

In `packages/database`, `node --env-file=../../.env node_modules/prisma/build/index.js validate` passed. Running the same CLI with `migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code` returned 2 for pre-existing foreign key differences on Business, PlatformAudit and SubscriptionInvoice. Comparing the HEAD schema to the updated schema with `migrate diff --from-schema-datamodel "$base/schema.prisma" --to-schema-datamodel prisma/schema.prisma --exit-code` returned 0. The AccountEvent mapping requires no migration. The unrelated differences remain unchanged.

## Deactivation troubleshooting · 2026-12-22

The owner directory now returns open shift branch IDs for each account. The deactivation dialog lists the affected branches and explains how the employee can reconcile the drawer. **Check shifts again** refreshes eligibility and keeps the reason when a shift opens during editing. A stale account version refreshes the directory and asks the owner to review the account separately. No schema change was needed.

An isolated Chrome check with a disposable cashier verified the branch warning, simulated closeout, recheck and stale-version message. The integration test checks open and closed shift results, and the mobile browser test simulates a shift opening during confirmation. Development shifts and account statuses were left unchanged.

Passed `pnpm migrate` and `pnpm seed` on a fresh isolated database, `pnpm lint`, `pnpm typecheck`, `pnpm test` (43), `pnpm build`, `pnpm test:integration` (33), `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1` (14) and `git diff --check`.

## Account activation and deactivation · 2026-12-22

Business owners can filter by status and activate or deactivate staff and customers in Users. Changes require a reason and the current access version. They preserve branch assignments, permissions, discounts and bookings. Open cashier shifts prevent deactivation. The API protects owner and platform administrator accounts, checks active memberships and rechecks live connections after commit. Losing the last active membership revokes sessions and outstanding recovery links.

Migration `202612220022_account_status` applied locally with all existing memberships active. Confirmed with `cd packages/database && node --env-file=../../.env node_modules/prisma/build/index.js migrate status`. Passed `pnpm generate`, `pnpm --filter @rackluno/shared build`, `pnpm migrate`, `pnpm seed` (isolated database only), `pnpm lint`, `pnpm typecheck`, `pnpm test` (43), `pnpm build`, `pnpm test:integration` (33), `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1` (14) and `git diff --check`.

Tests covered owner protection, cross-business denial, retained access to another business, open shifts, stale updates, auditing and mobile staff status changes. Additional disposable-account checks verified live socket disconnection, rejected login and refresh, restored login, customer booking selection and discount preservation. No production deployment.

## Forgot password and change password · 2026-12-22

Added email recovery from sign-in and a signed-in password dialog in the shared header. Migration `202612220021_password_recovery` adds reset digests, expiry and account-level password events. Applied locally and confirmed with `cd packages/database && node --env-file=../../.env node_modules/prisma/build/index.js migrate status`. Each successful update clears outstanding reset credentials and revokes the user’s sessions in the same transaction. Recovery links last 15 minutes with a one-minute resend interval.

Passed `pnpm generate`, `pnpm migrate`, `pnpm seed` (isolated database only), `pnpm --filter @rackluno/shared build`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (43), `pnpm build`, `pnpm test:integration` (32) and `git diff --check`. Verified expired and reused links, simultaneous reset submissions, incorrect current passwords and session revocation.

With local Mailpit, `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1` passed the 13 existing journeys. After correcting the new test’s branch selector and waiting for the recovery page before entering the email, `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e tests/password.spec.ts --workers=1` passed. This covered a disposable employee account, email recovery, password change and signing back in after each update at 390×844. Production SMTP delivery remains unconfigured and untested.

## Optional public table display · 2026-12-22

Owners can enable, replace and disable a signed-out display link per branch under **Branches → Public table display**. Migration `202612220020_public_display` was applied locally with no links created. Anyone with a valid link can see that branch’s shop, room and table names, statuses and timers. The browser sends the link key from the URL fragment in a request header. Each read checks the subscription and timer entitlement and selects only the fields needed for the board. The public view shares the billing clock’s pause and deadline rules. Clocks tick locally between five-second refreshes.

Passed `pnpm generate`, `pnpm migrate`, `pnpm seed` (isolated database only), `pnpm --filter @rackluno/shared build`, `pnpm --filter @rackluno/billing build`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (42), `pnpm build`, `pnpm test:integration` (31), `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` (13) and `git diff --check`. Checked access denial, replacement, revocation, status changes and a signed-out browser. With sample data, checked layouts at 390×844, 1280×720, 1366×768 and 1920×1080, page rotation and recovery after a simulated outage. Headless Chrome denied full screen and showed the fallback. Entering and exiting full screen passed in Chromium headless shell. Physical shop monitors and separate-device networking remain untested.

## Product management permission · 2026-12-22

Owners can grant **Manage products** in **Users → Roles & permissions** independently of operations and register administration. The Products page, category and thumbnail edits, archive and restore operations, opening stock and Register shortcut use this permission. Register administration still controls refunds, voids and branch receipts. Branch assignments and plan restrictions continue to apply.

Migration `202612220019_product_permission` preserves product access for employees with custom Operations and Register Administration grants. It increments their access versions to reject stale edits. Verified with a temporary PostgreSQL table that only the eligible record changed and a repeat run changed none. Applied locally without reseeding.

Passed `pnpm generate`, `pnpm migrate`, `pnpm seed` (isolated database only), `pnpm lint`, `pnpm typecheck`, `pnpm test` (41), `pnpm build`, `pnpm test:integration` (30), `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` (13) and `git diff --check`. Chrome covered saving the permission and restoring defaults. API tests covered product-only access, cross-business denial and removing product access while retaining register administration. Other browser engines were not tested.

## Built-in product thumbnails · 2026-12-22

Replaced product photo uploads with a keyboard-accessible thumbnail picker shared by the add and edit workflows. Auto previews the illustration based on common English product and category keywords. Seven manual choices override Auto. Products and POS use the same local artwork. Product changes use validated JSON, and the photo endpoint was removed. Payment proof uploads are unchanged.

Applied `202612220018_product_thumbnails` to isolated PostgreSQL and then to the local development database without reseeding it. Existing and Register-created items default to Auto. Legacy product photos are preserved and excluded from catalog and register responses.

Checked the picker in dark mode at desktop and phone sizes. Chrome verified automatic preview, manual selection, keyboard changes and the matching POS illustration. PostgreSQL integration tests confirmed invalid thumbnail and photo fields are rejected and the selected thumbnail survives archiving and restoration. Safari and physical devices were not tested.

Passed `pnpm generate`, `pnpm migrate`, `pnpm seed` (isolated database only), `pnpm --filter @rackluno/shared build`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (40), `pnpm build`, `pnpm test:integration` (30), `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` (13) and `git diff --check`.

## Products · 2026-12-22 (initial version)

Added **Products** at `/products` for branch operators with Register Administration and POS access. Add or edit a product, enter a category, upload or remove a photo, then filter the menu in POS. Archive and restore preserve inventory and historical orders. The existing Register shortcut still creates products in General. Stock adjustments stay in Stock & expenses.

Migration `202612220017_products` adds category, archive state, revision and optional WebP thumbnail to MenuItem. Applied on isolated PostgreSQL first and then on the local development database without reseeding it. Product edits are version checked and audited under the branch lock. The sales menu excludes archived items and POS loads active photos separately from frequent register updates.

Checked desktop and phone layouts in Chrome. Verified invalid image rejection, adding a product with a PNG, changing its price, showing the photo in POS, filtering, archiving and restoring. A second dark-mode Chrome session confirmed that removing a photo restored the illustration and cleared an affected unsent cart with a warning. Integration coverage includes tenant and branch isolation, stale writes, audit records, archived sales rejection, stock and original order prices. Safari, physical devices and large photo catalogs remain untested.

Passed `pnpm generate`, `pnpm --filter @rackluno/shared build`, `pnpm migrate`, `pnpm seed` (isolated databases only), `pnpm lint`, `pnpm typecheck`, `pnpm test` (40), `pnpm build`, `pnpm test:integration` (30), `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --output=/private/tmp/rl-p2-results` (13) and `git diff --check`. The final run includes the fix for the photo removal button and waits for POS before choosing its category filter.

## Portal design refresh · 2026-12-22

The tenant, customer and platform portals share responsive navigation, a collapsible desktop sidebar, a Manila clock and updated light and dark themes. The live floor shows branch occupancy, room filters and illustrated tables. Customer bookings group membership details with reservation controls. Platform billing highlights payments awaiting review. Permissions, subscription rules and billing calculations are unchanged.

Table cards use blue felt for the Premium category. POS illustrations match common English product names and use a package for unmatched items. Labels and prices remain visible independently of the artwork.

Checked representative layouts in Chrome at phone, tablet and desktop widths from 390 to 1440 CSS pixels. Fixed the mobile POS grid after finding clipped prices and confirmed all four demo product cards fit. Safari and physical devices remain untested.

Passed `pnpm generate`, `pnpm migrate`, `pnpm seed`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (40), `pnpm build`, `pnpm test:integration` (29), `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` (13) and `git diff --check`. After two runs overlapped on the test server ports, the integration and browser suites passed sequentially on a fresh isolated PostgreSQL database. Browser coverage includes keyboard sidebar toggling, mobile occupancy and room filtering.

## Table plan limits · 2026-12-22

Live floor and Manage tables disable **Add table** when the business reaches or exceeds its plan limit. The server checks non-archived tables across every branch. Managers receive only the limit flag. Restoring an archived table uses the same capacity check. An explanation appears while capacity is exhausted. Unlimited plans skip the count.

Verified in Chrome against an isolated database that decreasing the limit below existing usage disables Add table, increasing it restores availability, and another branch taking the last slot disables an open add form. Archiving the last table re-enabled the button without reloading. Verified Blue Chalk’s unlimited plan on the local development server without changing tables.

Passed on isolated PostgreSQL with `pnpm generate`, `pnpm migrate`, `pnpm seed`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (40), `pnpm build`, `pnpm test:integration` (29), `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` (13) and `git diff --check`.

## Manual subscription payment review · 2026-12-22

Tenant owners can request an activation or renewal invoice, pay externally, and submit the method, reference and screenshot from **Subscription**. Cancelled tenants can request a new activation but stay restricted pending confirmation. Paused tenants still need administrator assistance. **Platform → Invoices → Awaiting review** lists submissions. Reviewers verify the deposit, then approve or reject with a reason. Approval and settlement share a transaction. Rejected attempts remain in the database and owners can correct and resubmit. The existing manual record action remains available when no proof is pending.

Migration `202612220016_subscription_payment_proof` adds tenant-scoped proof records and uniqueness constraints. The API validates and re-encodes images, stores them privately and restricts retrieval to platform administrators. Automated collection, account verification, automatic retention cleanup and notifications remain outside this workflow.

Verified on isolated PostgreSQL with `pnpm generate`, `pnpm migrate`, `pnpm seed`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (40), `pnpm build`, `pnpm test:integration` (29), `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` (13) and `git diff --check`. All passed. Coverage includes invalid and oversized uploads, foreign access, duplicate references, rejection, resubmission, concurrent approval and the browser flow through invoice review on a phone-sized viewport.

Applied the additive migration to the shared local database and checked both portal controls in Chrome without creating billing records. The database had two tenants and zero invoices at verification. The previously recorded invoice remains in the separate preview database. No data restoration was performed.

## Shared local development database · 2026-12-22

Consolidated both portals on port 3000, the API on 3001 and Studio on 5555 using the Docker database `rackluno` on port 5434. Retired the separate preview API on 3291. The former preview URL on 3290 forwards to 3000 for the current session only. Use the standard portal links after a restart.

Created private `pg_dump -Fc` backups of both databases and checked their archive listings with `pg_restore --list`. The preview database remains separate as a historical copy. A serializable Prisma transaction imported Corner Pocket’s Starter cancellation, paid invoice and six audit records, matching actors by email and verified role. Blue Chalk retained its Enterprise trial. Existing local credentials, memberships and branch records were preserved. No reset, reseed or migration was needed.

A local Playwright check in Chrome matched the same paid invoice ID in both portals and the Studio SubscriptionInvoice response. No billing command was issued during verification. `pnpm lint`, `pnpm typecheck`, `pnpm test` (40), `pnpm build` and `git diff --check` passed. The full integration and browser suites were skipped for this data and documentation change to keep test transactions out of the shared database.

## Local Prisma Studio connectivity · 2026-12-22

The temporary PostgreSQL cluster lost startup files. Its files were left untouched. Docker had no existing RackLuno volume. Started Docker Desktop and ran `docker compose --env-file .env -f infrastructure/compose.yaml up -d --wait postgres` on port 5434. Applied 15 migrations with `pnpm migrate` and initialized only the new volume with `pnpm seed`. The two demo businesses do not include prior local records. Recovering those requires a separate backup or recovery effort.

Verified `pnpm db:studio` on port 5555, replayed the reported Prisma Business query and checked its Studio response in Chrome after restarting Docker and the Compose service. Both businesses persisted. Keep Docker Desktop running while using Studio or the development API.

## Subscription enforcement and renewal · 2026-12-22

Migration `202612220015_subscription_access` adds tenant payment grace and invoice activation requests. Review legacy tenants before upgrading. Every workspace needs a catalog plan and a valid trial or active period. Existing demo businesses keep their current terms. Newly seeded businesses start a 30-day Enterprise trial. Access uses inclusive Manila dates, zero to 90 optional grace days for active subscriptions, and the earliest unpaid renewal date. The effective status is computed on access. No expiry task or token replacement is required.

Owners can view invoices and request activation or renewal at `/subscription`. Only platform administrators confirm external payments. Admin subscription edits void pending activations. Restricted operators can stop and settle existing play and close their shifts in assigned branches. Workspace requests, live room entry and event delivery check access. Membership checks for read-only floor and POS transactions use their repeatable-read snapshot to avoid PostgreSQL serialization errors during concurrent assignment changes. Writes retain membership locks.

Verified with isolated PostgreSQL on port 55438. `pnpm generate`, `pnpm migrate`, `pnpm seed`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (40), `pnpm build` `pnpm test:integration` (29), `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` (13) and `git diff --check` passed. The browser journey covered a blocked owner, platform activation and payment, restoration without signing in again and the next renewal request. Integration coverage includes cross-tenant denials, employee and customer restrictions, duplicate requests, paid activation, suspended checkout and reconciliation, and restoring an expired plan. A separate Socket.IO check confirmed disconnect on pause, rejected re-entry and restored access with the same token. Inspected the restricted preview in Chrome at desktop and phone sizes in light and dark themes.

The isolated preview on port 3290 received the migration without reseeding. The original database on port 5434 was offline and remains unchanged. Payment processing, automatic collection and email reminders remain future work.

## Platform portal redesign · 2026-12-22

The platform uses the client workspace header and navigation styles. Tenants, Plans and Invoices share the fixed left sidebar at 1100px and above, and the horizontal navigation row below that width. The dashboard and plan cards respond to the space left beside the sidebar. Chrome checks confirmed the change at 1100px and 1099px, with no horizontal overflow at 390, 840, 1024, 1099, 1100 and 1360px. The platform browser test checks the navigation direction and current page on desktop and mobile.

The platform navigation links to Tenants, Plans and Invoices. The tenant overview brings revenue, account counts and unpaid balances together with a searchable directory and subscription details. Plan cards compare capacity, enabled features, assigned tenant counts and discounted prices. The new invoice directory filters all businesses by status, owner, plan or ID. Selecting an invoice opens its tenant and moves keyboard focus to the invoice. Open and overdue filters are mutually exclusive. These changes reuse the existing API and billing rules.

Checked the overview, plan editor and invoice directory in Chrome at phone, tablet and desktop widths with light and dark themes. An intercepted browser response supplied a past-due invoice for the overdue filter check without changing stored data. The isolated local preview uses port 3290. The original database on port 5434 remains offline. The portal still loads the complete directory and invoice history in memory.

On isolated PostgreSQL, `pnpm generate`, `pnpm migrate`, `pnpm seed`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (35), `pnpm build`, `pnpm test:integration` (28), `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` (13) and `git diff --check` passed. No applicable checks skipped. The browser journey includes filtering a paid invoice on mobile, opening it, checking focus and reloading the tenant.

## Editable subscription plans · 2026-12-22

Migration `202612210014_plans` adds Starter, Professional and Enterprise. In **Platform → Plans**, create or edit a plan, configure the six features, caps, independent monthly and yearly prices and whole-percent yearly discount. Use **Tenants → Edit subscription** to assign the plan and billing cycle. Default annual list prices equal twelve monthly payments with zero discount. Enterprise has unlimited branches and tables. Unassigned and legacy tenants keep prior access until assigned. Lower limits prevent additions and restores while preserving existing resources.

Plan updates apply across subscribers. Issued invoices retain their amount and cycle. The API checks tenant features and employee access, serializes capacity checks and rejects changes that could strand open sessions, shifts or pending reservations. Refresh permissions to update menus. POS can operate without stock tracking. Timer-only businesses can confirm external settlement without generating POS receipts.

Verified on separate PostgreSQL 18 with `pnpm generate`, `pnpm migrate`, `pnpm seed`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (35), `pnpm build`, `pnpm test:integration` (28), `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` (13) and `git diff --check`. All passed. Checked concurrent table additions, limits on restores and branches, stale edits, access changes, invoice pricing, leap-day renewal and the browser journey from plan creation through payment. Inspected the plan list and mobile editor in Chrome.

The original local PostgreSQL service on port 5434 was offline and its temporary cluster lacked startup files. No migration was applied to that cluster. Recover the original instance before upgrading it with `pnpm generate` and `pnpm migrate`. Verification and the demo preview used isolated data. Gateway payments and automatic suspension remain outside this change.

## Platform owner portal · 2026-12-21

Added dedicated platform access at `/platform`, separate from tenant roles. Sign in locally as `platform@rackluno.test` using the development password. Select **Create tenant** to provision an owner, then **Edit subscription**, **Issue invoice** and **Record payment**. Existing tenants start unassigned. The platform tracks active monthly plan value, unpaid balances and the most recent changes per business.

Migration `202612210013_platform` adds platform access, per-business subscription terms, invoice snapshots, unique non-void invoices per due date and platform audit records. Concurrent edits use subscription versions. Recording full payment advances a matching active billing date by one month. Month-end dates stay at month end.

The local upgrade used `pnpm generate`, `pnpm migrate` and `pnpm --filter @rackluno/database seed --platform-only`. Verified the desktop dashboard and phone subscription dialog in Chrome. The first desktop check exposed a sidebar style collision, corrected with a dedicated tenant layout. The browser suite respects the login throttle and retries after the server-specified delay.

Passed on disposable PostgreSQL with `pnpm generate`, `pnpm migrate`, `pnpm seed`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (34), `pnpm build`, `pnpm test:integration` (28), `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` (13) and `git diff --check`. No applicable checks skipped. Verified cross-tenant invoice denial, role separation, concurrent issuance, void and replacement, paused billing, snapshot pricing, monthly renewal and onboarding through payment in Chrome.

Remaining work includes production platform account provisioning, gateway payment confirmation, automatic invoicing, notifications and access enforcement for expired subscriptions. The first version loads the full tenant and invoice list. Add pagination before large-scale use.

## Employee roles and permissions · 2026-12-21

Owners can edit employee roles, individual permissions and assigned branches in **Users → Roles & permissions**. Manager, Cashier and Staff are presets. Permissions apply across the employee’s assigned branches. New named roles and different permissions per branch are outside this editor. Employees use **Refresh permissions** to refresh their navigation. The API checks current access on subsequent requests.

Migration `202612210012_employee_access` preserves existing role defaults. Access edits require a reason and write audit records. Stale edits and removal of branch or checkout access during an affected open shift are rejected. Tested cross-business denial, concurrent updates, permission changes and revocation on an existing login, and saving role, report and branch changes through Users.

Passed on disposable PostgreSQL with `pnpm generate`, `pnpm migrate`, `pnpm seed`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (30), `pnpm build`, `pnpm test:integration` (27), `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` (12) and `git diff --check`. A separate reseed check preserved the demo employee’s revoked branch. Checked the dialog at 390×844 and 1360×900 in Chrome. No applicable checks skipped.

## Workspace design · 2026-12-21

On disposable PostgreSQL, `pnpm generate`, `pnpm migrate` and `pnpm seed` passed. Verification passed with `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test` (30), `pnpm test:integration` (26), `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` (12) and `git diff --check`. No checks skipped.

Desktop navigation uses a fixed sidebar from 1100 pixels wide. Smaller screens use a horizontally scrollable row with the current page highlighted. The live floor groups search and status filters, shows rooms for idle tables and emphasizes fees for occupied tables. Phone actions use two columns. POS groups the sale destination and search controls above products. Shared styles cover panels, headings, dialogs, focus and reduced motion.

Chrome review caught a Bookings initialization error. Moving the table selector declaration before its watcher restored navigation. The owner workspace opened all nine destinations without browser errors or page overflow in the follow-up review. Checked phone, tablet and desktop widths and inspected the dark report view.


## Business-wide billing settings · 2026-12-21

Owners now use **Billing rules** in the main navigation at `/billing`. A single policy covers every current and future branch and table in their business. Table hourly rates supply the base rate. Active sessions and receipts use their saved pricing.

The API exposes owner-only GET and POST at `/businesses/:businessId/pricing`. A version check rejects concurrent stale saves. Writes lock the business, update table versions, record a business-scoped audit entry and notify authorized floor subscribers after commit. Session commands share the business lock while taking their pricing snapshot. Cashiers and branch managers receive the effective policy through their authorized operating views.

Migration `202612180011_global_billing` adopts the most common policy among active tables, with JSON text as a deterministic tie-breaker. It preserves original table values for reference and permits business audit entries without a branch. The migration was checked against differing policies, tied counts and an empty business using temporary PostgreSQL tables. It also applied successfully to the local development database.

Browser visual checks covered the global summary and editing form at desktop and phone sizes. Integration coverage includes denied access using another business’s real ID, cashier denial, concurrent saves, inherited settings in another branch and a newly created table, unchanged session snapshots, and configuration before the first branch.

| Command | Outcome |
| --- | --- |
| `pnpm generate`, `pnpm migrate`, `pnpm seed` | Passed on fresh disposable PostgreSQL |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Passed |
| `pnpm test` | 30 passed |
| `pnpm test:integration` | 26 passed |
| `pnpm test:e2e` | 12 passed in Chrome |
| `git diff --check`, `git diff --cached --check` | Passed |

No skipped checks or remaining blockers. The earlier per-table configuration workflow below is superseded by this business-wide settings page.



## Automated billing · 2026-12-18

Owners and assigned managers can configure second proration, minute or hour rounding, minimum fees, grace periods, fixed-price packages, happy hour and automatic overtime from **Manage tables → Billing rules**. Floor and member walk-in forms offer package selection. Session snapshots preserve pricing through edits, pauses and transfers. The shared billing calculation supplies live estimates, stop totals, checkout and receipt discounts.

The [billing walkthrough](../README.md#automated-billing) documents precedence and examples. Happy hour selects the rate at start using one same-day Manila window on selected weekdays. Packages retain their full fee when stopped early. Metered play receives free active minutes at the start, and timed play receives a wall-clock grace window after its included deadline. Minimums precede the membership discount, which covers all table charges. An overtime rate of zero retains the saved session rate.

Migration `202612180010_automated_billing` adds JSON settings and snapshots plus the overtime flag. Existing records receive empty settings interpreted as the previous billing behavior. The migration was tested on fresh PostgreSQL and applied to the local development database. Overtime sessions remain occupied in the calendar and reports and require a manual stop before checkout.

Tests cover rounding and grace boundaries, happy hour start/end, fixed packages, paused overtime, unchanged legacy calculations, policy isolation with another tenant’s real table ID, cashier denial, pricing snapshots, transfers, split settlement and retry idempotency. Chrome visual checks covered the billing form on desktop, phone and tablet in light and dark themes.

| Command | Outcome |
| --- | --- |
| `pnpm generate`, `pnpm migrate`, `pnpm seed` | Passed on fresh disposable PostgreSQL |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Passed |
| `pnpm test` | 30 passed |
| `pnpm test:integration` | 25 passed |
| `pnpm test:e2e` | 12 passed in Chrome |
| `git diff --check` | Passed |

No skipped checks or remaining blockers.


## Table management and room layouts · 2026-12-18

[Manage tables](../README.md#manage-tables) gives owners and assigned managers branch-specific categories, default pricing, table edits, archive and restore, session history and room layouts. Operators can switch between the live grid and a room plan. Positions and rotation save one table at a time with a reason and version check.

Migration `202612180009_table_management` preserves table rates, backfills category defaults and records visits on subsequent transfers. Visits before a session’s last recorded table cannot be reconstructed for old transfers. Rooms are grouped by name and appear when they contain an active table.

PostgreSQL integration coverage includes pricing, stale and overlapping placements, archive guards, restoration, transferred visits and denied access with another business’s table ID. Chrome checks covered the table list and plan at desktop and phone widths, the history dialog and the dark phone edit form. The branch setup journey reuses its owner login to stay within the sign-in limit while testing category defaults, dragging, rotation, reload and live controls.

| Command | Outcome |
| --- | --- |
| `pnpm generate`, `pnpm migrate`, `pnpm seed` | Passed on fresh disposable PostgreSQL |
| `pnpm lint`, `pnpm typecheck`, `pnpm build`, `git diff --check` | Passed |
| `pnpm test` | 25 passed |
| `pnpm test:integration` | 24 passed |
| `pnpm test:e2e` | 12 passed in Chrome |

The live floor refreshes after each write and skips redundant notifications during the request. The POS test waits for session changes to finish before switching pages. No skipped checks. Phase 7 remains pending.

## Customer management in Users · 2026-12-18

The [Users directory](../README.md#users) now has All users, Staff and Customers tabs. Owners can create customers and edit business-wide membership discounts in dialogs. Bookings shows the selected discount and offers owners a New customer shortcut using the same enrollment dialog. Saving selects the new customer. The directory returns current discount percentages and writes use the existing authorized booking commands. No migration required.

Verified on fresh PostgreSQL and isolated production builds. Chrome covered enrollment, changing 10% to 15%, the Bookings shortcut and automatic selection, customer sign-in, reservations and the resulting walk-in discount. Checked the directory at desktop, tablet and phone widths and the creation dialog in dark mode on a phone.

| Command | Outcome |
| --- | --- |
| `pnpm generate`, `pnpm migrate`, `pnpm seed` | Passed on the disposable database |
| `pnpm lint`, `pnpm typecheck`, `pnpm build`, `git diff --check` | Passed |
| `pnpm test` | 25 passed |
| `pnpm test:integration` | 23 passed |
| `pnpm test:e2e` | 12 passed |

No skipped checks or blockers. Phase 7 remains pending.

## Users page · 2026-12-18

Added the owner-only [Users directory](../README.md#users) at `/users`. Search accounts by email, filter by role and review access across the business. Owners can create a manager, cashier or staff account with an initial branch and grant additional branches. The server checks ownership and branch scope, hashes passwords with Argon2id and commits creation, assignment and audit together. At this stage, owners enrolled customers through Bookings. No schema change or deployment.

Verified using a disposable PostgreSQL database and isolated production builds. Chrome checks covered the directory at 1360×900, 768×1024 and 390×844, plus the dark mode creation dialog at 390×844.

| Command | Outcome |
| --- | --- |
| `pnpm generate`, `pnpm migrate`, `pnpm seed` | Passed on the disposable database |
| `pnpm lint`, `pnpm typecheck`, `pnpm build`, `git diff --check` | Passed |
| `pnpm test` | 25 passed |
| `pnpm test:integration` | 23 passed, including owner-only access, tenant isolation, role restrictions, duplicate emails and audit creation |
| `pnpm test:e2e` | 11 passed initially. The Users test timed out finding a dropdown. |
| `pnpm test:e2e -g 'owner creates a staff account'` | Passed after correcting the test selector. Covered account creation, an additional branch, search, role filtering and reload. |

All 12 browser journeys passed across the two runs. No skipped checks. Phase 7 remains pending.

## Branch creation dialog · 2026-12-18

Moved the owner’s branch creation form into a modal on `/branches`. The directory remains visible until the owner selects **Create branch**. Escape and the close button cancel the form. Reopening clears a cancelled draft. A successful submission selects the new branch and closes the dialog. A duplicate name error appears within the dialog. No database migration was needed.

Verified on a fresh disposable PostgreSQL database. `pnpm generate`, `pnpm migrate`, `pnpm seed`, `pnpm lint`, `pnpm typecheck` and `pnpm build` passed. `pnpm test` passed 25 tests, `pnpm test:integration` passed 22 tests, and `pnpm test:e2e` passed 11 Chrome journeys. The browser journey covers Escape cancellation, a cleared draft on reopening, successful creation, duplicate name feedback and the close button. `git diff --check` passed. No checks were skipped.

## Branches page · 2026-12-17

Moved branch creation and staff assignments off the live floor to the owner-only [Branches page](../README.md#branches) at `/branches`. Owners can search the directory, see staff counts, inspect assignments and grant access with a reason. The selected branch is shared with other tools. Existing API authorization and audit rules remain in effect. No migration or deployment was needed. Phase 7 remains pending.

Checked the directory in Chrome at 1360×900, 768×1024 and 390×844. Long names now wrap within each row. A separate browser check simulated an empty branch list and confirmed the first-branch form was enabled without submitting it. The ordinary creation and assignment journey used a fresh PostgreSQL database with isolated production builds on ports 3290 and 3291.

| Command | Outcome |
| --- | --- |
| `pnpm generate`, `pnpm migrate`, `pnpm seed` | Passed against the disposable database |
| `pnpm lint`, `pnpm typecheck`, `pnpm build`, `git diff --check` | Passed |
| `pnpm test` | 25 passed |
| `pnpm test:integration` | 22 passed |
| `pnpm test:e2e` | 11 passed, including branch search, creation, access grants, selected branch after reload and cashier redirect |

No skipped checks. Playwright emitted a terminal color warning.

## Stock & expenses page · 2026-12-17

Moved [Stock & expenses](../README.md#stock-and-expenses) from the floor dialog into the main navigation for owners and assigned managers. Stock opens at `/inventory` and Expenses at `/inventory?tab=expenses`. The page pairs controls with branch history, stacks them on small screens and remembers the tab on reload. Switching branches resets unsaved inputs. Existing API permissions, live updates and transaction rules remain in use. No new migration or deployment. Phase 7 remains pending.

Verified on a fresh PostgreSQL database with the production builds on ports 3190 and 3191. The isolated servers stopped after the run. Chrome layout checks covered Stock at 1360×900, 768×1024 and 390×844 in light mode and Expenses at the latter two sizes in dark mode. No horizontal overflow.

| Command | Outcome |
| --- | --- |
| `pnpm generate`, `pnpm migrate`, `pnpm seed` | Passed on the test database |
| `pnpm lint`, `pnpm typecheck`, `pnpm build`, `git diff --check` | Passed |
| `pnpm test` | 25 passed |
| `pnpm test:integration` | 22 passed |
| `pnpm test:e2e` | 11 passed, including stock changes, sale and refund history, expense creation and voiding, branch switching, reload and cashier redirect |

No skipped checks. Playwright emitted a terminal color warning.

## Dedicated POS · 2026-12-17

Added [POS](../README.md#cashier-pos) in the branch navigation at `/pos` for owners, managers and cashiers. The product grid, search and quantity controls feed either a standalone counter sale or one occupied table. The register remains available for shift management, receipts, refunds and menu setup. The floor retains its existing shortcuts. Payments are manual. Unsubmitted carts are discarded on reload, branch change or leaving the page.

The API prices products in the selected branch. A table cart is added atomically with a table version check. A counter sale has a receipt without a session, with stock and tender records committed in the same transaction. Reports count product revenue without adding table activity. Earlier verification caught an hourly-rate calculation on counter receipts and a navigation issue between the two workspace paths. Both were corrected.

Applied migration `202612170008_counter_sales` to the local development database with `pnpm migrate`. Checked the layout in Chrome at 1360×880, 768×1024 and 390×844 in both themes. Verified the direct link, branch selection after reload and navigation to Calendar. No deployment. Phase 7 remains pending.

Verification used a fresh PostgreSQL database and production builds on isolated ports 3290 and 3291.

| Command | Outcome |
| --- | --- |
| `pnpm generate`, `pnpm migrate`, `pnpm seed` | Passed, eight migrations |
| `pnpm lint`, `pnpm typecheck`, `pnpm build`, `git diff --check` | Passed |
| `pnpm test` | 25 passed |
| `pnpm test:integration` | 22 passed, including tenant isolation, concurrent checkout retries, stock rollback, refunds, reporting and table cart conflicts |
| `pnpm test:e2e` | 11 passed in Chrome, including a split counter payment, table ordering and exact cash checkout |

No skipped checks. Playwright emitted a terminal color warning. The isolated servers stopped after the run.

## Timed walk-ins · 2026-12-17

Added [duration selection](../README.md#timed-walk-ins) to the floor and member walk-in flow, including end and fee previews, countdowns, five-minute warnings, reasoned extensions and partial calendar slots. Fixed deadlines include pauses. Billing excludes paused time and stops at expiry even during downtime. Checkout releases the table. Overlap checks cover reservations and walk-ins in both directions. Open walk-ins block future bookings until stopped or timed. Checked-in reservations still require a manual stop.

Applied `202612170007_walk_ins` locally with `pnpm migrate` and checked the one-hour dialog in Chrome at 390×844 and 768×1024. Neither layout overflowed horizontally. No deployment. Phase 7 remains pending.

Verified on a fresh PostgreSQL database with isolated servers on ports 3191 and 3190. Restarted the API between suites and stopped both test servers afterwards.

| Command | Result |
| --- | --- |
| `pnpm generate`, `pnpm migrate`, `pnpm seed` | Passed with all seven migrations |
| `pnpm lint`, `pnpm typecheck`, `pnpm build`, `git diff --check` | Passed |
| `pnpm test` | 25 passed, including exact deadlines and partial slots |
| `pnpm test:integration` | 20 passed, including conflicts, transfers and expired checkout |
| `pnpm test:e2e` | 10 passed in Chrome, including duration reset, invalid minutes, warning, extension, reload and calendar |

No checks skipped. Playwright emitted a terminal color setting warning.

## Table calendar · 2026-12-17

Implemented the [branch calendar](../README.md#table-calendar) with week navigation, Manila dates, four selectable six-hour ranges, reservation counts and a single-table filter. Each half hour shows the exact available portions in whole minutes. Selecting a free period opens a booking dialog. The schedule checks for updates every 30 seconds while visible and supports manual refresh.

The calendar endpoint verifies the same roles and branch scope as bookings. Customers see anonymous reserved times without operator-only occupancy or check-in details. Cancelled reservations drop out and overnight bookings appear on both dates. The existing transactional reservation command still enforces non-overlap. Operating hours remain unspecified and open play can overrun a slot. No new migration or deployment. Phase 7 remains pending.

Verified with fresh disposable PostgreSQL databases, API port 3191, web port 3190 and installed Chrome. Restarted the test API between suites and stopped the isolated servers after testing.

| Command | Outcome |
| --- | --- |
| `pnpm migrate`, `pnpm seed`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, `git diff --check` | Passed |
| `pnpm test` | 23 passed, including partial gaps, day boundaries, maintenance and current occupancy |
| `node --env-file=.env apps/api/dist/main.js`, `node apps/web/.output/server/index.mjs` | Compiled servers started |
| `pnpm test:integration` | 18 passed, covering cross-business and unassigned branch denial, privacy, cancellation and midnight |
| `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` | 9 passed, including a calendar booking ending at 14:45, a remaining 15-minute gap and reopening the slot on cancellation |

Checked the local calendar at desktop and phone widths and the owner reservation dialog at tablet width. No applicable suite was skipped. Physical devices and other browser engines were outside this check. For a walkthrough, choose a future day in Calendar, filter to one table, select an available period and confirm. Cancel in Bookings, then return to the same date and table.

## Interface refresh · 2026-12-17

Refreshed the RackLuno wordmark, sign-in illustration, navigation, branch picker, table cards, booking forms, report layout and register dialogs. The live floor adds local status filters with branch-wide counts and search by table or category. The new artwork is inline SVG. The existing APIs, database schema and billing rules are unchanged. Phase 7 remains pending.

Verified against isolated local servers on ports 3190 and 3191 with PostgreSQL 18 and installed Chrome. Used the existing six migrations and demo seed on disposable databases. The API was restarted between integration and browser suites.

| Command | Outcome |
| --- | --- |
| `pnpm migrate`, `pnpm seed`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, `git diff --check` | Passed |
| `pnpm test` | 20 passed |
| `node --env-file=.env apps/api/dist/main.js`, `node apps/web/.output/server/index.mjs` | Both built test servers started and stopped after the suites |
| `pnpm test:integration` | 18 passed |
| `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` | 8 passed, including the new phone-width search, status filter, keyboard reset and password visibility checks |

Inspected light and dark layouts in headless Chrome using viewport widths from 320 to 1360 pixels. Checked sign-in, the live floor, bookings, reports, the register and stock controls. Rechecked the narrow phone and tablet sign-in layouts after the final illustration adjustment. No applicable suite was skipped. Physical devices and other browser engines were not exercised.

To try the changes, open Makati, search for **Premium**, choose **Available**, then clear the search and choose **All**. Use the header theme control to switch appearance.

## Phase 6 · Bookings and memberships · 2026-12-17

Implemented and verified. The previous 41 tests passed on a separate Phase 5 baseline before implementation. Phase 7 remains pending.

### Decisions

- Owners create customer logins with Argon2id passwords and configure one business-wide table discount per customer. Accounts use a new email address. Customers can select branches of their business, view their benefit and manage only their own current and upcoming bookings. They cannot enter live floor rooms, access the register or appear in staff assignment lists.
- Owners, assigned managers and cashiers can book for a customer, cancel with a reason, check in or start a member walk-in. A PostgreSQL GiST exclusion constraint prevents overlapping uncancelled bookings on the same table, including direct database inserts. Adjacent windows are allowed. The migration requires the PostgreSQL btree_gist extension.
- Branch locking serializes reservation changes with floor operations. Check-in links the reservation to one session. Active bookings block unrelated starts and transfers into the table. A booked table cannot enter maintenance. Future bookings allow prior open play, so operators must manage overruns. The original slot remains held until its end after check-in, including early settlement or transfer. There is no automatic start or stop.
- The discount defaults to zero, remains active until changed and is frozen at play start. The server subtracts the half-up rounded percentage of the prorated table fee once and leaves products unchanged. The live estimate uses the shared pricing function. The receipt shows the discount and the recorded fee is net of discount. See [booking rules](../README.md#bookings-and-memberships).

### Verification

Used Node 24.16.0, pnpm 10.28.2, PostgreSQL 18 and installed Chrome. Upgraded a tested Phase 5 database and verified all six migrations again on an empty database. The isolated servers used the same disposable DATABASE_URL as the tests with API_PORT=3191, PORT=3190, WEB_ORIGIN=http://localhost:3190 and NUXT_PUBLIC_API=http://localhost:3191.

| Command | Outcome |
| --- | --- |
| `pnpm run setup`, `pnpm generate`, `pnpm migrate`, `pnpm seed` | Passed, including two seed runs on the fresh database |
| `pnpm lint`, `pnpm typecheck`, `pnpm build`, `git diff --check` | Passed |
| `pnpm test` | 20 passed. Includes half-centavo rounding, zero and full discounts and unchanged product charges |
| `node --env-file=.env apps/api/dist/main.js`, `node apps/web/.output/server/index.mjs` | Started compiled apps, restarted the isolated API between suites for the login limit and stopped both test servers afterward |
| `pnpm test:integration` | 18 passed. Includes concurrent requests, direct SQL constraint enforcement through Prisma, customer isolation, denied room access, cancellation, check-in and discounted checkout retry |
| `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` | 7 passed. Includes account creation, tablet sign-in, booking persistence, cancellation and starting a discounted walk-in |

Two overlapping requests produced one success and one conflict. A direct overlapping insert failed and a back-to-back booking succeeded. A checked-in customer's 10% discount survived an account change to 0% and transfer to a higher-rate table. For 75 active minutes at ₱200 per hour, checkout and retry returned one ₱225 receipt with ₱25 off. The domain test including two ₱35 drinks produced ₱295.

Applied `pnpm migrate` and `pnpm seed` to the local development database without resetting it. A separate Chrome tablet check at localhost:3000 verified the demo customer's 10% membership, bookings view and absence of floor controls, then signed out. The local PostgreSQL cluster still uses temporary storage. No applicable checks were skipped. Docker startup, bundled Chromium and deployment were outside this verification.

### Manual walkthrough

Sign in as customer@rackluno.test with the local demo password. Reserve an upcoming Makati table. Open the same branch as cashier in another browser profile, choose **Bookings** and refresh. During the slot select **Check in and start play**. Stop the table, review the member discount and settle. Use the owner account to change membership for future sessions.

## Phase 5 · Owner reports · 2026-12-17

Implemented and verified after the Phase 4 baseline passed all 33 tests.

### Decisions and scope

- The read-only reports endpoint checks the membership and branch assignments inside a repeatable-read transaction. It selects settled receipts, payment splits, active order lines, overlapping sessions and pauses, non-voided expenses and grouped audit counts. Five indexes support date filtering. No reporting jobs or new ledger writes are needed.
- The dashboard loads ECharts on demand and includes accessible tables. Reports use up to 366 inclusive Manila days. Weeks start on Monday. Sales and refunds use their respective event dates. Transfers credit fees to the checkout table. Reconciliation compares each receipt with its payment sum, frozen fee and products.
- Product purchase prices and venue schedules are unavailable. The adjustable product cost defaults to 0% and applies once per receipt with half-up rounding. Estimated profit subtracts that cost and recorded expenses from net sales. Occupancy uses current table counts for the whole elapsed period including maintenance capacity. See [report assumptions](../README.md#business-reports).

### Verification

Used Node 24.16.0, pnpm 10.28.2, PostgreSQL 18 and installed Chrome. Verified an upgrade over Phase 4 and a fresh database with all five migrations. Isolated servers used a disposable DATABASE_URL, API_PORT=3191, PORT=3190, WEB_ORIGIN=http://localhost:3190 and NUXT_PUBLIC_API=http://localhost:3191.

| Command | Outcome |
| --- | --- |
| `pnpm run setup`, `pnpm generate`, `pnpm migrate`, `pnpm seed` | Passed, including two seed runs on the clean database |
| `pnpm lint`, `pnpm typecheck`, `pnpm build`, `git diff --check` | Passed |
| `pnpm test` | 19 passed, including date boundaries, pauses, capacity, cost reversal and discrepancy detection |
| `node --env-file=.env apps/api/dist/main.js`, `node apps/web/.output/server/index.mjs` | Built test servers started. Restarted the isolated API between suites for the sign-in limit and stopped both after testing |
| `pnpm test:integration` | 16 passed, including manager scope, foreign IDs, cashier and staff denials, split payment reconciliation and expense voids |
| `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` | 6 passed. Tablet coverage includes charts, intervals, branch filtering, a ₱55 expense, keyboard access, theme switching and reconnect |

The ₱320 checkout reconciled to ₱250 in fees and ₱70 in products, paid with ₱200 cash and ₱120 GCash. At 30% assumed product cost the estimate was ₱299 before expenses. The refund brought net sales and estimated profit back to zero.

Applied `pnpm migrate` to the local demo database without resetting or reseeding. A separate Chrome tablet check at localhost:3000 showed two manager branches and both charts, then signed out. The existing local cluster still uses temporary storage. pnpm skipped the existing Nest core and vue-demi install scripts. Playwright reported a terminal color setting warning. No applicable test suite was skipped. Docker and deployment were outside this verification.

### Manual walkthrough

Sign in as the owner, select **Reports** and compare branches. Choose the branch with a settled sale, set **Product cost (%)** to 30 and select **Run report**. Check the payment split, table fees and product units. Switch to weekly or monthly, run again and expand **Period breakdown**. Use **Back to floor** to return. Sign in as a manager to review assigned branches only.

## Phase 4 · Stock and expenses · 2026-12-17

Implemented and verified. The clean Phase 3 baseline passed all 26 tests before the new migration.

### Decisions

- Each menu item tracks whole units at its branch. Existing items start at zero on migration. The development seed records 24 opening units per demo product under the demo owner once. New menu items accept an opening quantity. Custom items need an initial count.
- The initial per-bill availability check was superseded by branch-wide reservations on 2026-12-23. Checkout combines all active lines per product and deducts stock in the same locked transaction as the receipt, payment, audit and settlement. A shortage rolls back the entire sale. After replenishment, the same checkout can be retried.
- Scoped foreign keys and a unique constraint per receipt, product and movement kind protect the ledger. A full refund restores only units previously deducted from that receipt. A pre-sale void or transfer changes no inventory. Record a removal separately for goods that cannot be resold.
- Owners and assigned managers can adjust counts and enter or void branch expenses. Each adjustment and void needs a reason. Matching retries of adjustments and expense creation return the original ID. Reusing a request ID with changed data is rejected. Changes refresh authorized clients after commit.
- Expenses use integer centavos and a calendar date defaulting to the Manila day. The audit records the actor, branch, timestamp and reason. A void preserves the original expense. Expenses do not change cash shifts or stock. The brief does not specify a funding account.

### Verification

Used Node 24.16.0, pnpm 10.28.2, local PostgreSQL 18 and installed Chrome. Verified the upgrade over a tested Phase 3 database and a separate empty database with all four migrations. Test processes used dedicated database URLs, `API_PORT=3191`, `PORT=3190`, `WEB_ORIGIN=http://localhost:3190` and `NUXT_PUBLIC_API=http://localhost:3191`. The isolated API was restarted between suites to respect the sign-in limit.

| Command | Outcome |
| --- | --- |
| `pnpm run setup`, `pnpm generate`, `pnpm migrate`, `pnpm seed` | Passed. Applied 202612170004_inventory and tested repeat seeding |
| `pnpm lint`, `pnpm typecheck`, `pnpm build`, `git diff --check` | Passed |
| `pnpm test` | 13 passed, including item aggregation and adjustment validation |
| `node --env-file=.env apps/api/dist/main.js` and `node apps/web/.output/server/index.mjs` | Compiled test servers started and were stopped after verification |
| `pnpm test:integration` | 15 passed. Includes concurrent checkout, competing sales, legacy refunds, adjustment and expense retries, cross-business and unassigned branch denials |
| `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` | 5 passed. Sale and refund counts were 8 → 6 → 8. A manager adjusted stock and recorded and voided a ₱540.25 expense at tablet width, then verified persistence after reload |

Two simultaneous submissions of the ₱320 reference checkout created one sale movement of −2, reducing stock from 5 to 3. The full refund restored 5. In the last-unit test, only one of two different bills settled. The losing bill retained its original version and no partial deductions or payments. Restocking allowed a retry. A separate API adjustment reduced a demo product from 24 to zero, then `pnpm seed` preserved zero and both movement records.

Applied `pnpm migrate` and `pnpm seed` to the local development database without a reset. A Chrome tablet smoke check opened the Makati manager view, verified four counts of 24, opened Expenses and signed out. Test transactions ran on disposable databases. The local cluster still uses temporary storage.

### Walkthrough and remaining work

Follow [Stock and expenses](../README.md#stock-and-expenses). Record a delivery, settle a bill with two units and inspect its receipt-linked movement. Refund the sale and check the restored balance. Record an expense and void it with a reason to see the retained history.

Docker startup, bundled Chromium and deployment were not exercised.

## Phase 3 · Cashier POS · 2026-12-17

Implemented and verified. Phase 4 is recorded above. The existing Phase 2 baseline passed 9 unit tests, 9 database cases and 3 browser journeys before implementation. Local development ports were in use, so the baseline used a temporary copy of the tests and compiled API with alternate ports.

### Decisions

- A branch owns its menu. Each order line snapshots item name, quantity and integer unit price. Transfers preserve the session and its lines. Staff can add items before stop. Only owners and assigned managers can edit the menu, void unsettled lines or record full manual refunds. Voids and refunds require a nonblank reason.
- The register uses the same transactional branch lock as the live floor. It verifies branch access, session, table version and the operator's open shift. Checkout recalculates play time against the frozen fee, adds active lines and requires exact tender. Each method may appear once. A zero total requires no tender.
- A unique receipt per session, a branch-scoped checkout key and a fingerprint of the actor and normalized request protect retries. Receipt, tender records, settlement, table version and audit entry commit together. Successful replay returns the receipt without creating another record or event. The server rejects changed inputs for the same key.
- Cash, GCash, Maya and card entries are manual. The API rejects client-supplied confirmation fields. No card information or wallet credentials are collected. Gateway processing is outside the milestone.
- Shift expected cash is opening cash plus cash sales minus cash refunds. A full refund reverses each original tender in the approving operator's current shift. Closed shift totals remain stable. The register displays the operator's current or most recent shift. Receipt times use Asia/Manila.
- Cashiers see their receipts. Managers and owners see branch receipts. The register lists the most recent 30 and accepts exact receipt numbers for older sales. The dedicated print view excludes floor controls.

### Verification

Tested with Node 24.16.0, pnpm 10.28.2, PostgreSQL 18 and installed Chrome. Verified the Phase 2 upgrade on one disposable database and all three migrations from empty on another. The test services used `API_PORT=3191`, `PORT=3190`, `WEB_ORIGIN=http://localhost:3190`, `NUXT_PUBLIC_API=http://localhost:3191` and a dedicated exported `DATABASE_URL`. Restarted the isolated API between integration and browser suites for the login rate limit. Test servers were stopped afterward.

| Command | Outcome |
| --- | --- |
| `pnpm run setup` | Frozen install and client and workspace package generation passed |
| `pnpm generate`, `pnpm migrate`, `pnpm seed` | Migration 202612170003_pos applied. Repeat seeding passed on both disposable databases |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Passed, including root TypeScript and all four builds |
| `pnpm test` | 11 passed, including centavo rounding, split tender and invalid payments |
| `node --env-file=.env apps/api/dist/main.js` and `node apps/web/.output/server/index.mjs` | Compiled test servers started |
| `pnpm test:integration` | 11 passed. Includes concurrent checkout, tenant and shift isolation, order transfer, void authorization, rejected forged payment source, reprint, refund and reconciliation |
| `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` | 4 passed. The POS journey opens a shift, creates a menu item, orders, splits Maya and card, checks print-only layout, generates a PDF, reopens the receipt, refunds and reconciles |
| `git diff --check` | Passed |

The integration fixture reproduced 90 minutes less 15 paused minutes at ₱200/hour with two ₱35 drinks. Two concurrent ₱200 cash plus ₱120 GCash requests returned one ₱320 receipt with exactly two payment rows and one checkout audit. A repeat after shift close succeeded. With ₱50 opening cash and ₱249 counted, expected cash was ₱250 and variance was −₱1.

The local demo database also received `pnpm migrate` and `pnpm seed` without a reset. Restarted the web app with `pnpm --filter @rackluno/web dev`. Chrome tablet smoke testing confirmed the cashier could open the Makati register with four menu items and sign out. No demo sale or shift was created by that check. The existing local cluster uses temporary storage.

### Walkthrough and limits

Follow the [cashier walkthrough](../README.md#cashier-pos). Open the register, start a shift, add food or drinks while playing, stop, check the bill and split payment. Reopen the receipt and compare the method totals before counting and closing the drawer.

The browser test intercepted the print command and checked Chrome PDF output. Physical printing, live payment processing, Docker startup and deployment were not tested. Refunds are full and manual. Stock changes and expenses were added in Phase 4.

## Prisma Studio · 2026-12-17

Added `pnpm db:studio` at the root. Verified `pnpm db:studio --browser none` loaded the database schema and served the Studio page on port 5556 because 5555 was occupied. Stopped the test instance. `pnpm lint`, `pnpm typecheck`, `pnpm test` (9 passed) and `pnpm build` passed. Database integration and browser suites were skipped for this script-only change.

## Local startup · 2026-12-17

Reproduced Turbo's missing binary error with `npm run dev`. Earlier checks used a temporary pnpm executable. Ran `corepack install` and `corepack enable pnpm` under NVM Node 24.16.0. Verified `pnpm --version` returned 10.28.2 in the normal shell.

Started the existing temporary PostgreSQL cluster on loopback port 5434. Ran `pnpm migrate` and `pnpm seed` for its local RackLuno demo database. Verified `npm run dev`, `curl -fsS http://localhost:3001/health` and a Playwright Chrome smoke test covering cashier sign-in, six connected Makati tables and sign-out. Left the local servers running. Temporary cluster storage can be cleared by the OS. Use the README database setup for persistent development.

`pnpm lint`, `pnpm typecheck`, `pnpm test` (9 passed) and `pnpm build` passed. Turbo reused cached workspace checks and builds. The full database and browser suites were skipped for this environment-only fix to avoid adding test records to the demo database.

## Phase 2 · Live floor and billing · 2026-12-17

Implemented and verified. Phase 3 is recorded above. The original Phase 1 checks passed before implementation on a fresh PostgreSQL 18 database. Verification covered upgrading that database and applying both migrations to a second empty database.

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

Settlement, orders and payments were added in Phase 3.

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
