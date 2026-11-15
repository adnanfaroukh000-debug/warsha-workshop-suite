# Internal costing review — Cairo 2026-11-15

## Scope and execution boundary
Reviewed current internal costing only, from head `3a212c4`. No hosted database queries/writes, migrations, permanent accounts, real emails/password submissions, publishing/deployment, new packages or external screenshot uploads. The user's report of 19 tables, applied standalone/fictional follow-up and successful external rollback tests is accepted as user-provided evidence, not independently reverified here. Historical PDF prices and ERP proposals remain archived; no historical SQL bodies changed.

## Concrete findings and fixes
1. Root description/OG still described production and sales: corrected to internal material/expense costing and independent selling prices. All content routes have route-specific title, description, OG title/description, type and Twitter card through `pageHead`; no invented social image.
2. Demo search did not trim surrounding whitespace, had no reset control or explicit empty result: corrected. Original 26 names/images/order and fictional prices remain unchanged.
3. Successful selling/material/recipe RPCs were conflated with successful background refresh: confirmed with rejected-refetch regression tests. Confirmed writes now stop the old-version draft and report saved-but-refresh-failed separately. Material UI no longer falsely promises refreshed calculations. Late unmounted writes do not repopulate caches or announce success in the new identity.
4. Failed conflict refresh discarded material drafts or closed recipe details: refresh results are now checked. Failed reload retains edits and conflict state; recipe refresh errors are caught rather than unhandled.
5. Already-open recipe details remained saveable after backing reads failed: explicit data-unavailable gate blocks saves while preserving edits. Public read-only mode stays distinct.
6. Direct team/audit URLs initiated owner-only queries for non-owner effective roles: gated before mounting query-bearing content. Accountants, warehouse/factory and owner role-preview cannot mount forms or issue those queries. Database guards remain the true authorization boundary.
7. Rejected recovery initialization could escape as an unhandled promise: verifier now fails closed. Failed membership bootstrap was falsely shown as “awaiting invitation”; it now shows a redacted retry state. Initial/refresh session rejection also leaves a retryable state, preserving generation guards.

## Independently executed local checks
- Application regression suite: 87/87 tests passed on the final rerun, including the session/recovery rejection guards. Tests cover fixed-point quantities, half-up line rounding, bounds, missing versus explicit zero, override versions, foreign-company parsers, failed saves/readbacks, draft preservation, owner-only query denial, session stale bootstrap/logout, recovery, CSV and headers.
- Dependency audit: `bun audit`, 587 packages, no reported vulnerabilities; no package changes. This is a dependency advisory check, not proof of general security.
- Harness compilation: latest automatic result build OK; no manual build/typecheck command run.
- Source/import review: no actual service-role key literal or original selling defaults in current application imports. Original PDF amounts remain in historical SQL and test fixtures, which are not application imports. No compiled production-bundle artifact was available for an independent byte scan; no published-bundle claim.
- Current SQL contract read only: actor/membership/finance checks, company/member locks, optimistic versions, immutable recipe snapshots and events, explicit units and numeric rounding retained. SQL/ACL/live concurrency verification remains the user's independent external test; no SQL was rerun this turn.

## Browser checks — intercepted mock accounts only
Every backend-origin browser request was intercepted; no real backend/account operations occurred.
- Public homepage and demo at 1280×1800 and 390×844: internal metadata, no customer forms/checkout; 26 exact names and original image URLs, all images loaded, fictional selling values 762..1062 EGP, none zero by default. Whitespace search, stable filtered item, reset, explicit empty state and keyboard Escape/read-only details passed. No public financial RPCs, horizontal overflow or runtime errors.
- Owner simulated flow: create material at 125.50 EGP → recipe quantity 1.250001 plus labor 1.50 EGP → exact cost 15838 piastres → reload readback. Material update to 200 EGP yields current cost 25150 piastres while saved snapshot remains 15838. Referenced unit selector disabled. Selling zero override saves/reloads. Company switch shows its own baseline/26 missing costs and no old draft. Logout removes protected controls and goes to `/auth`.
- `/sales`, `/inventory`, `/production`, `/products` all redirect to `/price-list`; old form components remain inactive historical code. No customer/supplier/order route exists in current route tree; absent routes are not active workflows.
- Accountant sees selling edit controls; warehouse/factory and owner warehouse-preview cannot issue price RPCs. Direct team/audit pages denied to these non-owner effective roles before queries/forms.
- Version-conflict selling save blocked until refresh. Committed save followed by readback failure displayed an honest saved/reload warning and redacted backend text; no repeat-write control.
- Recovery no-session, malformed code and expired/error fragment show new-link guidance, not password fields. Local verifier tests cover rejected requests and mismatched identities. Real inbox recovery and recovery-only provenance are not proved; a valid authenticated session may update its own password.
- Preview response headers actually observed: nosniff, restrictive camera/microphone/geolocation permissions and CSP **Report-Only**. CSP allows inline SSR scripts/styles, HTTPS images/backend/editor connections and editor framing; it is not enforced, has no configured report collector, and is not an XSS barrier. No deployed header/settings claim.

## Material/arithmetic limits and remaining limits
- Money and total: integer piastres 0..10,000,000,000 (=100,000,000 EGP), max two EGP decimals. Zero is valid as an explicit save, not a missing recipe.
- Quantity: positive integer millionths 1..100,000,000,000 (=0.000001..100,000 units), max six decimals; max 100 material lines; no duplicates, negative/invalid quantities or implicit unit conversions.
- Units: piece, board, linear_m, m2, m3, kg, litre; immutable once referenced by any saved revision. Finishing/accessories already in material rows must not be entered again as expenses; labels guide this, with no semantic auto-deduplication.
- Costs derive only from supplied material/expense inputs. Current totals recalculate without rewriting saved evidence; no guessed margin, third profit KPI or fictitious real-company seeds.
- Real login, cross-device persistence, simultaneous browser sessions, live ACL, auth provider configuration, backups/PITR/restore, leaked-password protection, MFA and hosted/editor deployment behavior remain unverified. Price notifications remain internal events only; recipients/channels await user clarification.
- All changes are preview/code only; the published URL retains its last published version until separately approved publishing.