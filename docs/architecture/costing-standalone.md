# Internal costing contract — 2026-11-14

## Scope/status
**ALREADY APPLIED externally — DO NOT RERUN.** After automatic approval review initially rejected application, the user explicitly approved the concrete standalone migration. The user reports successful application of the exact `docs/db/costing-standalone.sql` from commit `0caa830` through external MCP as `standalone_piece_costing_and_verified_access` on 2026-11-14, followed by successful execution of the exact rollback-only test file against the actual external database. These external results are supplied by the user; this documentation-only turn performed no hosted database operations.

Actual external state independently verified by the user: 19 public tables, zero `erp_*` tables, original four roles, existing selling overrides preserved. Archived ERP files remain superseded and unapplied; do not apply them. Core/price/standalone SQL files are already-applied references, not migrations to rerun.

Two fields per original piece: editable **سعر البيع شامل الربح** and automatically computed **تكلفة القطعة بدون الربح**. Missing recipe is **لم تُحسب بعد**, while a deliberately saved all-zero recipe is numeric zero. No inferred margin, profit deduction, or third profit KPI. All 26 original names/images/order retained. SQL-only original selling baselines remain exactly: 22000,4500,55000,43000,37000,18000,28000,25500,2750,52000,55000,20000,12000,12000,17000,25000,8500,16000,7100,100000,0,0,4500,5500,20000,37000 EGP. Existing overrides are retained; the writer receives only the scoped membership lock/recheck, preserving signature and ACL. No override seeds.

## Applied reference and rollback verification
`docs/db/costing-standalone.sql` is the already-applied reference; only its status header changed in this completion, with the approved SQL body preserved byte-for-byte. Do not rerun it or apply canonical price/archived ERP files. The user executed the exact `docs/db/costing-standalone.test.sql` against the actual external database successfully: no SQL exceptions, all tests completed, all fixtures rolled back. No permanent synthetic users, companies or real business seeds were created.

User-reported independent checks:
- All three cost tables have RLS enabled; anon SELECT is false and authenticated INSERT is false. Authenticated access uses finance SELECT policies and role-checked write RPCs.
- Zero public-schema functions are executable by anon.
- Leftover synthetic users = 0; leftover synthetic companies = 0.
- Actual `cost_materials` = 0, `piece_cost_revisions` = 0, `cost_price_events` = 0; no fictitious material or recipe inputs seeded.
- All 26 source selling values match the PDF, including both zeros; existing overrides remain preserved.

## Real selling prices versus manufacturing cost
The protected `/price-list` view, after sign-in with owner/accountant membership, resolves exact PDF **selling** baselines through the authorized SQL RPC, using saved company overrides where present. Public `/demo` remains explicitly synthetic and must never expose actual PDF prices.

“Apply prices without profit” means calculate manufacturing cost independently from real materials, explicit quantities/units, labor and expenses; it does not authorize subtracting an assumed margin or copying selling prices into costs. With no real saved recipe inputs, the cost column remains **لم تُحسب بعد**. The first real piece recipe and material/expense data have been requested from the user and remain pending. No fake inputs are added to the company.

## API (public authenticated RPCs, financial effective roles)
- Existing `set_price_list_price(_company uuid,_item_key integer,_price bigint,_expected_version integer) → price_list_prices`: scoped CREATE OR REPLACE adds active membership FOR SHARE lock and role recheck, preserving existing signature/ACL. Version 0 absent override; exact match otherwise. New AFTER trigger records changes atomically.
- `list_price_list_prices(_company uuid) → SETOF price_list_prices`: all 26 ordered resolved selling prices; original SQL baseline or override; version 0 for absent override. No defaults sent after query failure.
- `list_cost_materials(_company uuid) → jsonb array`: `{company_id,id,name,unit,price_piastres,version,updated_at,updated_by,referenced}`. Referenced means any immutable historical recipe used it.
- `set_cost_material(_company uuid,_id uuid,_name text,_unit text,_price bigint,_expected_version integer) → jsonb material`: client creates UUID before first submission; absent version 0, exact update version required. Replays cannot duplicate creation: stale version conflicts. Unit cannot change once used by ANY historical recipe; no stock import, withdrawals or conversions.
- `list_piece_costs(_company uuid) → jsonb array`: latest revision per stable source `item_key` only. `{company_id,item_key,version,lines,expenses,snapshot_total_piastres,current_total_piastres,materials_changed,updated_at,updated_by}`. Lines are enriched with CURRENT material name/unit/price/version; prior frozen evidence remains in immutable `piece_cost_revisions` readable through finance RLS. Current-vs-saved visible in editor; flag tracks material evidence changes, even if totals happen to match.
- `set_piece_cost(_company uuid,_item_key integer,_expected_version integer,_lines jsonb,_expenses jsonb) → jsonb recipe`: line `{material_id uuid,material_version integer,unit text,quantity_micros bigint}`. Server validates same company, current version, exact explicit unit and no duplicate material; then freezes material evidence and computed cost in a NEW immutable revision. Empty lines are allowed for labor-only or explicitly zero cost. Max 100 lines.
- `list_cost_price_events(_company uuid) → jsonb array`: most recent 200 events `{id,company_id,kind: selling|material,entity_key,previous_piastres,new_piastres,direction: increase|decrease,created_at,actor_id}`. Initial material creation has no prior price so emits no change. Selling first override compares with SQL baseline. Same-price, failed saves and stale retries emit no duplicate. Immutable, shared finance-only internal record, NOT outbound notifications. Recipient/channel pending.

