# Internal price notifications — 2026-11-15 Cairo

## Status
Implemented for preview; **ALREADY APPLIED externally by the user via MCP on 2026-11-15 Cairo** as `owner_accountant_price_notification_reads`, after independent second-reviewer review of the exact c45aa403 SQL. **DO NOT REAPPLY.** The user executed the exact notification rollback suite and then the exact existing standalone costing rollback suite against the actual external database: both PASS, all fixtures rolled back. The agent did not query/write any hosted database, create real accounts, publish, or upload screenshots. `/demo` retains a clearly fictitious, read-only sample. External SQL verification is not real-user browser verification.

## Scope and access
Only verified active effective owner/accountant can see notifications. Owner warehouse/factory previews are denied before the private lazy component mounts. Existing immutable `cost_price_events` are the sole source; no copied notification rows or new event-generating triggers. Selling/material increases and decreases display name, previous/new/difference EGP, direction and Cairo time. Creation of a material, unchanged price, rejected stale write and failed transaction remain non-events through the unchanged costing RPCs/triggers. No email, WhatsApp, browser push, customer ordering, profit KPI or manufactured real-company costs.

## Reviewable SQL and exact API
- `docs/db/price-notifications.sql`: already-applied reference for `price_notification_reads`, RLS, SELECT-only authenticated grant, one index and two protected RPCs. Only the header changed after application; entire SQL body preserved. No changes to existing function signatures, ACLs, prices, recipes or historical events.
- `docs/db/price-notifications.test.sql`: rollback-only fixtures and security/behavior assertions. No permanent users/company data.
- Local fresh order: `schema-draft.sql` (core), `price-list-prices.sql`, `costing-standalone.sql`, `fictional-selling-prices.sql`, `price-notifications.sql`, then `costing-standalone.test.sql` and `price-notifications.test.sql`. All historical files stay unchanged. Never apply archived ERP candidates.

`list_price_notifications(_company uuid) returns jsonb`:
```text
{
  company_id: UUID, user_id: UUID,
  cursor: decimal integer string,
  latest_observed_id: decimal integer string,
  unread_count: decimal integer string,
  items: latest 20 existing events descending by id, with id as string
         and material_name: string|null
}
```
Selling names resolve against the existing protected names/images catalog. Material names join on BOTH company and material ID; they reflect the current material name. Count includes ALL events newer than this user's cursor, not only the twenty-item window. Existing historical events start unread for each user until explicitly acknowledged.

`mark_price_notifications_read(_company uuid, _latest_observed_id bigint) returns jsonb`:
```text
{ company_id: UUID, user_id: UUID, cursor: decimal integer string }
```
User is always `auth.uid()`, never a caller argument. `_costing_lock` checks confirmed, nondeleted/nonanonymous/nonbanned active financial membership, locks company then active membership and rechecks role. Nonzero observed ID must exist in the same company. Zero is the valid empty snapshot and cannot advance a cursor. Upsert uses greatest(old, observed), so stale/repeated acknowledgements never roll back another device's progress. Newer arrivals remain unread. A caller can acknowledge any existing same-company event ID: the server cannot prove the browser displayed it; it does not substitute the server's current maximum. No foreign/future/nonexistent ID accepted.

Read table key `(company_id,user_id)` references the matching membership; SELECT policy is self + effective finance, all anon/PUBLIC privileges revoked; no direct authenticated INSERT/UPDATE/DELETE. Both RPCs use fixed empty search_path and revoke PUBLIC/anon execution. Private helpers remain revoked. Numeric IDs/cursors/counts accepted only up to **9,007,199,254,740,991**; wire strings avoid precision loss and the client rejects unsafe payloads, invalid ordering/directions/company/user/date/money. Amounts retain existing 10B-piastre limit. The list fails clearly if source IDs exceed the supported safe range instead of truncating them. No new event sequence or duplicate notifications.

Cursor sequencing assumes the existing event identity sequence remains **CACHE 1, NO CYCLE**, independently verified by the user on the actual database. Event-producing writes allocate IDs inside the same company lock, so later same-company commits cannot arrive below an acknowledged cursor. Do not perform privileged event inserts, explicit-ID overrides, sequence resets/cache changes or writes outside the existing locked contracts in production. The rollback test's explicit maximum-ID fixture is isolated test evidence, not a permitted production write path. STABLE list RPC reads cursor/count/latest/items from one consistent statement snapshot.

## Client behavior
Query identity includes company + user + effective role; the session boundary clears/cancels caches and remounts pending drafts on transitions. No financial localStorage. Foreground polling every ~30 seconds, focus refetch, and immediate captured-company invalidation after confirmed selling/material writes; no instantaneous/background/offline delivery promise. Existing change-log query also refreshes after confirmed writes.

Explicit mark-all captures the displayed `latest_observed_id`; never auto-marks merely opening the bell. Pending acknowledgements are not repeated. Late unmount responses do not repopulate a new identity cache. Confirmed acknowledgement updates cache, then refetches; saved-write/readback-failure warning is distinct from failed write. Failed load hides stale count and offers retry. Repeated acknowledged snapshot is idempotent. Owner/accountant read states are independent even when sharing events.

## Evidence and limits
- Full application regression suite: **115 tests passed across 18 files**, including explicit-read/demo/refresh disabling and captured-company update-invalidation regressions.
- Temporary local PostgreSQL 17: fresh dependency chain + standalone rollback suite + notification rollback suite passed, all synthetic fixtures rolled back. No hosted connection.
- Mock-only browser: owner/accountant independent cursors, reload, late arrival, failed acknowledgement, committed acknowledgement/failed readback/retry, separate company empty state, owner previews as warehouse/factory denied before queries. Desktop 1280×1800 and mobile 390×844 visibly inspected, no horizontal overflow, no page errors. `/demo` made no financial RPC requests; 26 original images load.
- Dependency audit: no vulnerabilities across 587 packages; harness typecheck/build OK. No manual production build claimed or deployment headers revalidated. Existing report-only CSP remains report-only.
- Actual external evidence supplied by the user (not independently queried by this agent): 20 public tables; `price_notification_reads` RLS true, anon SELECT false, authenticated INSERT/UPDATE false; anon EXECUTE false for both notification RPCs. Zero leftover fixture users/companies. Actual read rows/events/materials/recipes all zero; no permanent data seeded. Both exact rollback suites passed and rolled back.
- User-reported security advisor: **31 intended authenticated SECURITY DEFINER RPC warnings** plus leaked-password protection disabled; not a magically clean security report. Free organization plan verified via MCP. Dashboard: confirm email ON, anonymous OFF, secure email change ON, minimum password length 12 saved and verified on reopen; leaked-password feature Pro-only. Overview explicitly displayed **“No backups”**; no restore capability was tested. No upgrade, MFA/rate configuration or CSP enforcement performed.
- Screenshots remain editor-local artifacts, no external uploads. No actual login/recovery, real cross-device or concurrent-browser verification, real email/password submissions, publication or deployed-header claim. Local/mock evidence above remains separate from the user's actual SQL/ACL/configuration observations. No inherited backend or ERP operations. This documentation-only follow-up did not rerun tests or change functional code/packages.