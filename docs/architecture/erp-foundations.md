# ERP foundations — external review contract (2026-11-14)

ARCHIVED / SUPERSEDED by the internal costing scope. None of the erp-00..08 package was applied externally. Do not apply this proposal or implement its UI. Use `costing-standalone.md` and the two standalone SQL files instead. Historical content below is retained for reference only.

## Status and application order
SQL-only candidate, locally validated against `schema-draft.sql`, NOT live-catalog verified or externally applied. Current editable list and all application code are unchanged. This is a review package, not a claim of complete production ERP. Do not apply the already-applied price-list files again.

1. `docs/db/erp-00-roles.sql` — separate transaction and COMMIT (enum requirement).
2. `erp-01-foundations.sql` — new tables/verified membership helper.
3. `erp-01b-stock-bridge.sql` — synchronization triggers and immutable snapshots.
4. `erp-01c-fulfilment.sql` — QC and partial delivery helpers.
5. `erp-02-rpcs.sql` — role-checked commands.
6. `erp-03-read-models.sql` — permission-scoped dashboard/financial read RPCs.
7. `erp-04-link-guards.sql` — old-to-new tenant guards.
8. `erp-foundations.test.sql` — transaction ends ROLLBACK; no auth.users inserts. It temporarily mocks ONLY the NEW verified-member helper and restores it on rollback; real verified-email enforcement is NOT tested by this mock.

Apply all reviewed files before exposing any UI. No business seeds. Fresh new object names deliberately fail on a second application. Test failures must abort the transaction; never commit the fixtures. Existing receive/start/complete/sale/price-list helpers and grants are untouched. New stock triggers are the sole scoped change to old tables: they protect reservations and update the same allocation projection for legacy RPCs atomically.

## Quantities / single stock authority
`raw_materials.stock_qty` and `products.finished_qty` remain the authoritative integer quantities and existing finance pools remain authoritative values. Location balances are a partition of these quantities, NOT additional inventory. Always compare `sum(location.on_hand) = base stock`; do not sum the two systems. A stock item's immutable `quantum` expresses the display quantity of one existing integer (e.g. 100 × 0.01 kg = 1 kg). No fake conversion between board/m²/m³.

Existing stocked/used materials may enroll only with quantum 1. An empty, unused NEW material can be explicitly denominated as e.g. `0.01 kg`; every recipe, PO cost, receiving quantity and legacy RPC then uses quanta. Product units remain whole pieces. Changing a quantum later is forbidden by lack of write API. Dimensions are bounded JSON metadata; they NEVER perform automatic conversions. Raw stock can move into WIP/quarantine/offcut locations without changing total or finance value. Offcut location alone is NOT sufficient to create a dimensioned child: see required follow-up below.

Bridge locks base stock then allocation rows. Legacy issue/create-work-order/sale cannot spend reserved/quarantined/offcut quantities: failure rolls back quantities AND costs. Release reservations before legitimate production consumption. Receipts still call existing `receive_material` inside the idempotent ERP transaction. Purchasing cannot invoke finance receiving: accountant approves the receipt; warehouse sees quantity-only receipt evidence. This preserves existing finance boundary rather than impersonating owner.

## Role matrix (effective server role, including owner preview)
| Role | Orders/operations | Quotes | PO prices | Cost/profit/payments | Writes |
|---|---|---|---|---|---|
| owner | all | yes | yes | yes | all; invitations remain existing owner-only |
| accountant | all | yes | yes | yes | commercial, receive, payments/cost; not factory stage/role admin |
| sales | orders/customer | yes | no | no | customers/orders/quotes/accept |
| technical | orders/stages | no | no | no | stages/progress |
| purchasing | orders/PO/subcontract | no | yes | no | suppliers/PO/tasks/subcontract receipts |
| warehouse | quantities/PO/stages | no | no | no | location/reserve/release/transfer/issue/count |
| factory | orders/stages/stock | no | no | no | stages/progress; existing work orders |
| quality | orders/stages/QC | no | no | no | QC |
| delivery | orders/stages/QC/delivery | no | no | no | dispatch/install/return/confirm |

All active verified members can read stock quantities. Existing list overrides remain owner/accountant ONLY. Sales quote generation reads list price inside the server and returns a quote ID; sales does not get the editable price-list table. New monetary tables separately gate quote, purchasing and finance domains. `erp_commands` payload replay log is owner-only because it can contain prices. New RPC audit emits IDs/key, not financial payload to operations. Old owner-only audit remains unchanged.

## Explicit API
Public signatures:
- `erp_command(_company uuid, _operation text, _payload jsonb, _key uuid) → uuid`
- `erp_dashboard(_company uuid) → jsonb`
- `erp_order_financials(_company uuid, _order uuid) → jsonb` (owner/accountant)
- RLS SELECT from permitted `erp_*` tables, always filter `company_id` and paginate.

Every write uses `_key` UUID; exact operation/payload replay returns original ID, different replay yields `CONFLICT`. Locks company then membership, then affected rows; role rechecked after company lock. No direct browser insert/update/delete. Request JSON max 64 KiB; quotes max 500 lines. Money inputs integer piastres 0..10¹⁰; quantities 1..10⁶ quanta; prices per display unit for quote but per stock quantum for PO. Quote total uses server `round(price × quanta × quantum)` once per line. SQL rounding is half-away-from-zero (nonnegative values); frontend must mirror it, not float-multiply. Returned totals/aggregates should be converted to decimal strings then strict safe-number parsed (reject unsafe, never cast silently).

