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
- The desktop app runs the same web build unchanged; only `desktop/scripts/build.mjs` points it at the local backend and mirrors outside resources (fonts, logo assets) so screens and flows stay identical to the web system.
- The local backend (`desktop/backend`) speaks the same REST/auth/storage/realtime protocols as Lovable Cloud on 127.0.0.1:47821, backed by on-disk Postgres (PGlite), so app code needs no desktop branches.
- `desktop/schema/02-public.sql` is generated from the cloud catalog by `desktop/scripts/extract-schema.py`; regenerate it after every database migration and add new desktop-only SQL as a new numbered file, because applied files never re-run on installed copies.
- The port 47821 and productName "Mutaaliq POS" must never change: browser storage and the data folder are tied to them.
- Local data is never deleted by the app: automatic compressed snapshots go to the data folder's `backups/`, and a damaged database is set aside and restored from the newest snapshot.
- Verify desktop changes with `bash desktop/scripts/check-local.sh`; the installer is built by `.github/workflows/desktop-windows.yml` on Windows.
- Publish each successful Windows installer directly to a uniquely tagged GitHub Release, not Actions artifacts, so artifact storage quota cannot block delivery.
- Desktop licensing (7-day trial, master activation code stored only as a SHA-256 hash, logo step) lives in `desktop/license.mjs` + `desktop/onboarding.mjs` and is enforced by `app-server.mjs` before any page or data request, so the web app code stays unchanged.
- The desktop app-server injects a script forcing `navigator.onLine = true` into every page, because the database is local and the web code's connection waits must never block saving offline.

- Credential changes use authenticated server functions that verify the manager role through the caller-scoped client before loading privileged clients; this prevents credential takeover.
- Business identity updates broadcast after confirmed persistence and refresh cached identity and query data, so all shared branding updates immediately.
- The shared loading overlay tracks navigation and uncached initial queries with a short delay, never background polling, to preserve fast cached navigation.
- Desktop startup upgrades only original default PINs to the current required length and never replaces customer-chosen codes, preserving installed access.
