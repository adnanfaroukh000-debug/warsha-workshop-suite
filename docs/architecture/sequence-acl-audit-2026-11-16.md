# Narrow identity-sequence least-privilege audit — Cairo 2026-11-16

## Supplied live evidence (root, not re-queried by builder)
- Exactly four public postgres-owned identity sequences: `audit_logs_id_seq`, `cost_price_events_id_seq`, `sales_sale_no_seq`, `work_orders_order_no_seq`.
- Each grants postgres, anon, authenticated and service_role `rwU` (SELECT, UPDATE, USAGE); no PUBLIC grant. anon/authenticated/service_role have no role memberships. Client table ACLs already forbid direct writes.
- Direct consumers `_audit`, `_costing_price_event`, `commit_pdf_price_import`, `create_work_order`, `record_sale` are postgres-owned SECURITY DEFINER. Seven invoker helpers do not consume these sequences.
- Finding: excessive sequence ACL, **not proof of an exposed REST exploit**. No exploit, data compromise, zero-warning or complete-security claim.

## Reviewable follow-up — NOT APPLIED by builder
- Root application reference: `docs/architecture/sequence-acl-hardening.sql`. It validates the four named postgres-owned identity objects, then revokes ALL sequence privileges from PUBLIC, anon and authenticated in one transaction. PUBLIC revocation is explicit defense in depth despite no current grant.
- No grant to postgres/service_role is removed or replaced. No sequence allocation/reset, ownership/default-ACL/table/function changes, historical migration edits, history edits or business data writes. Definer writers retain owner privileges; existing authorization guards remain authoritative.
- No broad `ALTER DEFAULT PRIVILEGES` is included. Future-sequence hardening is reasonable only after a separate review of object-creator roles and legitimate consumers; defaults affect future objects, not these four existing ACLs. That is outside this patch.
- **Pending:** root reviews/applies this follow-up to the actual dedicated external backend through its connector, then runs the verification below as postgres. Do not apply to the inherited Lovable database; do not reapply earlier migrations.

## Focused verification and limits
- `docs/architecture/sequence-acl-hardening.test.sql`: post-patch effective USAGE/SELECT/UPDATE false for anon/authenticated on all four exact objects; all three true for postgres/service_role; no PUBLIC ACL. Catalog inspection also verifies the exact four audited identity objects.
- Within a rollback transaction, a new collision-protected disposable schema contains identity tables, a guarded postgres-owned SECURITY DEFINER writer and definer audit trigger. Anonymous and missing-identity calls fail with SQLSTATE42501; direct anon/authenticated nextval/currval/setval/sequence SELECT and table INSERT fail. A synthetic authorized authenticated call creates exactly one row and one audit row as postgres despite caller sequence denial. service_role can still advance only the disposable sequences. Rollback removes all disposable objects.
- **Never nextval/setval on real sequences:** these changes do not roll back. The external-safe verification advances only newly created disposable sequences; existing sequence state is inspected only through catalogs.
- `docs/architecture/sequence-acl-hardening.local.test.sql`: LOCAL ONLY setup in an empty disposable PostgreSQL17 database, reproducing the supplied ACLs without production data. Applies this new reference twice to check idempotency, runs the verification, and compares exact retained ACL entries plus unrelated sequence/table/function/default ACLs and sequence attributes/state. Checks disposable rollback cleanup. This setup must never run on either hosted backend.
- Focused local SQL checks PASS; no full app/regression/gateway/SQL-chain repeat needed for a docs-only ACL reference. Actual application RPCs were not invoked: disposable definer behavior is mechanism-level evidence, not live business-save E2E. External post-application ACL/behavior remains pending root action.

## Source sync and publication
- Latest starting checkout: `9a3d446520428c2ce7872d1c303acbc3fb864eee` (root-applied PDF import documentation). This follow-up is saved as a normal commit; its final SHA is returned in chat. The platform handles subsequent GitHub sync; remote delivery is not independently verified here, and no fetch/push/history rewriting was performed.
- No hosted queries/SQL, inherited backend operations, real user data/sequence mutations, app behavior/UI changes, package upgrades, AI calls, uploads, privacy-setting changes or publication. Earlier PDF/test evidence and executable SQL bodies are unchanged.