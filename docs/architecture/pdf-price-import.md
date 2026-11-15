# PDF price/cost import — preview implementation, external activation pending

## Contract and activation
- Review/apply only `docs/db/pdf-price-import.sql` on the dedicated external backend after review; do not reapply historical SQL. Rollback-only synthetic suite: `docs/db/pdf-price-import.test.sql`.
- No external SQL, storage, member or business writes were performed by the agent. No publication. Managed gateway credential is server-only; no credential appears in the repo/browser.
- Shared importer on the piece table and price-change history is verified effective owner/accountant only. External getUser + side-effect-free role RPC precedes body parsing/model spending; commit rechecks under company/membership locks.
- PDF: 8 MiB, 20 pages, 150 rows; MIME/signature/structure/encryption checks. Strict Responses schema, original numeric strings, nullable missing fields and explicit zeros. Arabic/Persian digits and Arabic decimal/grouping supported. No swaps, inferred margins, invented expenses, or HTML execution. Ambiguities require explicit correction.
- User confirms target/name and actual previous/new prices. Custom keys >26 allocated under the company lock; original metadata and baseline unchanged except individually selected price overrides. Detailed recipes are not overwritten; imported totals have separate source/difference displays.
- Immutable source batches bind actor/company/request/hash/filename/payload; same retry returns receipt, changed payload conflicts; all selected rows commit atomically. Changed declared costs are `reported_cost`, not selling/material. Unknown first values are not increase-from-zero; unchanged values skip price/cost revisions and events.
- Rate admission stores metadata only: 2 analyses/user/minute, 6/user/hour, 30/company/day. No original PDF retained. Credits/policy/denial pause is durable; owner must review settings and explicitly resume. No automatic retry or model substitution. No artificial generation deadline; upstream cancellation is explicit and output budget 12000.

## Verification
- 200 tests across 29 files PASS: original regressions plus Arabic money/zero/missing/unsafe values, strict extraction, CSRF, PDF limits, role gates and review/cancel/explicit confirmation.
- Local isolated PostgreSQL fresh chain core → prices → costing → fictional → notifications → deletion → team → PDF PASS. PDF/costing/notifications/deletion/team rollback suites PASS. Synthetic users/companies only; no inherited or external database access.
- Actual managed gateway `openai/gpt-6-astra` Responses extraction from synthetic one-page PDF succeeded: QA New Shelf, explicit cost 12550 piastres, selling 21000, EGP, source page1. Tested again after provider-boundary changes. This is real model evidence, not real-company import E2E.
- Playwright intercepted external auth/RPC and AI route: owner/accountant both entrypoints, analyze/cancel/no-write and confirm/readback; factory/warehouse denial; desktop1280×1800 and mobile390×844 PASS, no page errors. Screenshots local only. Initial mobile table clipping was fixed with stacked rows; StrictMode mounted-state reset fixed stalled results. Dependency audit clean600 packages.
- Harness typecheck error on SDK PromiseLike rejection was fixed with Promise.resolve; final harness log checked separately.

## Remaining limits
- External follow-up SQL is NOT applied. Therefore live external authorization/admission/import remains unavailable until root activation; no claim of deployed feature or real-user/cross-device/two-session concurrency QA.
- Scanned PDF support uses model vision through PDF input; no independent scanned/OCR fixture was verified. Unreadable/blank PDFs fail honestly, no text-only fallback is called AI.
- Gateway test bypassed real external membership only in the temporary synthetic helper. Browser flows used interception; no actual credentials or PDFs.
- Cancellation/refusal/deny handling is implemented without retries; exhaustive split-frame/cancellation/network-timeout fixtures and live quota-denial scenarios were not all exercised. No guarantee against malicious prompts beyond strict data validation and no tools.
