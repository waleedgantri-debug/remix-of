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
