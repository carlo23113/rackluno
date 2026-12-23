# RackLuno

RackLuno helps billiard hall operators run multiple branches. A cashier can start a table, add drinks, pause play, transfer the players and settle one accurate bill. Owners can compare branches without exposing data to other businesses.

Phases 1–6 cover sign-in, branch access, the live floor, hourly billing, cashier POS, stock, branch expenses, owner reports, bookings and customer memberships. See [progress and verification](docs/progress.md). Later milestones below describe planned work.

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

Choose a new development database. The included Compose configuration uses loopback port 5434 and a named volume. With Docker running, use the following command.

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

If you see **Could not connect**, check [API health](http://localhost:3001/health) first. The web app can load while the API is offline. If the development terminal stays on **Waiting for graceful termination**, stop the development command, run `pnpm dev` again and refresh the page after API health returns `{"status":"ok"}`. Health checks the listener only. Run `npm run monitor:check` to also check PostgreSQL readiness. Sign in and open the floor to verify database access and live updates. A development restart requires no reset or reseed.

### One development database

Use [the client portal](http://localhost:3000/) and [the platform portal](http://localhost:3000/platform) on the same web server. Both use the API at `http://localhost:3001`. The API and Prisma Studio read the root `.env`. The Compose database is `rackluno` at `127.0.0.1:5434` in the persistent `rackluno_data` volume. Keep Docker Desktop running. After a restart, run the Compose command above, then `pnpm dev` and `pnpm db:studio` in separate terminals. Existing data persists without seeding again.

If the portal and Studio disagree, check for shell overrides of `DATABASE_URL` or `NUXT_PUBLIC_API` and restart the affected processes. Use a separate disposable database for integration and browser tests, which create and change records.

Run `pnpm db:studio` from the workspace root to inspect the database configured in `.env`. Open the URL Prisma Studio prints in the terminal, usually [localhost:5555](http://localhost:5555). Press Ctrl+C to stop Studio.

If Studio reports `Can't reach database server at 127.0.0.1:5434` with the Compose setup, open Docker Desktop and keep it running. From the repository root, run `docker compose --env-file .env -f infrastructure/compose.yaml up -d --wait postgres` and refresh Studio. This reuses the `rackluno_data` volume. If you expected existing records and the volume is missing, locate your backup before initializing a replacement. A fresh seed creates demo data only.

### Production monitoring and error tracking

After updating the checkout, run `pnpm --filter @rackluno/shared build` and restart the API and web app. No migration is required. Sign in as the platform owner and select [Monitoring](http://localhost:3000/platform?view=monitoring). Use **Refresh monitoring** for an immediate reading. The page polls every 30 seconds while visible, flags stale readings and retries when the browser reconnects.

The dashboard shows PostgreSQL readiness, completed HTTP requests, average latency, responses taking at least one second, HTTP 5xx counts and browser reports. It retains the latest 50 error groups by source, operation, category and status in each API process. Counts in a group restart after eviction. All readings reset on process restart. Replicas have independent views. HTTP totals include probes and preflights. WebSocket messages are outside these counts.

| Check | Behavior |
| --- | --- |
| `npm run monitor:check` | Probe both endpoints with a five-second timeout each. Exits nonzero on failure. Set `NUXT_PUBLIC_API` in the runner environment for a different API base. Defaults to `http://localhost:3001`. |
| `GET /health` | Listener liveness. Use for process checks. |
| `GET /ready` | PostgreSQL query with a two-second response deadline. Returns 503 on failure or timeout. Use for routing traffic and checking outages independently of sign-in. |
| `GET /metrics` | Prometheus text metrics. Disabled with 404 unless the API has a `MONITORING_TOKEN` of at least 32 characters. Requires that dedicated bearer token. |
| `GET /platform/monitoring` | Authenticated platform owners only. Requires working session validation, including database access. |

For a failed API request, match the response's `X-Request-ID` to the reference in the dashboard or search API stderr for a JSON event with `event` equal to `rackluno.incident` and the matching `reference`. An HTTP 5xx, failed background password reset delivery or accepted browser report produces an event. Request logging uses route templates. Events omit raw error messages, stack traces, URLs, payloads and user identifiers. Browser reports cover signed-in Vue errors, browser errors and unhandled promise rejections. Only fixed categories and portal names are accepted. Reporting is best effort, limited to one report per ten seconds per page and ten per minute per IP. Treat browser signals as user-supplied. Offline and signed-out errors may be missed.

#### Production operator setup

1. Run the smoke check from outside the API host and alert on repeated failures. Check the listener and database separately before restarting a process. A database outage can also block dashboard access.
2. Supply a random, dedicated `MONITORING_TOKEN` through the API secret store. Keep it out of browser configuration. Restrict the metrics endpoint to your private scraper over TLS. Configure the scraper to send the token in its Authorization bearer header to each replica every 30 seconds.
3. Collect incident JSON from stderr in restricted log storage with a retention policy. Attach deployment and instance identifiers in the collector. Aggregate metrics across replicas for historical reporting. Set alerts for missed scrapes, `rackluno_database_ready == 0`, sustained increases in `rackluno_http_errors_total` and `rackluno_http_slow_total`, and changes in `rackluno_worker_errors_total`. Use `rackluno_http_requests_total` for rate comparisons. Investigate spikes in `rackluno_browser_errors_total` after releases.
4. Verify alert routing and recovery in staging. The repository provides the probes and telemetry. External monitoring, retention and notifications require operator configuration.

### Automated database backups and restore tests

Run as a regular user with Node 22.12+ and PostgreSQL 18 tools including `psql`, `pg_dump`, `pg_restore`, `initdb`, `pg_ctl` and the btree_gist extension. On macOS use the standard Homebrew binary path. Keep Docker Desktop and the database running for the default Compose setup. The job reads the root `.env` independently of the app. Shell variables override it for manual runs.

| Command | Purpose |
| --- | --- |
| `pnpm db:backup:install` | Install a macOS user LaunchAgent. It checks immediately and at login, runs daily at 03:00 local time and checks hourly for missed or failed runs while logged in. |
| `pnpm db:backup:status` | Show scheduler registration, archive directory, count and latest filename. Missing or stale backups (over 26 hours), a recorded failure or unavailable key return a nonzero exit. |
| `pnpm db:backup` | Create and verify an additional backup now. |
| `pnpm db:restore:test` | Authenticate and restore the newest archive again. Append a filename to select an older archive. |
| `pnpm db:restore:export <filename> <new-path.dump>` | Repeat the restore test, then write a private, unencrypted PostgreSQL custom dump to a new file. |
| `pnpm db:backup:uninstall` | Remove the schedule. Archives and the key remain. Run before moving the checkout. Reinstall after changing Node paths. |

The job uses a read-only exported snapshot of the database identified by `DATABASE_URL`. It prefers the server's pg_dump for the standard rackluno-postgres-1 container on 127.0.0.1 port 5434. Other sources use the host tools. Use a compatible PostgreSQL version. A temporary private directory holds the plaintext dump and a disposable cluster with only a private Unix socket. Allow space for both. Every encrypted archive must authenticate and restore successfully. The job compares all public table counts and completed Prisma migration names and checksums against the same snapshot. It checks btree_gist, reservation exclusion and the unique unsettled session index. Field-by-field comparisons are outside this check.

Only verified archives enter rotation. `BACKUP_RETENTION` defaults to 14 files per database, including manual backups. `BACKUP_DIR` defaults to `~/.local/share/rackluno/backups` with a subdirectory derived from host, port and database name. The first backup creates a random AES-256-GCM key at `~/.config/rackluno/backup.key` or `BACKUP_KEY_FILE`. Keep permissions at 0600. **Save the key separately in secure storage and copy encrypted archives off the Mac.** Losing the key prevents recovery. This local job provides no off-site copy or point-in-time recovery.

For recovery, use the original host, port and database name in the configuration to locate the archive directory. Restore tests and export work with the source offline. Only use trusted archives. Keep exports outside Git, restore into an empty isolated database with `pg_restore --single-transaction --no-owner --no-privileges -d <new-database> <new-path.dump>`, check application behavior and remove plaintext when done. Provision roles, grants and application secrets separately. Switching live databases requires separate authorization.

Check `~/Library/Logs/com.rackluno.backup.log` for failures. If a job was forcibly interrupted, check for a running worker and temporary PostgreSQL process before clearing a stale `.running` directory or cleaning up a private `/tmp/rackluno-*` workspace. Run a manual backup and check status after recovery.

### Using the portals

Use **Hide sidebar** in the desktop header to give the current page more room. **Show sidebar** restores navigation. The setting lasts for the browser tab’s session. On phones and tablets, swipe the navigation row horizontally to reach more pages.

- **Tenant staff** can filter the live table grid by room when a branch has multiple rooms. Occupancy covers the entire branch even when filtering. It counts playing and paused sessions, excludes sessions awaiting settlement and uses all non-archived tables in the branch as the total.
- **Customers** can check membership details and upcoming reservations in **Bookings** and choose a time from **Calendar** when available.
- **Platform owners** can use the count beside **Invoices** and the **Awaiting review** filter to find submitted payments.

### Sign out on all devices

Select **Sign out** in the header. **Sign out on this device** ends the current browser session. **Sign out on all devices** ends every session for your account, including the current browser, across businesses. The choice is available to employees, customers, business owners and platform administrators.

Business owners can open **Users**, find an active employee or customer, select **Force logout**, enter a reason and confirm. This action is available only for accounts belonging exclusively to that business. An owner cannot force logout for another owner, a platform administrator or a shared account. Shared account holders can sign themselves out everywhere.

Both all-device actions invalidate access and refresh credentials on the server. Connected live floor clients disconnect. Other open pages check their session on focus, reconnect and every 20 seconds while running. Offline devices need to reconnect to see the change. Open cashier shifts, table timers, permissions and passwords stay unchanged. The user can sign in again immediately. To block future access to a business, use **Deactivate**.

The API accepts an empty JSON object at `POST /auth/logout-all` and requires `userId` and `reason` at `POST /businesses/:businessId/users/logout-all`. Self-service sign-out records `LOGOUT_ALL` in the account event log. Owner actions record `FORCE_LOGOUT` with the actor, business, target, time and reason in the business audit log. Run `pnpm generate` and `pnpm --filter @rackluno/shared build` before restarting an existing checkout. Prisma's `AccountEvent` model maps to the existing `PasswordEvent` table, so this change needs no database migration.

### Password recovery and changes

On **Sign in**, select **Forgot password?** and enter your account email. The response is the same for registered and unknown addresses. Each link works once and expires after 15 minutes. Wait one minute before requesting another email. A newly issued link replaces the previous one.

When signed in, select the **Change password** key in the header and enter your current password. Both flows require a different password of 16–256 characters, revoke sessions on all devices and return you to sign-in.

For an existing local checkout, stop the development servers and run the following from the repository root. Keep your existing `.env` and database.

```sh
pnpm install --frozen-lockfile
pnpm generate
pnpm migrate
docker compose --env-file .env -f infrastructure/compose.yaml up -d mailpit
pnpm dev
```

Development defaults to Mailpit on loopback port 1025. Use a disposable staff account and open the reset email in [Mailpit](http://localhost:8025). Anyone with access to that inbox can read reset links. Keep the inbox private. For browser tests with the isolated test stack and local Mailpit, run `TEST_MAILPIT=1 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e --workers=1`.

For production, set `NODE_ENV=production`, an HTTPS `WEB_ORIGIN`, a verified `SMTP_FROM`, and your provider’s `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` and `SMTP_PASSWORD` on the API. Port 465 uses implicit TLS. Other remote ports require STARTTLS. Verify delivery to a test mailbox before rollout.

### Demo accounts

Read `DEMO_PASSWORD` in the local root `.env` privately. Seed only a disposable development database. Rerunning the seed preserves existing passwords and additional assignments.

| Email | Business | Initial scope |
| --- | --- | --- |
| platform@rackluno.test | Platform | Tenant administration and subscription billing |
| owner@rackluno.test | Corner Pocket | Owner, all branches |
| manager@rackluno.test | Corner Pocket | Manager, Makati and Pasig |
| cashier@rackluno.test | Corner Pocket | Cashier, Makati |
| other@rackluno.test | Blue Chalk | Owner, all branches |
| staff@rackluno.test | Blue Chalk | Staff, Cebu |
| customer@rackluno.test | Corner Pocket | Own bookings at any branch, 10% off play initially |

### App owner portal

Open [Platform](http://localhost:3000/platform) with the dedicated development account above. Signing in as the platform owner opens this page automatically. For an existing development installation run `pnpm generate`, `pnpm migrate` and `pnpm --filter @rackluno/database seed --platform-only`, then restart `pnpm dev`. The seed creates the account only if the address is unused. It never promotes an existing account. Never use demo credentials in production.

Platform access uses a separate server-checked user flag. Tenant administrators cannot grant it through Users. A platform account has no implicit branch membership or access to tenant POS, staff management or customer bookings. The portal shows business names, owner emails, branch and account counts, subscriptions, invoices and recent platform changes.

The platform uses the same left sidebar as the client workspace. Below 1100px, Tenants, Plans and Invoices move to a horizontal navigation row. Select **Refresh permissions** in the header to reload the portal.

- **[Tenants](http://localhost:3000/platform)** shows monthly recurring revenue, tenant and branch counts, active subscriptions, trials, unpaid balances and overdue invoice counts. Search by business, owner email or plan, then filter by subscription status. Selecting a business shows its subscription, invoices and recent activity.
- **[Plans](http://localhost:3000/platform?view=plans)** compares monthly and discounted yearly prices, assigned tenant counts, limits and enabled features. Select **Edit plan** on a card or use **Create plan**.
- **[Invoices](http://localhost:3000/platform?view=invoices)** lists invoices across businesses by due date. Search by business, owner email, plan or invoice ID. Filter by Open, Overdue, Paid or Void. Open excludes overdue invoices in this filter. Select a row to jump to that invoice in the tenant’s billing history. Open invoices past their due date in Manila are labeled overdue.

#### Tenant billing workflow

1. Search existing tenants or select **Create tenant**. Provide a business name, unused owner email, password of 16–256 characters and reason. Share credentials securely. The owner can create a first branch once the business has access.
2. Select **Tenants → Edit subscription** and choose a plan, monthly or yearly billing, status and billing date or trial end. Set payment grace to 0–90 days. The status badge shows effective access, including expired, overdue and grace states. The assigned plan controls features. Monthly recurring revenue includes one twelfth of each active discounted yearly price. Outstanding is the total of open invoices, including overdue amounts.
3. Select **Issue invoice** for a paid active plan. The invoice retains the agreed amount and plan even after edits. Each business can have only one non-void invoice per due date. Void an incorrect open invoice before replacing it.
4. For an invoice without pending proof, confirm full payment externally and select **Record payment**. Pending submissions require a review decision. Paying the active plan’s current invoice advances the date by one billing cycle from the later of the due date and the payment date. Monthly renewals preserve month ends and clip to shorter months. February 29 renews on February 28 the following year. Payments on a different cycle or due date leave the current billing date unchanged. Dates follow Asia/Manila. Billing edits require a reason. Keep payment details and passwords out of reasons.

Invoice issuance and payment confirmation are manual. There is no gateway charge, email delivery, automatic trial conversion or tax calculation. The portal lists the ten most recent audit entries per business.

### Subscription access and renewal

Run `pnpm generate` and `pnpm migrate` and restart the API and web app together. Migration `202612220015_subscription_access` preserves existing records. **Review tenants without a catalog plan before rollout.** Assign a plan and a valid date in **Platform → Tenants → Edit subscription**. Only newly seeded demo businesses get an Enterprise trial ending 30 days after creation.

- Sign-in and business switching remain available. The server checks the selected membership and subscription on workspace requests and live room access. A missing plan, pause or cancellation restricts access immediately. Platform administration stays available without a tenant plan.
- Trial and active dates include the full day in Manila. Trials have no grace. For active plans the earliest unpaid renewal or next billing date controls access. Grace defaults to zero extra days. The API evaluates dates on demand, so expiration needs no scheduled job.
- Owners can open **Subscription** at [the subscription page](http://localhost:3000/subscription) to view invoices and request a renewal for their current plan and cycle. Unassigned, trial and cancelled tenants can request activation for a plan and cycle. A cancelled tenant stays restricted until the platform approves a new activation. Requesting an invoice grants no access. Arrange payment externally. The platform owner records it in **Invoices**. Resolve all overdue invoices. Access refreshes on focus, on reconnect and every 20 seconds, or select **Refresh access**.
- Contact the platform administrator for free plans, changes, or paused accounts. Review any pending activation proof before editing a subscription. Editing a subscription voids unpaid activation requests. If the requested plan has changed since the request, void the old activation invoice and request another.
- Restricted employees and customers cannot use the workspace or see owner invoices. Operators can finish existing play in assigned branches, settle charges and reconcile their own shifts. A drawer can be opened for outstanding play. Register administrators can void existing items with a reason. Expiry never stops a timer or closes a shift automatically.

### Manual payment review

Install locked dependencies with `pnpm install --frozen-lockfile`, run `pnpm generate` and `pnpm migrate` (migration `202612220016_subscription_payment_proof`), then restart the API and web app. Sharp is required by the API for screenshot processing.

1. As a tenant owner, open **Subscription**. Request an invoice if you have no open bill. Pay the full amount outside RackLuno using the receiving account details supplied by the platform administrator.
2. In **Invoice history**, choose GCash, Maya or Bank transfer. Enter the transaction reference and attach a PNG, JPEG or WebP screenshot up to 5 MB and 16 megapixels. Hide unrelated personal information. Select **Submit payment for review**. The invoice remains open and access stays unchanged.
3. As the platform owner, open [Invoices](http://localhost:3000/platform?view=invoices), select **Refresh billing** and filter by **Awaiting review**. Select an invoice, then **Review payment**. Match the screenshot, reference and amount with the actual deposit. Enter a reason, confirm verification and select **Approve payment**. This records payment and applies the invoice’s renewal or activation in the same transaction.
4. If the payment cannot be verified, enter a reason safe to share with the tenant and select **Reject payment**. The owner can select **Refresh access** to see the reason and submit a corrected proof. Rejection keeps the bill open.

The API limits uploads to ten per minute per client IP, decodes and re-encodes images as JPEG without embedded metadata, and stores them in PostgreSQL in `SubscriptionPaymentProof`. Only platform administrators can fetch screenshots and references through the app. A payment method and reference can be used only once across pending and approved submissions. Audit entries identify submissions and decisions. Keep personal and payment details out of review reasons. Database backups include these images. There is no automatic deletion policy.

### Subscription plans

Migration `202612210014_plans` installs these editable defaults once. Existing custom subscriptions keep their monthly terms. Access requires a catalog plan. Employee access still depends on roles and assigned branches.

| Plan | Monthly | Yearly list | Active tables | Branches | Included features |
| --- | ---: | ---: | ---: | ---: | --- |
| Starter | ₱999 | ₱11,988 | 5 | 1 | Table timers and POS |
| Professional | ₱1,999 | ₱23,988 | 15 | 1 | All six |
| Enterprise | ₱3,999 | ₱47,988 | Unlimited | Unlimited | All six |

In **Platform → Plans**, choose **Create plan** or **Edit plan**. Enter independent monthly and yearly prices in PHP. A whole percentage from 0 to 100 applies once to the yearly list price, rounded to the nearest centavo. For example, ₱10,000 with 20% off bills ₱8,000 per year. The initial yearly discounts are 0%. Blank table and branch limits mean unlimited.

Choose table timers, POS, inventory, advanced reports, reservations and memberships independently. Enter a reason and save. Changes apply to all subscribers on subsequent API requests and future invoices. Use **Refresh permissions** to reload tenant menus. The server blocks incompatible changes during unsettled play, open shifts or pending reservations. Issued invoices keep their original plan name, amount and cycle.

Table limits count non-archived tables across the business. At the limit, **Add table** is disabled on both **Live floor** and **Manage tables**, including in branches with no tables. **Restore** also stays disabled until there is space. Archive unused tables or increase the plan limit to free capacity. At or above a limit, new branches or tables and table restoration are blocked as applicable. Lowering limits preserves existing resources. Without inventory, POS sales skip stock checks and deductions. Without POS, operators can confirm external settlement for stopped timers. That action releases the table with an audit record and creates no receipt or recorded payment.

### Navigation and table search

On desktop, use the left sidebar. On smaller screens, swipe the navigation row sideways or use Tab to reach more pages. Select the branch name beside the map pin to switch branches. The navigation shows **Floor**, **POS**, **Calendar**, **Bookings**, **Stock & expenses**, **Reports**, **Branches**, **Users**, **Settings** and **Billing rules** according to your permissions. Customer accounts open **My bookings**. Use the header controls to refresh permissions, switch the light or dark theme, or sign out.

On the floor, select a status to filter tables, or search by name or category. Status counts cover the entire branch. Table cards show the status in text and color. Idle tables show their room, and occupied tables show active time and the current or final fee. Search and status filters work together. If no tables match, choose **Clear filters**. Changing a filter leaves running sessions untouched.

### Branches

Owners can open [Branches](http://localhost:3000/branches) from the main navigation. Search by name and select a location to see assigned staff and their roles. The selection also applies to the floor, POS and other branch tools. The directory counts explicitly assigned staff. Owners already have access to all locations in their business.

- To create a location, select **Create branch** to open the dialog, enter a **Branch name** and **Creation reason**, then submit. Escape or **Close create branch** cancels the draft. The new branch becomes the selected location. Open **Floor** to add tables.
- To grant access, select the branch, choose an existing **Staff member**, enter the **Assignment reason** and select **Grant access**. The employee can use **Refresh permissions** to see the new location. This preserves their current role.
- Use **Refresh branches** to reload the directory and assignments. Switching branches clears unfinished assignment details.

### Business and branch settings

As an owner, open [Settings](http://localhost:3000/settings) under Administration. You can also choose a location in **Branches** and select **Branch settings**.

1. Select **Edit business settings** to rename the business or enter its customer-facing address, phone number, contact email and receipt footer. Only enter information you want printed on receipts.
2. Choose a branch in the workspace selector and select **Edit branch settings**. Set a unique branch name within the business. Enter local contact details or a footer to override individual defaults. Clear an override to inherit the business value again. The optional **Opening hours on receipts only** label is available until a weekly schedule applies.
3. Check the receipt preview for the selected location, enter a reason and select **Save settings**. If someone saved another edit first, reload settings and review the latest version. Other open workspaces can use **Refresh permissions** to reload branch names.

New counter and table receipts retain the details effective at checkout, including when reprinted after a rename. Older receipts without these details retain their original layout. The contact email is independent of sign-in credentials. Pricing and subscription settings remain in **Billing rules** and **Subscription**.

Existing checkouts need `pnpm generate`, `pnpm migrate` and `pnpm --filter @rackluno/shared build` before restarting the apps. Migration `202612220023_store_settings` preserves names and adds empty contact fields and a nullable receipt snapshot. The owner-only GET and POST endpoint is `/businesses/:businessId/settings`. Business and branch edits use independent versions. Each change records the actor, business, affected branch when applicable, time, target and reason.

### Operating hours

1. In **Settings**, choose **Business operating hours** to set the default. Select **Custom weekly hours** and choose **24 hours**, **Closed** or **Set times** for each weekday. Use **Copy Monday to all days** to repeat Monday’s hours before adjusting individual days.
2. Use the branch selector and **Branch operating hours** for a location with a different week. Select **Use business hours** to remove the override. Enter a reason and save. Each override replaces the entire week.
3. Times are in Manila time. Each day supports one opening window. An earlier closing time means the next day. For example, Friday 18:00–02:00 includes Saturday until 02:00 even when Saturday is marked closed. Adjacent windows allow uninterrupted bookings. Choose **24 hours** for an entire day.

The calendar, live floor and public display show closed periods. New reservations, fixed-duration walk-ins, package durations and extensions must fit within continuous open hours. A session may end exactly at closing. Open-time walk-ins must start during open hours. **Closing does not stop active play or billing.** Staff must stop open time and overtime manually. Existing bookings remain valid for check-in or cancellation. POS, transfers, settlement and shift closeout remain accessible.

For existing installations run `pnpm generate`, `pnpm migrate` and `pnpm --filter @rackluno/shared build` before restarting the apps. Migration `202612220024_operating_hours` leaves every existing business open 24/7 with branches inheriting the business schedule. Free-text receipt labels are preserved without inferring a schedule. Configured hours replace the label on new receipts. Historical receipts retain their original details.

### Users

Owners can open [Users](http://localhost:3000/users) to search the current business by email and filter by role. The directory covers every branch. Selecting a branch sets the default for new assignments. Owners have access to all branches and customers use their own bookings. Use **All users** to search across roles, **Staff** for managers, cashiers and staff, and **Customers** to create accounts and manage membership discounts.

1. Select **Create staff account** and enter a new email address and a password of 16–256 characters. Choose Manager, Cashier or Staff, select the initial branch and enter a reason. Select **Create account**. The employee can sign in with these credentials. RackLuno does not send an invitation.
2. To add a branch to an employee’s existing permissions, select **Grant access** beside their email, choose an unassigned branch and enter a reason. The employee can select **Refresh permissions** to see the change.
3. In **Customers**, select **Create customer account** or choose **Change membership** beside a customer. Enter a whole percentage from 0 to 100 and a reason. The discount applies to new table sessions across the business. Use 0% to end the benefit.
4. Use **Refresh users** to update the directory. Password resets remain outside this workflow.

### Account activation and deactivation

As a business owner, open [Users](http://localhost:3000/users). Find an employee or customer by email, select **Deactivate**, enter a reason and confirm. To restore access, set **Account status** to **Inactive**, select **Activate** and enter a reason. New accounts start active.

If the dialog lists open shifts, the employee must sign in at each listed branch, open **POS → Register → My shift**, enter the counted cash and select **Close shift**. The owner can then select **Check shifts again** in the dialog. Closing another employee’s shift or the owner’s own shift will not clear this warning. If another owner changed the account, the directory refreshes automatically so you can review the updated record before trying again.

Status applies to every branch of the selected business. Deactivating someone preserves their role, permissions, branch assignments, discounts and records. Existing bookings remain on the calendar. Staff can cancel them or reactivate the customer through an owner before check-in. Inactive customers cannot be selected for new bookings or walk-ins.

Other businesses remain accessible. When the last active membership is deactivated, RackLuno revokes existing sessions and reset links and blocks sign-in. Reactivation requires a fresh sign-in in that case. Owner and platform administrator accounts are protected.

The owner-only `POST /businesses/:businessId/users/status` accepts `userId`, `active`, `version` (the directory's `accessVersion`) and `reason`. Each change records the business, actor, target, timestamp and reason. For existing checkouts, run `pnpm generate`, `pnpm migrate` and `pnpm --filter @rackluno/shared build` before restarting the development servers. Migration `202612220022_account_status` keeps all existing memberships active.

### Roles and permissions

Owners can open **Users → Roles & permissions** beside an employee. Select Manager, Cashier or Staff to load that role’s defaults. Adjust permissions, check the branches the employee may access, enter a reason and select **Save access**. Use **Restore role defaults** to clear individual adjustments before saving. Owner and customer accounts are excluded.

All employees can view the floor and add table orders at assigned branches. The same permissions apply at every assigned branch.

| Permission | Granted by default to |
| --- | --- |
| Sessions, bookings, checkout and shifts | Manager, Cashier |
| Tables, rates, categories and layouts | Manager |
| Products, categories, prices and thumbnails | Manager |
| Voids, refunds and branch receipts | Manager |
| Stock and expenses | Manager |
| Reports for assigned branches | Manager |
| Audit logs for assigned branches | No employee role by default |

**Manage products** grants access to Products on POS-enabled plans, including opening stock when Inventory is enabled. You can assign it to staff without granting shifts, checkout, refunds or voids. Subsequent stock adjustments require **Manage stock and expenses**. Operators also need **Manage products** to use the Register shortcut. Migration `202612220019_product_permission` preserves product access for employees previously granted register administration.

Table and register administration require session and checkout access. Close affected shifts before removing that permission or unassigning a branch. Clearing all branches removes branch access while retaining the account. If another owner saved changes first, refresh the directory and review their changes before retrying.

The server checks saved access on subsequent requests. Employees can select **Refresh permissions** to update their menus and branch list without signing out. For an existing installation run `pnpm generate` and `pnpm migrate`, then restart the API and web app. Existing memberships start with their role defaults.

The owner-only endpoint at `/businesses/:businessId/users` supports GET for the directory and POST for staff creation. Customer changes use the existing branch booking commands. Creating a staff account records the membership, first branch assignment and audit entry in one transaction. Existing email addresses cannot be added to another business through this form.

### Audit log

Open **Audit log** in the workspace sidebar or visit [the business audit log](http://localhost:3000/audit). Business owners see all branch activity and business-wide changes. To delegate access, select **Users → Roles & permissions → View audit logs for assigned branches** and save. The employee can then select **Refresh permissions**. Even with this permission, employees only see events from their assigned branches. Customers have no audit access.

Platform owners have a separate [platform audit log](http://localhost:3000/platform?view=audit) for tenant, plan, invoice, subscription and payment review activity. **Platform-wide only** includes plan changes with no tenant. Both pages are read-only and show existing recorded events. Personal password and sign-out events stay in the separate account log.

1. Select a branch or tenant, or leave the scope on all accessible activity. **From** and **Through** include the full dates in Manila time.
2. Filter by actor email, recorded action such as `POS_REFUND` or `Approved proof`, and reason or ID. Partial, case-insensitive matches work. Select **Apply filters**, or **Clear filters** to restart.
3. Expand an event with a click or Enter to see the recorded action, event ID, target ID when present and exact UTC timestamp. Names and actor emails use the current linked records. Use **Older events** and **Newer events** to move through pages of 25. **Refresh log** returns to the newest matching events.

The authenticated endpoints are `GET /businesses/:businessId/audit` and `GET /platform/audit`. The optional filters are `from`, `to`, `actor`, `action`, `search` and `scope` (branch or tenant UUID, or `global`). Pass the last row’s `at` and `id` together as `before` and `beforeId` for the next page. Existing installations can rebuild `@rackluno/shared` and restart the API and web app. No migration or backfill is required.

### Manage tables

Owners and assigned managers can open **Floor → Manage tables** or go to [Manage tables](http://localhost:3000/tables). For existing installations run `pnpm generate`, `pnpm migrate` and restart the app. Migration `202612180009_table_management` places existing tables in Main hall and sets each branch category’s default to its most common hourly rate, choosing the lower rate for ties. Existing rates are preserved. No reseed is needed.

- **Categories** lets you set default hourly rates in PHP. Adding a table or switching its category fills in the default. You can override it per table. Changing a default leaves existing rates intact. Renaming a category updates its assigned tables, including archived ones. Remove a category only when unused.
- In **Tables**, add or edit a table and enter a **Room or floor** such as “Second floor”. Use the same name to group tables. Rooms appear while they have active tables.
- On **Floor plan**, select a room. Drag one table or enter its horizontal and vertical coordinates, set its rotation in degrees, enter a reason and choose **Save position**. Unsaved tables fill free spaces automatically. Saved positions cannot overlap in the same room. Moving rooms or archiving clears the saved coordinates. On **Floor → Floor plan**, select a table to use its live controls.
- **Archive** removes an idle table from play and booking choices while retaining its name and history. Settle open sessions and resolve current or future bookings first. Use **Archived → Restore** to return it to service.
- **History** shows 20 sessions per page for active and archived tables, newest first. Visit times are local to Manila. Active minutes and fees cover the entire session, including transfers. Earlier stops on transfers made before this migration cannot be recovered.

### Automated billing

Open **Billing rules** in the main navigation or visit [business billing settings](http://localhost:3000/billing) as an owner. Select **Edit billing rules** and save with a reason. One policy applies across all branches and tables in the selected business, including future locations. The rules use each table’s hourly rate. Owners can configure the policy before creating the first branch.

For existing installations run `pnpm generate`, `pnpm migrate` and restart the apps. Migration `202612180011_global_billing` adopts the most common policy among active tables in each business. Equal counts sort by JSON text. Businesses without active tables start with second-prorated hourly billing. Original table policy values remain in the database for reference, and sessions use their saved pricing. Review the adopted policy on the Billing rules page.

Set each table’s hourly rate in Manage tables. In business billing settings, choose second proration, rounding up to each minute, or rounding up to each hour. Set a minimum in PHP, a grace period of 0–60 minutes and an optional overtime rate. A zero overtime rate uses the session’s hourly rate. Add named packages with fixed prices and durations from 1–1,440 minutes.

Happy hour supports one same-day Manila time window on selected weekdays. Its start is inclusive and its end exclusive. The rate selected when the session starts applies throughout that session. Package prices take precedence. Transfers, later rate changes and membership changes preserve the saved session pricing.

The server calculates charges in this order.

1. Exclude pauses from active time. Metered play receives the configured grace as free active minutes at the beginning. Packages charge their full price, including an early stop, and retain their wall-clock deadline during pauses.
2. Calculate regular metered time before the included deadline. Extra time after that deadline receives a wall-clock grace window. Charge only active time beyond that window at the saved overtime rate. Manually extending a deadline adds time at this rate, including for packages.
3. Round regular and overtime durations separately to the selected billing increment. For seconds, discard fractional seconds. For minutes or hours, round partial units up. Combine the resulting charges and round half up once to centavos.
4. Apply the minimum charge, then the membership percentage to all table charges, including packages and overtime. Round the discount half up once. Add product charges and reconcile the recorded split payments.

For example, a ₱90 one-hour package with five minutes of grace and ₱120/hour overtime costs ₱100 at 70 minutes without pauses. A 10% member discount makes it ₱90. Stopping within the first hour still charges the package price. A ₱60/hour metered session with two free minutes and minute rounding costs ₱2 at 3 minutes and 1 millisecond, before any minimum or membership discount.

The owner-only GET and POST endpoint is `/businesses/:businessId/pricing`. Changes require the current policy version, refresh all branch floors and record a business-scoped audit entry with actor, timestamp and reason. Stale forms must refresh before saving.

Staff choose a package or metered duration in the floor start dialog or the member walk-in form. The estimate shows the selected rules. Receipts retain the package name, billing increment, minimum, grace, extra time and member discount.

With **Continue timed play into overtime** enabled, staff must stop the session to settle it. Calendar availability and occupancy reports include continued play. Overtime-enabled walk-ins require a table without current or future reservations and block new reservations until stopped. With the option disabled, timed sessions finish at their deadline. Reservation check-ins continue to require a manual stop.

### Public table display

Use a spare monitor or TV to show the current floor without a staff login. Each branch starts with its display off. Existing installations need `pnpm generate` and `pnpm migrate` followed by an app restart.

1. Sign in as the business owner. Open **Branches**, select the location and find **Public table display**. Select **Enable display** on a plan with table timers.
2. Use **Open display** to preview it, or **Copy link** and open the complete link in a signed-out browser profile on the shop monitor. Choose **Full screen**. A localhost link works on the same computer. A separate device needs a web address and API it can reach, with the web origin configured on the API.
3. The screen shows the shop, branch, room, table names and availability. Time played excludes pauses. The fixed deadline continues during a pause, matching the staff floor. The countdown turns red at five minutes. Open sessions show **Open time**. **Finishing** means the table is still unavailable after play stops. Larger floors cycle every 12 seconds. The displayed availability count covers every page.
4. Anyone with the link can view it from anywhere the app is reachable. Keep customer information out of room and table names. **Replace link** invalidates the old link. **Disable display** removes access. Both take effect on connected monitors at their next refresh. Subscription or timer restrictions also block public reads.

The display checks the API every five seconds and updates the visible clocks locally each second. It clears the board and retries on connection failures. It never receives customer or employee details, order lines, rates or payment data.

### Live floor

For an existing Phase 1–3 development database, run `pnpm run setup`, `pnpm migrate` and `pnpm seed` before restarting both apps. The seed adds six tables and four menu items to each demo branch. Standard tables start at ₱200 per hour and premium tables at ₱300. Existing settings are preserved. New branches start empty.

Open Makati in separate owner and cashier browser profiles. Choose a table to start play, pause, resume, transfer or stop. A transfer keeps the original hourly rate, accumulated active time and pauses. A stopped table shows its final fee and stays unavailable until settlement. Settlement releases the table immediately.

Owners and assigned managers can add tables and use **Table settings** to change an hourly rate or toggle maintenance on an idle table. Rate edits apply to future sessions. Cashiers can operate sessions at assigned branches. Staff can add orders but cannot operate play or settle bills. Actions require a live connection. The client refreshes its floor after reconnecting and restores an authorized selection in the same browser tab.

The API exposes GET and POST at `/businesses/:businessId/branches/:branchId/floor`. Request and response contracts are in `packages/shared/src/index.ts`. Socket.IO uses WebSocket transport on the same API port and the configured web origin. A single API process serves the live rooms.

### Products

Select a branch and open [Products](http://localhost:3000/products) in the tenant sidebar. The plan must include POS and you need **Manage products**. Owners and managers have this permission by default. No open shift is required.

1. Select **Add product**, enter a name and unit price in pesos, then type a new category or choose an existing one. The default is **General**. Plans with Inventory can also set opening stock. Use **Stock & expenses** for subsequent adjustments.
2. Under **Thumbnail**, keep **Auto** or select **Food**, **Drinks**, **Snacks**, **Water**, **Coffee**, **Beer** or **Other**. Auto checks common English words in the product name and category and falls back to a package illustration. Choose **Save product** to use the same thumbnail in Products and POS. When multiple categories are available, use the POS category filter to narrow the menu.
3. **Edit** changes the name, category, thumbnail, price or purchase cost for future orders. **Archive** removes a product from new sales. Under **Archived**, select **Restore** to make it available again. Give a reason for each change. Stock, existing order lines and receipts are preserved. Archived names stay reserved within the branch.
4. Use **Refresh** to see another manager’s changes. If a product in an unsent POS cart changes, the POS clears that draft on refresh and displays a notice.

Existing installations need `pnpm generate` and `pnpm migrate` before restarting the apps. Migration `202612220017_products` puts existing items in General without changing balances or prices. Migration `202612220018_product_thumbnails` sets existing items to Auto. Previously uploaded photos remain stored, but product screens and the POS API no longer use them.

#### Product purchase costs

In **Products → Add product** or **Edit**, enter **Unit purchase cost (PHP)**. This is the cost of one sellable unit in the selected branch. For example, a ₱252 case of 24 drinks costs ₱10.50 per drink. The form previews gross profit per unit and margin against the selling price. A cost above the selling price shows a loss. **Register → Add menu item** also accepts the unit cost. Costs require **Manage products** to view and edit in the catalog. The register menu, table bills and printed receipts exclude purchase costs.

Enter zero for a known free item. Leave the field blank for an unknown cost. RackLuno saves the branch product's current cost when an order goes onto a table bill or a counter checkout completes. Editing the product later preserves the original order price and cost. No expense is created when entering a cost. Stock adjustments change quantities only. Update the product manually when the supplier price changes. This is a per-unit input without FIFO or weighted-average inventory valuation.

Existing development checkouts need `pnpm generate`, `pnpm --filter @rackluno/shared build` and `pnpm migrate`, then an app restart. Migration `202612230026_product_cost` leaves all existing costs unset, including open bills and historical orders. No reseed is required.

### Cashier POS

Select **POS** next to **Floor** or visit [the local POS](http://localhost:3000/pos) while signed in as an owner, assigned manager or cashier. For an existing installation, run `pnpm generate`, `pnpm migrate` and restart `pnpm dev`. Migration `202612170008_counter_sales` preserves existing receipts. No reseeding is required.

1. Select the branch and open **Register** to start your shift. Operators with **Manage products** can use **Add menu item** to enter a product, price and initial stock.
2. Choose **Counter sale** under **Sale for** to sell without a table. Search products, tap to add, and adjust quantities with the minus and plus buttons. Clear or submit the cart before switching its destination. Drafts are local to this page and disappear on navigation, reload or branch change.
3. For a counter sale, use **Exact cash** or split the amount across payment methods. Verify payment, select **Settle** and print the receipt. Products are priced by the server. Stock, payments and the receipt are saved together. Counter sales contribute to product revenue, shift totals and refunds without affecting table occupancy.
4. For table service, select a playing or paused table before adding items. **Add to bill** sends the whole cart together. Stop play on **Floor** or wait for a timed walk-in to expire. Return to **POS**, choose the table marked **Awaiting settlement** and settle the full bill.
5. If a sale is unconfirmed, check **Register → Recent receipts** before retrying. Retrying the same counter cart with the same payment amounts uses its existing checkout key. Clearing the cart starts a new sale.

#### Cash received and change

At counter or table checkout, enter the amount handed to you in **Cash received**. For split payments, enter the verified GCash, Maya and card amounts too. **Exact cash** fills the balance after those payments. **Remaining** shows any shortfall. Check **Change** before selecting **Settle**. Electronic payments cannot exceed the bill.

For a ₱70 sale with ₱20 paid through GCash and a ₱100 note, return ₱50. The receipt shows ₱20 GCash and ₱50 cash. The drawer increases by ₱50. The calculator keeps the amount handed over and change on screen only until settlement.

#### Register and floor shortcuts

1. Sign in as the Makati cashier. Select **Register**, enter the opening cash in pesos and select **Open shift**. A cashier, manager or owner can have one open shift per branch.
2. Start play. Choose **Orders & bill** to add food and drinks, including two iced teas at ₱35 each. A transfer preserves the order and original prices. Staff can select occupied tables and add items while play is running or paused.
3. Stop play and open **Checkout**. Check the table time, rate, items and amount due. For a ₱250 play fee plus the two drinks, enter ₱120 GCash and select **Exact cash** if the customer hands you ₱200.
4. Settle and select **Print receipt**. If a response is lost, look in **Register** before collecting money again. The register shows the last 30 accessible receipts and supports lookup by receipt number. Operators can reprint their own receipts. Owners and employees with register administration can access branch receipts.
5. In **Register**, check sales, refunds and net amounts per method. Enter the counted cash and select **Close shift**. Variance equals counted cash minus opening cash and net cash sales.

All tenders are manually recorded. Verify electronic payments separately. The app neither processes payments nor contacts a gateway. It never needs card numbers or wallet credentials.

Operators with register administration can void a whole line before settlement and record a full refund for a settled receipt. Voids and refunds require a reason. Return the money outside the app via the original methods before recording a refund. The refund is charged to the approving operator's open shift. It leaves earlier closed shifts unchanged. Only full refunds are supported.

The register uses GET and POST at `/businesses/:businessId/branches/:branchId/pos` with receipt lookup at `/pos/receipts/:id` under the same branch. See `packages/shared/src/pos.ts` for contracts. Retry checkout with the same key and payload. The API returns the original receipt without creating another sale.

### Sales history

If an existing development tab reports `Failed to resolve component: LazySalesHistory`, reload the tab to load the updated workspace module. Sales history loads on demand through an explicit Vue import.

Select **Sales history** beside **POS** or open [the local sales history](http://localhost:3000/sales). Select a branch, then enter all or part of a receipt ID, table name or cashier email and choose **Search**. Filter by sale date in Manila, payment method, table or counter sale, and paid or refunded status. Either method on a split payment matches the sale. Use **Older receipts** to go beyond the first 25 results. Select a receipt to review its items and payments or **Print receipt**.

The date range includes both selected days and uses the original sale time. Refunded receipts retain the original amount and show the refund time in the details. Use **Reports → Daily closing** to reconcile refunds by the day they were recorded. Refund actions remain in **Register**.

No open shift is required. The branch endpoint `GET /businesses/:businessId/branches/:branchId/pos/receipts` requires POS and operations access. Operators see their own sales across shifts. Register administrators can view all sales in their authorized branch. Existing installations can rebuild with `pnpm --filter @rackluno/shared build` and restart the app. No migration or reseed is required.

### Stock and expenses

Owners and assigned managers can select **Stock & expenses** in the main navigation. Choose a branch, then open [Stock](http://localhost:3000/inventory), [Expenses](http://localhost:3000/inventory?tab=expenses) or [Suppliers](http://localhost:3000/inventory?tab=suppliers). Stock and Expenses show entry controls and the corresponding history together. The selected tab survives a reload. Changing branches loads that branch’s records and clears unsaved inputs.

Each branch counts whole units per menu item. Cashiers and staff see available quantities when adding orders. The page requires the Inventory plan feature and **Manage stock and expenses** permission for the selected branch. Owners have that permission by default.

- Set opening units in **Products → Add product** or **Register → Add menu item**. Existing custom items start at zero after migration. Record their physical counts before taking orders. The development seed initializes the four demo items to 24 units each once per demo branch. Reseeding preserves later balances, including zero.
- In **Stock**, select an item, choose **Add units** or **Remove units**, enter the quantity and give a reason. Review the resulting count before saving. Use a compensating adjustment to correct a mistake. The history keeps the actor, timestamp, reason, change and resulting balance.
- On plans with Inventory, **Add to bill** reserves the units for that table immediately. Unsent carts and scheduled table bookings hold no stock. Pausing, transferring or stopping a session keeps its units reserved until the bill is settled or an authorized operator voids the line.
- **Stock & expenses → Stock** shows the physical count (**on hand**), units on unsettled bills (**reserved**) and units still free to sell (**available**). Other tables, counter sales and stock removals can use only available units. For example, add two of eight iced teas to a bill. Stock shows eight on hand, two reserved and six available. Void the line to release both units, or settle the bill to leave six on hand and six available.
- Reservations include existing open bills. If older orders exceed the physical count, availability stays at zero and affected checkouts roll back. Restock or void incorrect orders before retrying. No migration or backfill is required for reservations.
- Each checkout deducts the combined quantity of each item once. A full refund restores exactly the units originally deducted. If returned goods cannot be resold, record a separate removal with a reason. Refunding an older receipt without a stock deduction does not add inventory.
- Under **Expenses**, enter a date, category, description and PHP amount. The default date uses Asia/Manila. Expenses are recorded separately from drawer cash and inventory. To correct one, void it with a reason and record a replacement. The original remains in history.

GET and POST use `/businesses/:businessId/branches/:branchId/inventory`. Use `?stock=1&expenses=1` to page each history independently, 20 entries per page. See `packages/shared/src/inventory.ts` for contracts. Reuse the same request ID and unchanged payload when retrying a stock adjustment or expense creation.

#### Supplier management

Open **Stock & expenses → Suppliers** with the Inventory feature and stock management permission. Supplier lists belong to one branch. For existing development checkouts run `pnpm generate`, `pnpm --filter @rackluno/shared build` and `pnpm migrate`, then restart the apps. Migration `202612230027_suppliers` leaves existing products and movements unassigned.

1. Choose **Add supplier**. Enter a unique branch supplier name and reason. Optionally record the contact person, phone, email, address and notes such as delivery days or minimum quantities. Names are case-insensitive and remain reserved when archived.
2. In **Stock**, select an active product, choose its **Preferred supplier**, give a reason and save. Choose **None** to remove a link. Each product can have one preferred supplier.
3. Search **Suppliers** by name, phone, email, contact person or linked product. Expand a supplier to check availability. Products with stock alerts expand the list automatically. Choose **Restock** to open the product with the preferred supplier selected.
4. Confirm the actual **Delivery supplier**, units and adjustment reason, then **Save adjustment**. The supplier is optional and can differ from the preferred supplier. Movement history retains the supplier name recorded at delivery. Receiving units does not submit an order, create an expense or change the catalog purchase cost.
5. Use **Edit** to update contact details. **Archive** stops new assignments and deliveries while preserving links and past deliveries. Choose **Archived** in Supplier status to restore a supplier. Supplier changes and assignments require a reason and appear in the branch audit log.

#### Low-stock alerts

On existing development checkouts, run `pnpm generate`, `pnpm --filter @rackluno/shared build` and `pnpm migrate`, then restart the API and web app. Migration `202612230025_low_stock` sets an initial alert threshold of five available units for each existing and new product. Physical quantities stay unchanged.

Open **Stock & expenses → Stock**. The sidebar badge counts active products needing attention in the selected branch. Choose **Alerts only** to see the lowest availability first. Select an active product, enter a whole number from 0 to 1,000,000 in **Alert at or below**, then choose **Save threshold**. Zero warns only when no units are available. Changes are recorded in the audit log under `STOCK_THRESHOLD_SET` with the old and new values. If someone changes the threshold while you edit, reselect the product to review it.

| Label | Meaning |
| --- | --- |
| Low stock | At least one unit remains available and availability is at or below the threshold. |
| Fully reserved | All remaining units are on open bills. |
| Out of stock | No units remain on hand and none are reserved. |
| Shortage | Open bills reserve more than the physical count. Check the open orders and stock balance. |

For example, with eight teas on hand and a threshold of five, adding three teas to an open bill triggers the alert. Voiding the line releases them and clears it. Checkout keeps five available. Restocking above the threshold clears the alert. Archived products are excluded. The Stock page uses live branch updates. The sidebar also checks every 30 seconds while the workspace is visible and refreshes on reconnect. Alerts are in-app only.

### Business reports

Upgrading from Phase 4 requires `pnpm run setup` and `pnpm migrate`. Restart the development servers with `pnpm dev`. The migration adds five indexes to existing tables. No reseed is required.

Open **Reports** on the branch home as an owner or manager. Start with all accessible branches or choose one, set the inclusive Manila dates and select **Run report**. The default window covers the last 30 calendar days including today. Daily, Monday-based weekly and calendar monthly charts include zero days and clip partial periods. Expand the breakdowns for keyboard-accessible numbers. Reports are snapshots. Run again to refresh after a checkout.

The API reads one consistent PostgreSQL snapshot per `GET /businesses/:businessId/reports`. Supply `from`, `to` (YYYY-MM-DD) and `interval` (daily, weekly or monthly). Optional parameters are `branchId` and `costPercent`. The limit is 366 days through today. Owners see their own business and managers see only assigned branches.

- Net sales equal settled receipt totals on their issue date less full refunds on their refund date. Refunds reverse the original payment split. Each receipt is checked against its payments, frozen fee and non-voided order lines, even if individual discrepancies cancel out. A match covers recorded payments only. It does not verify deposits with payment providers.
- Transfers credit table fees to the final table. Products rank by net units for each branch menu item. Employee activity counts audited actions on the action date, including expense entry even if later voided.
- **Top products** shows net sales, product costs, gross profit and the net number of units with estimated costs. Two drinks sold for ₱35 each at a unit cost of ₱10.50 contribute ₱70 in sales, ₱21 in costs and ₱49 in gross profit. Refunding them reverses those amounts on the refund date.
- Estimated profit equals net sales less product costs and non-voided expenses by spending date. Avoid entering the same purchase in Expenses and unit costs. The report deducts both independently. Other unrecorded overhead is excluded.
- **Fallback product cost (%)** applies only to products without a saved order-line cost. It accepts a whole percentage from 0 to 100 and defaults to 0. The report rounds half up to the nearest centavo on the missing-cost subtotal per receipt and uses the same calculation for refunds. Changing the percentage changes those estimates for the selected period. Recorded costs, including explicit zeroes, remain fixed.
- Occupancy divides active table time by elapsed time across all current tables, including maintenance capacity. The calculation does not adjust for scheduled closing periods or historical table availability. Sessions contribute until stop or the report cutoff, excluding pauses, even when unpaid or refunded. Peak hours rank Manila clock hours by combined active table time.

#### Excel and PDF exports

In **Reports → Overview**, select a branch or all accessible branches, dates, interval and fallback cost, then select **Run report**. Choose **Export Excel** or **Export PDF** below the report timestamp. Changing a filter disables downloads until you run the report again or restore the previous filters. For a single day, open **Reports → Daily closing**, choose a branch and date and wait for the results. Both download options are available alongside the existing print workflow.

Each file uses the currently displayed report snapshot and existing Reports permissions. Refresh first to include newer transactions. The files include the business, branch scope, Manila period, generation time, payment reconciliation and expense categories. Overview adds trends, branch comparisons, table revenue, products, employee activity and hourly table use. Daily closing adds cutoff, pending shifts, drawer counts and variances. A missing count or variance indicates an open drawer at cutoff.

- **Excel** downloads a multi-sheet `.xlsx` workbook with filterable tables. PHP amounts and percentages are numeric. Dates and Manila times are labeled text.
- **PDF** downloads an A4 landscape document with page numbers and repeated table headings. Charts are represented by their underlying figures.

The browser creates each file locally. Protect downloaded copies because they may contain financial data and employee email addresses. The first download loads the corresponding export library. Existing working copies need `pnpm install --frozen-lockfile` and a web restart after updating. No database migration or reseed is required.

#### Daily sales closing report

Open **Reports → Daily closing** with the Reports plan feature and permission. Select one accessible branch and the date in Asia/Manila. The report runs automatically when either changes. Select **Refresh closing** after a sale, refund or drawer count. **Print report** opens the browser print dialog for paper or PDF. Return to **Overview** for period comparisons.

1. Confirm the branch, date and cutoff. A past day covers midnight through the next midnight, excluding the ending instant. Today stops at the report snapshot. Overnight operating hours do not change these calendar boundaries.
2. Compare gross sales, refunds and net sales with the cash, GCash, Maya and card breakdown. Settled sales belong to their issue date. Refunds belong to the refund date and refund shift, using the original tender split. Verify electronic totals with the providers separately.
3. Review unsettled sessions, receipt discrepancies and differences between payments, sales and drawer activity. For an outstanding drawer, have the cashier enter the physical count in **POS → Register → My shift** and close the shift. An overnight drawer still open at the selected cutoff remains pending for that day even after it is closed later.
4. Expected cash per shift equals opening float plus prior net cash from that shift, plus cash sales for this date, less cash refunds for this date. Counted minus expected is the variance. Only closed drawers contribute to the counted and variance totals. A shortage and an equal overage still flag both drawers. Expenses are independent of the drawer because expense records have no payment method.
5. Estimated profit deducts recorded product costs and non-voided expenses. Missing unit costs use 0% in Daily closing. Use Overview to explore other estimates.

**Review required** flags discrepancies, pending drawers or unsettled sessions. **Recorded amounts match** applies to internal records only. Running this report never closes a shift or locks transactions. It reads current records at request time. Keep the printed copy if you need a fixed record, as subsequent expense changes can affect a rerun.

The read-only endpoint is `GET /businesses/:businessId/reports/closing?branchId=<uuid>&date=YYYY-MM-DD`. The API checks membership, assigned branch, plan and permission, then reads sales, expenses, shifts and sessions in one repeatable-read transaction. Existing installations need `pnpm --filter @rackluno/shared build` and an app restart. No migration or reseed is required.

### Timed walk-ins

For an existing Phase 6 database, run `pnpm generate`, `pnpm migrate` and restart with `pnpm dev`. Migration `202612170007_walk_ins` adds optional end and transfer timestamps. Existing walk-ins remain open. No reseeding is needed.

1. On **Live floor**, select an available table. For a member, use **Bookings**, select the customer and table, and check the discounted estimate.
2. Choose **Open time**, **30 minutes**, **1 hour**, **2 hours** or **Custom duration** (1–1,440 whole minutes). Check the estimated fee and Manila end time, then select **Start play** or **Start member walk-in**.
3. A one-hour start at 3:12 PM has a 4:12 PM deadline. The timer starts when the server accepts the command. The floor shows the countdown and warns during the last five minutes. Pausing reduces metered time while the deadline stays fixed. Package fees remain fixed.
4. Before expiry, use **Extend time** and enter a reason to add time to the deadline. **Set end time** gives an open walk-in a deadline measured from confirmation. Each addition can be 1–1,440 minutes.
5. With automatic overtime disabled, stop early or let the deadline pass. Metered billing ends at the earlier time, even if the browser is closed. Packages retain their full price. With automatic overtime enabled, stop play manually after the deadline. The floor shows **Awaiting settlement** until checkout releases the table. The server computes expiry on demand and records the expired stop time at checkout.

A timed walk-in can end exactly when a reservation starts. The server checks for overlaps when starting, extending, transferring or reserving. Open walk-ins require a table without current or future reservations and block new reservations until stopped or given an end time.

### Table calendar

Select a branch and open **Calendar**. Choose a date from the week, move between weeks with the arrows or jump to a date with the date picker. **Today** returns to the current Manila time range. Scroll sideways to compare tables or filter to one table. Each six-hour range counts the reservations that overlap it. A booking crossing a boundary appears in both counts.

- Each row spans 30 minutes. Select an available period to open a reservation. Adjust the start on the selected day and the end as needed. The end can be on the following day. Partial bookings leave the remaining whole minutes selectable.
- Customers reserve for themselves. Owners, assigned managers and cashiers select a customer. Use **Bookings** to cancel or check in. The calendar hides customer identities and booking IDs. Operators can also see checked-in reservations and tables in use in the current time slot.
- The calendar shows the selected branch, Manila date and opening hours for that date. **Open 24 hours** means the branch is open all day. Individual slots can still be past, reserved, under maintenance or in use. The calendar refreshes when the tab regains focus, when the browser reconnects and about every 30 seconds while visible. Use the refresh button for an immediate update. The server checks availability again at confirmation.
- The calendar shows all 24 hours and marks closed periods as unavailable. Walk-ins appear anonymously. Split rows show the occupied portion and the remaining available whole minutes. A 4:12:20 PM deadline makes 4:13 PM the first selectable minute. The view shows current scheduling information and omits previous table assignments after transfers.

The calendar reads `GET /businesses/:businessId/branches/:branchId/bookings/calendar?date=YYYY-MM-DD` and uses the same reservation command as **Bookings**.

#### Checking reservation conflicts

Choose a table and enter both Manila times in **Calendar** or **Bookings**. Both forms check the full interval, including overnight stays. A booking ending at 14:00 can be followed by one starting at 14:00. Extending the first booking to 14:01 conflicts with the second.

If the table is reserved, under maintenance or occupied by a walk-in during the requested time, the form explains the conflict and suggests up to three available tables at the same branch. Choose a suggestion to keep the times and customer, or edit the times and check again. Outside operating hours, choose a different time. **Reserve table** becomes available after the check passes and a customer is selected.

The preview uses `GET /businesses/:businessId/branches/:branchId/bookings/availability` with `tableId`, `startsAt` and `endsAt` in UTC. It excludes customer, session and booking identifiers. A preview places no hold. Confirmation checks the interval again under the branch lock. If a competing booking wins, review the updated availability before retrying.

### Bookings and memberships

For a Phase 5 demo database, run `pnpm run setup`, `pnpm migrate`, `pnpm seed` and restart with `pnpm dev`. The migration installs PostgreSQL's `btree_gist` extension, which must be available to the migration role. Existing accounts and play sessions receive a 0% discount. The development seed adds the customer above and preserves later changes.

1. As owner, select **Users → Customers → Create customer account**. During a booking, **New customer** opens the same dialog and selects the new account after saving. Use a new email address, a password of at least 16 characters, a whole percentage from 0 to 100 and a reason. **Users → Customers → Change membership** updates a selected customer's discount business-wide. Set 0% to end the benefit. Rates remain in effect until changed.
2. Sign in with a customer account. In **My bookings**, choose a branch and table and enter a future start and end in Manila time. Select **Reserve table**. Only your own current and upcoming bookings appear. **Cancel booking** requires a reason and releases the slot before check-in.
3. Owners and assigned managers or cashiers can reserve on a customer's behalf. Use **Refresh bookings** to see changes from other users. During a reservation, select **Check in and start play**. For a customer without a reservation, select their account and table, then **Start member walk-in**. Starting directly from the floor is anonymous and receives no discount.
4. Stop and settle through the usual register. The receipt shows the original table fee and the discount. Reports, payments, refunds and shift totals use the discounted amount.

PostgreSQL prevents overlapping uncancelled reservations for the same table. Start is inclusive and end is exclusive, so consecutive bookings can meet at the same instant. An active reservation blocks unrelated starts and incoming transfers, and can be checked in once. A table with a current or upcoming booking cannot enter maintenance. The original table stays reserved through the booked end even if the group transfers or finishes early. A checked-in transfer also protects the destination during the remaining booked time while the group plays there. Transfers that would overlap the destination’s next reservation are blocked.

Reservation check-ins still require a manual stop and can run past the booked end. Watch the next reservation on the floor and transfer or settle the previous group before check-in. If a session overruns, check-in waits for the table to be free.

The API takes the customer's current percentage at actual start, preserves it through pauses and transfers and calculates the active-time fee first. It then rounds the discount half up to a centavo and subtracts it once. No stacking, retroactive changes or discounts on products. With a 10% discount, ₱250 of play and ₱70 of drinks cost ₱295. A checkout retry returns the same receipt.

GET and POST use `/businesses/:businessId/branches/:branchId/bookings`. The existing floor start command accepts a reservation ID for check-in or a customer ID for a walk-in. See `packages/shared/src/bookings.ts` and `packages/shared/src/index.ts`.

### Checks

Keep the development servers running for integration and browser tests. The suites create branches, assignments, tables and sessions, including stopped sessions, orders, shifts, test sales, inventory movements and expenses. Use a dedicated seeded database and ensure the API and tests use the same environment. Never run them against production. The login rate limit is 15 attempts per minute per IP. Restart the test API or allow a minute between the integration and browser suites.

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
| apps/web | Nuxt 4, Vue 3 Composition API, Nuxt UI, Tailwind CSS and Pinia. Cashier floor, owner dashboard and customer reservations |
| apps/api | NestJS REST endpoints, authorization, transactions and Socket.IO events |
| packages/database | PostgreSQL, Prisma schema, migrations, client and development seed |
| packages/shared | Zod request and response schemas and public types |
| packages/billing | Pure pricing functions with an explicit clock input |
| infrastructure | Docker Compose for local PostgreSQL and later deployment configuration |

Create packages when first used. Introduce Redis, BullMQ and apps/worker only for concrete scaling or background job needs.

## Access model

A business is a tenant. A business owns branches. Users gain access through memberships and branch assignments.

| Role | Default scope |
| --- | --- |
| Super Admin | Platform administration with audited access |
| Business Owner | All branches of their business |
| Branch Manager | Operations, tables, products, register administration, inventory and reports at assigned branches |
| Cashier | Table sessions, orders, checkout, own shift and branch bookings |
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

The first three milestones form the cashier MVP. Later work includes PayMongo subscriptions, S3 uploads, automatic table lights and offline synchronization. Subscription defaults are editable in the platform portal.

## Session rules and proposed defaults

Use PHP and Asia/Manila for the demo. Store timestamps in UTC. A table can have one open session. A stopped session awaits settlement with its final amount frozen. For the demo, keep that table unavailable until settlement. Transfers retain the session, orders and original rate. Reject occupied or unavailable destinations.

Persist start, stop, pause intervals and the price snapshot. Derive live timers from server time and timestamps. Recalculate on the server at checkout. Broadcast committed changes to authorized branch members and refetch on reconnect.

Start with an open-time hourly rate prorated by active seconds. Use integer centavos and round half up once at the end. At ₱200/hour, 90 minutes elapsed with a 15-minute pause costs ₱250. Adding two ₱35 drinks gives ₱320. A ₱200 cash payment and ₱120 GCash payment settle it exactly.

The automated billing rules above define pricing precedence. Configure one policy per business and preserve the resulting snapshot with each session. Boundary tests cover rounding, pauses, grace, happy hour and overtime.
