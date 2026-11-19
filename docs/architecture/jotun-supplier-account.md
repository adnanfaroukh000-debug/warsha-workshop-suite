# Phase C — Jotun link + internal Jotun supplier account (PENDING ROOT REVIEW, NOT APPLIED)

Apply order on the external project only (root): Phase B `projects-cost-reports.sql` → this `jotun-supplier-account.sql`.
Verify with `projects-cost-reports.test.sql` then `jotun-supplier-account.test.sql` (rollback-only, synthetic fixtures). Never on the inherited backend.

## C1 material association
- `cost_materials.supplier_key` NULL | 'jotun' (legacy rows stay NULL). Metadata only — not evidence of a purchase or an official Jotun product.
- `set_cost_material` (6 args) is unchanged. New named wrapper `set_cost_material_supplier(...,_supplier)`: `_costing_lock` → calls the legacy writer once → sets supplier in the same transaction → returns the full row. Exactly one version step, even for link-only edits; no price event when the amount is unchanged.
- The app calls the wrapper only when the link changed; otherwise the legacy writer runs, which preserves the stored link (old clients keep links too).
- Project revisions already freeze `supplier_key` per revision; old revisions are never re-branded.

## C2 supplier account
- `supplier_accounts` (head: version, signed balance, opening date) + append-only `supplier_ledger_entries` (UUID ids, posting `ordinal` = account version, no sequences). RLS finance select; no client writes; immutable entries; account rows cannot be deleted.
- Sign: positive = «علينا لجوتن», negative = «رصيد لصالحنا لدى جوتن». Missing account ⇒ `initialized:false, balance:null`; explicit 0 opening is known.
- Opening: once, explicit direction/amount/date (opening balance as of start of that date; later entries must be dated on/after it and not after Cairo today). Re-initialization is rejected; correction path = `adjustment` entries (direction + required reason), themselves reversible. Opening itself is not reversible.
- Invoice (+, reference required), paid payment (−, overpayment ⇒ credit). Server derives signs. Optional same-company project link.
- Reversal: full opposite delta, required reason, once only, same tenant/account, reversal-of-reversal rejected, dated server Cairo today.
- Every write: `_costing_lock` first, exact expected version, actor+canonical-payload request UUID (exact replay returns receipt, other reuse ⇒ CONFLICT), entry + head update + one labelled audit atomically. Signed balance bounded to ±2^53−1; amounts ≤ 10^10 piastres. Running balance by ordinal, never by document date.
- Ledger never changes material prices or project costs and emits no price events/notifications. Owner activity allowlist adds `supplier.*_recorded`.

## Local verification (this sandbox)
Fresh PostgreSQL chain (harness + schema-draft + price-list + costing + fictional + notifications + deletion + team + PDF import + Phase B + Phase C): costing, notifications, deletion, team, PDF import, Projects and Jotun rollback suites PASS. App tests 272/272 PASS; harness build OK.

## Limits
- Not applied externally; real two-session contention is not proven by single-session rollback tests.
- Mocked browser QA for `/jotun-account` and Projects at desktop/390/320 was not run in this pass.
- Statement export includes only loaded entries and says so; print uses the browser dialog.

## Phase C final corrections (2026-11-19, local only — still PENDING root external activation)
- Jotun page: background read failure keeps forms/captured request mounted (exact retry, no new UUID); leave prompt during an unresolved/in-flight save allows «الرجوع لحسم الحفظ / إعادة المحاولة» but never discard/proceed; forms stay locked through post-success refetch, with a distinct «تم التسجيل لكن تعذّر تحديث الكشف» outcome; older-page loads are bound to head version/generation, aborted on change and validated (strictly descending ordinals, no duplicate IDs); mount tracking survives React StrictMode (also fixed in Projects and reports).
- SQL test additions: different authorized actor reusing a request UUID with identical payload → CONFLICT with no row/version/audit change; resulting signed balance edges ±9007199254740991 reachable exactly, one piastre beyond rejected atomically (invoice, payment, credit adjustment). Hashes are SHA-256 throughout; no MD5 remains in B or C.
- Fresh isolated chain (… → Phase B → Phase C) applied cleanly; all seven rollback suites PASS. App tests 293/293 PASS. Historical SQL under docs/db unchanged since 9c6a9f0.
- Limits: balance-edge test sets the account balance directly as postgres inside the rollback; no two-session concurrency proof; rollback suites consume audit/cost-event identity values; browser QA for these changed flows reused unit tests, not re-run in a browser.

## Aggregate money cap (2026-11-19, local only — PENDING root activation)
- Project totals and signed Jotun balances are capped at ±900000000000000 piastres (9 trillion EGP, 15 significant digits) in SQL CHECKs/private checks and frontend parsers (`src/lib/money.ts` `MAX_AGGREGATE_PIASTRES`). Per-entry/unit amount cap 10000000000 and quantity limits unchanged; legacy SQL and money writers unchanged.
- EGP display and .xlsx numeric cells convert from exact integer decimals (no p/100 float drift). Tests: values ending .01/.85/.90/.99 and the cap keep exact cents in display and in the workbook XML (no `<f>`, no external links); cap accepted/saved, cap+1 rejected with no new revision; ledger ±cap reachable, one piastre beyond rejected atomically.
- Fresh isolated chain B → C applied cleanly; Projects and Jotun rollback suites PASS (other suites not re-run: their SQL is unchanged). App tests 299/299 PASS.
- Denial-driven session re-check: only registered protected namespaces for the current company/user, only fetches started in the current identity, one automatic re-check per identity+membership revision; persistent denial shows an explicit retry banner (no loop).