Required payload fields (`?` nullable/optional; IDs UUID, quantity fields integer):
| Operation | Fields |
|---|---|
| customer, supplier | name, contact?, notes? |
| order | customer_id, due_date, site?, notes? |
| line | order_id, source_key?, product_id?, name, quantity_quanta, quantum (decimal string), unit, kind, dimensions?, specification?, drawing_ref? |
| quote | order_id, lines:[{line_id,expected_source_version (source item),unit_price_piastres (custom item)}] |
| accept_quote | quote_id, expected_order_version |
| purchase_order | supplier_id, order_id?, due_date, notes? |
| purchase_line | purchase_order_id, material_id, quantity_quanta, unit_cost_piastres |
| purchase_receipt | line_id, quantity_quanta |
| location | name, kind |
| stock_enroll | material_id XOR product_id, location_id, quantum, unit, dimensions? |
| reserve | order_id, balance_id, quantity_quanta |
| release | reservation_id, quantity_quanta |
| transfer | item_id, from_location, to_location, quantity_quanta, reason |
| stock_issue | item_id, quantity_quanta, reason |
| stock_count | item_id, counted_quanta, reason (negative adjustment only) |
| stage | line_id, work_order_id?, stage, assignee?, planned |
| stage_progress | stage_id, completed_delta, scrap_delta, block_reason? |
| subcontract | order_id, supplier_id, stage_id?, planned, due_date, unit_cost_piastres |
| subcontract_receipt | task_id, quantity_quanta |
| qc | line_id, result, quantity_quanta, reason |
| delivery | line_id, kind, quantity_quanta |
| confirm_delivery | delivery_id, confirmation_ref |
| cost | order_id, category, basis, amount_piastres, reference |
| payment | order_id XOR purchase_order_id, direction, amount_piastres, paid_date, reference |

Frontend types: `UUID=string`, `MoneyPiastres=validated safe integer`, `Quanta=validated positive integer`, `DecimalQuantum=validated decimal string`, `ERPAppRole=existing four | sales | technical | purchasing | quality | delivery`. Use discriminated operation payloads, no arbitrary operation inferred from UI role. Nulls must be explicit for nullable UUIDs. Expose `P0001` HINT codes via friendly mapped errors: FORBIDDEN, NOT_AUTHENTICATED, CONFLICT, INVALID_INPUT, INVALID_STATE, INSUFFICIENT_STOCK, IMMUTABLE. Other DB messages must be redacted.

Dashboard payload: overdue_orders, shortages always; blocked_stages + stage_load only operational roles in SQL; collections_due_piastres/supplier_due_piastres only owner/accountant. Supplier due currently RECEIVED PO value minus payments, not full open commitment. Financial order result accepted_total_piastres/received_piastres and category/basis costs; UI derives balance and separately labeled estimated margin, never calls it realized/net profit. Existing sales stay immutable and are never regenerated.

## Required completion gates / unknowns (not quietly omitted)
These are STILL IN SCOPE but not safely complete in this candidate; do not build a full UI or claim complete foundations until resolved:
- Actual external helper bodies/catalog/grants (reference draft is not authoritative). Verify `_require_role`/`has_company_role`/preview/verified semantics and existing receive/production rounding/overflow. Existing core helpers appear to enforce active membership but not confirmed user on every read; bootstrap alone is not sufficient. A scoped hardening migration needs live definitions before replacement.
- Quality rework cycles need dedicated lot/cycle identity; current rework events do not increment tested total and cannot prove each retry corresponds to completed rework. Reject/pass totals bounded, but repeated rework not fully modeled. Return→quarantine→rework→re-QC→redelivery with frozen returned cost requires lot ledger, not automatic restock. Current return is an operational event only, never re-ready.
- Dimensioned reusable offcut child records and cost allocation, explicit positive count adjustments with finance approval, partial reservation consumption tied to actual order issue (currently release+legacy consumption), and order-specific picking locations require additional atomic RPCs.
- Custom/supply ready quantities need purchased/received finished lot evidence; current QC uses packing completion. Full ordered stage dependency/rework/scrap conservation and generic lifecycle/status transitions are not implemented (stage totals bounded, stage name unique per line by RPC).
- ERP product dispatch debits existing finished stock/value and snapshots consumption cost, but must add immutable quantity movement with a reviewed new movement_kind or separate linked ledger; existing historical sales are not changed. Do not expose dispatch UI until this is reviewed.
- Automatic reconciliation of work-order frozen cost vs additional material/labor/machine/pack/transport/installation costs must avoid double-counting finished-product COGS. Current manual entries are immutable but not a complete cost-close system. Supplier liability for subcontract receipts is not yet in supplier due read model.
- Commercial amendment after acceptance: revisions exist before acceptance; a change-order/cancel/credit/deposit refund workflow with new immutable acceptance is needed after acceptance. Do not rewrite accepted headers.
- Confirmed identity rollback tests use a transaction-only verification helper mock because no auth.users fixtures were authorized. Real verified/unverified accounts and two concurrent sessions must be checked by the user externally.

## Next UI contract / release gate
Only after external review, completion of above SQL gaps and user-reported apply/tests: add routes for customers/orders/quotes/purchasing/locations/stages/QC/delivery/collections, effective-role UI gates, company+user+effective-role query keys, cancel/remove cache centrally on logout/company/role change, draft isolation and strict money/quantum parsing. Preserve existing price list and /demo fictitious/read-only; do not seed real companies. Test confirmed login, denial roles, cross-company links, rollback/retry, two-session races, 390px, preview iframe/auth CSP. Publishing stays separately authorized.
