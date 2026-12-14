# Project Architecture Rules

- Resolve brand imagery through `src/lib/brand.ts` so screens share one transparent master and previously saved default logos upgrade without overwriting uploaded replacements.

- PIN authentication uses `onAuthStateChange` as its only session initializer, waits for the authenticated profile role before navigation, and serializes PIN submission because iOS can race session initialization and token rotation.
- PIN-only accounts use internal synthetic email addresses and randomly generated passwords for Auth compatibility; users never need an email, and roles remain in the protected `user_roles` table.
- Employee departure is represented by `employees.active = false`, preserving payroll and advance history instead of deleting the employee.
- Delivery income statistics sum non-cancelled invoice `delivery_fee` values within the selected creation-date range.
- Data before 2026-12-01 is moved into `archived_*` tables (service-role only), not deleted, so the app shows only current-period invoices and stats while history stays in the database.
- Cashier saves persist only an immutable unnumbered request in Dexie, wait for connection, and retry the idempotent atomic `create_cashier_invoice`; cache, navigate and print only after confirmation to prevent local invoices and duplicates.
- Cashier invoice numbers use a locked transactional counter, not reservations or sequences, so failed transactions do not consume numbers; the insert trigger maintains the counter while preserving import/restore numbers, and the legacy reservation RPC allows only a read-only preview.
- Offline app-shell caching uses the guarded `src/lib/pwa.ts` wrapper and generated `/sw.js`; never register it in development or Lovable preview contexts.
- Operational resets persist `business_settings.invoice_reset_at`; clear old local invoices/queue/drafts/pools/confirmation requests once per generation and reject pre-reset inserts in the database to prevent stale invoices returning.

## Windows desktop app (`desktop/`)
- Invoice-only silent printing is bridged by the isolated Electron preload to a main-process handler restricted to the local top-level invoice page; this preserves web printing and keeps database writes separate from printer failures.
- The desktop app runs the same web build; only `desktop/scripts/build.mjs` points it at the local backend and mirrors outside resources (fonts, logo assets) so screens and flows stay identical to the web system.
- The local backend (`desktop/backend`) speaks the same REST/auth/storage/realtime protocols as Lovable Cloud on 127.0.0.1:47821, backed by on-disk Postgres (PGlite), so ordinary business screens share the web code; only backup settings detect the local controller.
- `desktop/schema/02-public.sql` is generated from the cloud catalog by `desktop/scripts/extract-schema.py`; regenerate it after every database migration and add new desktop-only SQL as a new numbered file, because applied files never re-run on installed copies.
- The port 47821 and productName "Mutaaliq POS" must never change: browser storage and the data folder are tied to them.
- Local data is never deleted by the app: automatic compressed snapshots go to the data folder's `backups/`, and a damaged database is set aside and restored from the newest snapshot.
- Verify desktop changes with `bash desktop/scripts/check-local.sh`; the installer is built by `.github/workflows/desktop-windows.yml` on Windows.
- Publish each successful Windows installer directly to a uniquely tagged GitHub Release, not Actions artifacts, so artifact storage quota cannot block delivery.
- Desktop licensing uses device-bound Ed25519 signatures verified in `desktop/license.mjs`, with setup in `desktop/onboarding.mjs` enforced by `app-server.mjs`; private signing keys never ship in customer installers, so buyers cannot generate licenses.
- The desktop app-server injects a script forcing `navigator.onLine = true` into every page, because the database is local and the web code's connection waits must never block saving offline.

- Credential changes use authenticated server functions that verify the manager role through the caller-scoped client before loading privileged clients; this prevents credential takeover.
- Business identity updates broadcast after confirmed persistence and refresh cached identity and query data, so all shared branding updates immediately.
- The shared loading overlay tracks navigation and uncached initial queries with a short delay, never background polling, to preserve fast cached navigation.
- Desktop startup upgrades only original default PINs to the current required length and never replaces customer-chosen codes, preserving installed access.

- Named login publishes only the projected ID, display name and role through `list_login_accounts`; PIN validation checks the selected ID, so one employee cannot sign in with another employee’s PIN.
- Desktop full backups contain checked database snapshots, storage and brand files; restoration validates a new directory and preserves originals before replacement, and clears renderer caches only after successful restoration, so invalid imports never erase current data or resurrect stale invoices.
- Customer Drive authorization runs in the desktop process using PKCE, loopback state verification and OS-encrypted refresh tokens; only confirmed uploads trigger app-owned backup retention, so local sales do not depend on internet.
- Invoice creator identity is stamped from the authenticated caller and preserved by a database trigger, so edits cannot rewrite the cashier attribution.
- The seller's mobile tool is a self-contained offline HTML bundle with a separately selected, public-key-checked PEM kept only in memory; never publish it as a customer route or embed the private key, so customer installers cannot issue licenses.

- Desktop Google OAuth credentials are locally entered and OS-encrypted after authorization, never embedded in source/installers, returned by status, or included in backups; both exchange and refresh use the protected credential to keep offline operation independent.
