# Owner team management and approximate activity

## Status — PENDING external review/application
- Preview implementation only. `docs/db/team-management-activity.sql` is an additive reviewable follow-up, NOT APPLIED by the agent. Root applies it after review. No inherited backend operations or changes to historical SQL/migrations.
- `docs/db/team-management-activity.test.sql` is transactional, synthetic and rollback-only. Chain: original core, applied price-list, costing, fictional prices, notifications, deletion, then this follow-up. Archived ERP is never a dependency.
- Existing user-reported owner login is not a team/presence/revocation test. No real invitation, employee/member change, credentials, outbound message, deletion of `jrhj`, deployment or screenshot upload.

## Contract
- Effective, confirmed active owner only manages team; `companies.owner_user_id` and owner role are protected. Employees cannot become owner. Legacy RPC signatures are replaced securely, not left as bypasses; UI wrappers additionally compare exact `updated_at` server revisions.
- Company lock precedes membership/invitation locks, compatible with `_costing_lock`. Actor checks precede and follow locking. Revocation retains accounts, other-company memberships and immutable history; it atomically revokes pending invitations for that email. Intentional fresh invitations can reactivate inactive workers; stale/revoked invitations cannot. Invitation acceptance rechecks verified actor, invitation and effective confirmed inviter authority after lock. Initial configured owner bootstrap remains intact.
- Presence stores only company/user/server last-seen timestamp. Composite FK/PK and company/recent index; authenticated SELECT owner-only RLS, no direct CUD or anon access. Heartbeat derives UID and `clock_timestamp()` after acquiring lock, throttles server updates to 40 seconds; client requests no more than once per 45 seconds while visible/focused. Two-minute online window is approximate, not attendance or attention tracking; no mouse, typing or location data.
- Latest action uses actual immutable audit entries, scoped to company/actor and genuine current costing/team actions. Current material save/delete, selling save and recipe save already audit, so no duplicate hooks or fake backfill. No full inputs/passwords/tokens in new records. Deleted unnamed materials retain honest generic labels rather than invented historical names. Piece names resolve from unchanged catalog, not financial defaults.
- All new SECURITY DEFINER functions use empty search path and explicit ACL; private helper revoked. Intentional privileged/service-role operations must not bypass protected ownership/serialization contracts.

## Client safety
- Owner team implementation lazy-loads only for verified ready owner with company/user; query identities include company/user/effective role. Keyed remount and stale callback guard prevent tenant leakage.
- Named revoke confirmation, busy/cancel handling, intentional new invitation, active/inactive/pending states, explicit no-auto-email explanation and registration-link copy. Replacement is revoke-then-invite, not an account/password operation.
- Confirmed write and failed readback are reported separately; old erroneous list is not shown as confirmed. Failed mutation remains retryable. On unmount, late responses cannot refetch/update the new tenant.
- Heartbeat compares real role, effective role and exact membership revision before session refresh. Unchanged heartbeats preserve drafts/cache. Real permission changes refresh through the existing generation-safe clearing boundary. Hidden tabs do not heartbeat; foreground/network/forbidden failure closes private data. Focus within the throttle interval does not duplicate requests. This is bounded foreground revalidation, not instantaneous/background/offline revocation.
- Before SQL application, missing heartbeat RPC (`PGRST202` only) uses existing verified self membership SELECT as a read-only revalidation fallback, never synthetic presence or invitation-accepting bootstrap. Team RPC missing/error is shown with retry and cannot enable invite mutation. No claim presence works externally before application.
- Warehouse/factory have a narrow account landing without finance queries, team reads or reactivated ERP transactions. Verified actual owner can exit role preview.

## Local evidence — 2026-11-15
- 165 app tests / 25 files PASS: named revoke/cancel, conflict, committed-write/readback failure, deliberate re-invitation, stale callbacks; two-minute bounds; query identity isolation; owner/unverified gates; pending-RPC read-only fallback and blocked invitations; unchanged draft/cache preservation, role transition clearing, hidden/focus behavior, forbidden failure and late sign-out response; all existing costing/deletion/password/notification regressions.
- Fresh isolated PostgreSQL 17 review chain and team rollback suite PASS; existing costing, notification and deletion rollback suites PASS. Fixtures roll back; no external SQL executed. Team suite covers tenant/owner protection, legacy and guarded RPCs, unverified/banned/anonymous/inactive denial, stale/revoked/fresh invitations, true server timestamps/throttle, presence privacy/ACL, no heartbeat audit, genuine business action and other-company/account preservation. Serialized revoke-before-write denial is tested; true two-session contention is not established by rollback tests alone.
- Playwright intercepted synthetic owner/accountant/factory/warehouse, 1280×1800 and 390×844: named cancel then revoke, deliberate re-invite, employee landing and denied owner reads PASS; no page errors or horizontal overflow. Screenshots remain local. No real-auth/live-company or multi-device/concurrent browser evidence.
- Dependency audit clean (587 packages); automatic project harness build/typecheck OK. No manual build/typecheck commands, new dependencies or publication.

## External limits
Migration is pending. Actual RLS/ACL/catalog compatibility and real invitation acceptance/presence/role-transition synchronization require root review/application and subsequent authorized QA. Existing security-advisor warnings, free-plan/no-backup and leaked-password limits are unchanged; this feature does not claim to resolve them.

## Changed files
- `AGENTS.md`, `roadmap.md`, this architecture document
- `docs/db/team-management-activity.sql`, `docs/db/team-management-activity.test.sql`
- `src/components/team/owner-team.tsx`, `src/components/team/owner-team.test.tsx`
- `src/lib/team-activity.ts`, `src/lib/team-activity.test.ts`, `src/lib/session.tsx`, `src/lib/session.test.tsx`, `src/lib/safe-errors.ts`, `src/lib/warsha-types.ts`
- `src/routes/_authenticated/team.tsx`, `src/routes/_authenticated/overview.tsx`, `src/routes/_authenticated/audit.tsx`, `src/routes/_authenticated/owner-pages.test.tsx`