## Exact arithmetic
Money integer piastres inclusive 0..10,000,000,000. Quantity integer millionths 1..100,000,000,000 (= up to 100,000 units, six decimal places). Units `piece|board|linear_m|m2|m3|kg|litre` explicit and never converted. Per material: `round(quantity_micros * price_piastres / 1,000,000)` half-up to piastre using PostgreSQL numeric and client BigInt. Total = rounded lines + six per-piece integer expenses: labor, finishing, accessories, packing, transport, overhead. Total has same money limit. Explicit labels prevent finishing/accessories already in recipe from being entered again as expenses; no semantic auto-dedup guessing.

## Authorization/concurrency
| Effective role | Pieces/catalog/events | Team/audit |
|---|---|---|
| owner | read/write | existing owner-only |
| accountant | read/write | denied |
| warehouse / factory | denied | denied |
| anon/public/demo | real prices/costs denied | denied |
Owner preview uses effective role server-side. Confirmed existing nonanonymous, nonbanned, nondeleted auth.users + active membership required. Helpers retain ACL/signatures with CREATE OR REPLACE, empty search_path; new helpers private. Restrictive SELECT policies add actor checks to all 16 existing tables and active-company membership to company_members (closing own-row bypass); original tenant/owner policies retained. No enum/auth-provider changes.
Company row lock precedes active member FOR SHARE lock and final role recheck in all three writers; details/materials use strict optimistic versions and shared serialization, no stale material save. Cost revisions/events immutable and audited. Session company/identity/role transitions cancel/clear query cache and remount drafts; mounted async guards tested under StrictMode. Real simultaneous browser sessions remain untested, no exactly-once network delivery promise.

## Already-applied migration contents
- Three new finance-only tables: `cost_materials`, `piece_cost_revisions`, `cost_price_events`; immutable revision/event triggers and atomic price event triggers.
- Restrictive confirmed-actor SELECT policies on the existing 16 tables and active-membership SELECT policy on `company_members`; original tenant policies remain.
- No existing data deletion, stock writes, ERP dependencies or enum expansion. All 26 PDF selling values and existing overrides are preserved.
- The supplied `_costing_lock` terminator `end $;` is a syntax typo; the approved and applied file uses `end $$;`. Other supplied statements are preserved.

## Security advisor and limits
The user reviewed advisor entries for intended authenticated SECURITY DEFINER RPCs and their role guards. These entries are not a claim that every possible security issue is eliminated. Leaked-password protection remains disabled as reported; the dashboard setting was not independently verified in this turn. No MFA, backups/PITR or restore configuration was performed. No external user passwords or tokens were accessed. There is no guarantee of unhackability, and no new auth configuration was changed.

## Verification/results
- Full app suite: 74 tests passed (arithmetic, original names/zeros, role navigation, owner preview, selling saves/reloads/failure/conflict/company switch, recipe decimal/version failures/read-only demo, material immutable unit/zero save, session stale identity, recovery, CSV and headers).
- Standalone rollback SQL suite PASS locally against original core + canonical applied price only: decimal/zero/missing/snapshot vs recompute, price overrides, versions, units/links/limits, immutable revisions/events, same-price/failed/retry event behavior, cross-company and four-role/actor negative cases. This earlier local result is separate from the subsequently successful actual external rollback suite reported above.
- Previous implementation-turn checks: `bunx vitest run` exit 0, 74/74 tests; `bun audit` exit 0, no vulnerabilities (587 packages); local `psql -v ON_ERROR_STOP=1` canonical candidate apply in one transaction exit 0, standalone rollback suite exit 0. Only temporary local PostgreSQL was used.
- Requested `bunx tsc --noEmit` and `bun run build` were NOT executed: this environment prohibits manual project typechecks/builds (and tsc), because its harness performs them automatically. Latest harness result is build OK; this is not represented as manual command success.
- Fresh `bun audit`: no vulnerabilities (587 packages), targeted patched dev/tool dependencies/resolutions; full tests and preview checked after updates.
- Previous demo desktop 1280×1800 and mobile 390×844: visible DEMO warnings beside selling column and in details, 26/26 original images loaded, no overflow/runtime errors, read-only details; actual PDF values were not added to demo. Earlier mocked authorized checks (not rerun this documentation-only completion): original 26/26 images loaded, no page overflow; synthetic demo and mocked authorized material→recipe→selling save/reload read-back, accountant allowed/warehouse+factory denied, no runtime errors. Found and fixed StrictMode mounted-guard bug that left saves pending. This is MOCKED QA, not real login, external persistence, cross-device or concurrent sessions.
- Public homepage has no forms/customer order/checkout. Invalid reset route offers new-link request, no update form without verified session. Existing recovery verifier validates matching server user; it does not independently enforce recovery-only provenance (Supabase authenticated users may change their own password). Real inbox recovery remains unverified.
- Headers preserved: nosniff, referrer policy, disabled camera/mic/geolocation; CSP REPORT-ONLY allows editor framing and SSR inline scripts/styles. Not an enforced XSS barrier, not claimed deployed. Local preview served successfully; hosted editor/production header behavior not verified without publishing. Backups/PITR/restore/rate-limit/MFA remain operator configuration/unverified; no paid service or settings changed.
- This completion changed documentation only; no hosted DB operations, publish/deploy or external screenshot upload by the agent. Actual external migration and rollback verification were completed by the user as recorded above. Real-user login, cross-device persistence and two simultaneous browser sessions remain untested; external SQL success is not real-user E2E proof. No application tests/builds were rerun for this documentation-only change.
