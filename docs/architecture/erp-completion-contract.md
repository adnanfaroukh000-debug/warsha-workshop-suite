# Completion contract — 2026-11-14

ARCHIVED / SUPERSEDED: broad ERP is no longer in scope and was never applied externally. Do not follow the application order below. Current contract: `costing-standalone.md`; current candidate: `docs/db/costing-standalone.sql` only, above already-applied core + price schema.

## Ordered external SQL (NOT applied here)
Run/commit `erp-00-roles.sql` alone, then in order:
`erp-00a-auth-hardening.sql`, `erp-01-foundations.sql`, `erp-01b-stock-bridge.sql`, `erp-01c-fulfilment.sql`, `erp-02-rpcs.sql`, `erp-03-read-models.sql`, `erp-04-link-guards.sql`, `erp-05-price-security.sql`, `erp-06-coherent-operations.sql`, `erp-07-reconciliation.sql`, `erp-08-read-hardening.sql`.
Then rollback suites `erp-foundations.test.sql`, `erp-completion.test.sql`.
Do NOT reapply existing core/price-list SQL externally. Local bootstrap only loaded references. No business rows seeded. Helper replacements preserve signatures/ACL and owner preview and add current auth.users confirmation/non-anonymous/non-banned existence. Restrictive core SELECT policy includes own membership reads. No auth provider configuration modified.

## Public signatures
- Existing `erp_command(company uuid,operation text,payload jsonb,key uuid) → uuid`: customers/orders/quotes/PO/stages/payments; legacy qc/delivery command disabled in favor of cycles.
- `erp_execute(company uuid,operation text,p jsonb,k uuid) → uuid`:
  - lot_create: line_id, quantity, source_kind production/purchase/custom, source_id?, evidence, value_piastres for supplied/custom. Finance authorizes supplied/custom receipt, production requires completed matching work order; partial delivery uses separately created smaller lots.
  - lot_qc: lot_id, expected_cycle, result pass/rework/reject, reason.
  - rework_done: lot_id, expected_cycle, reason; increments cycle, returns pending QC.
  - lot_dispatch/lot_return: lot_id, expected_cycle; whole selected lot, exact replay key. Returns snapshot last dispatch cost and quarantine enrolled products; rework QC moves quarantined returns back to finished. Partition into lots for partial deliveries, never fractional stock integers.
  - positive_count: item_id, quantity (new total), expected_on_hand, unit_cost_piastres, reason; owner/accountant approved weighted receipt.
  - pick: reservation_id, quantity, reason; atomically spends remaining reservation from its precise location and debits base stock/value; diagnostic picked cost never added again to finished COGS.
  - offcut: item_id, quantity, name, dimensions (nonempty), reason; owner-only because existing issue/create functions restrict warehouse/finance differently. Creates dimensioned child raw material, moves exact parent value to child pool; no automatic area/board conversion.
  - commercial_change: order_id, expected_version, kind amendment/credit/refund, amount_piastres, reason; immutable accepted monetary change, original quote untouched. Credit bounded by current contract; refund bounded by receipts less prior refunds. Quantity/spec amendment requires a new linked order, not mutating original accepted lines.
  - supplier_settle: supplier_id, amount_piastres; finance-only settlement ledger.
  - transition: order_id, expected_version, status; accepted→working→ready→delivered or pre-work cancellation, ready/delivered requires all line lots.
  - close_order: order_id; delivered only, immutable reconciliation snapshot.
- `erp_reconcile(company uuid,order uuid) → jsonb`: adjusted contract, net receipts/balance, net COGS after returns, EXTRA: actual costs, gross profit strings. Work-order frozen COGS already contains labor/material/overhead; never sum diagnostic pick costs or old dispatch entries into it. Additional manual actual costs must start `EXTRA:`. Review/add further overhead only if not capitalized in inventory.
- `erp_supplier_due(company uuid,supplier uuid) → bigint`: received PO + subcontract value minus PO/supplier settlements, finance only. This endpoint is authoritative for supplier collections; original dashboard aggregate still only covers POs (frontend must use this endpoint for subcontract-inclusive totals).
- `list_price_list_prices(company uuid) → 26 rows`: authorized effective owner/accountant prices with version 0 defaults. Actual 26 baseline values now SQL-only, original names/images retained in app and source history. UI no longer falls back to embedded amounts. Until this file is applied externally, list reads show retry error rather than leak defaults.
- `mark_price_change_read(company uuid,event uuid) → void`: owner/accountant only, own read state, idempotent. Finance-only shared `price_change_events` feed records item name, previous/new piastres, increase/decrease, timestamp/version; same-price and failed stale saves emit no event. Existing version conflict prevents duplicate retry events. Recipient/channel preference still pending; no email/WhatsApp/external services or sending.

## Verification and release limits
PostgreSQL 17 local fresh UTF8 database: ordered package creates; both rollback suites pass including actual synthetic auth users (no helper mock) and zero/decimal, replay, reservations, weighted receipts, rework cycle, dispatch/return costs, offcut conservation, count, supplier liability, price events/read state, banned/unconfirmed/anonymous denial. No actual external schema applied, no real login/cross-device/concurrent browser test. Current live price list will need new authorized read RPC before it reads successfully.

These are minimal operational foundations, not a complete accounting standard: operational supplied/custom evidence is finance-approved reference, not file upload or supplier invoice integration; one material quantum is preserved for dimensioned child offcut (no physical unit conversion). Whole-lot rework/return supports partial order via smaller lots. Real two-session lock races, product return/quarantine pool attribution and dispatch-vs-old sale behavior require external rollback QA before exposing full UI. No production deployment.
