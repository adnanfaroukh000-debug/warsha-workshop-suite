# Material deletion and password visibility — 2026-11-15

## Status and scope
- Preview only; no publication, hosted queries/writes, provider changes, real credentials, permanent fixtures or external screenshot uploads.
- `docs/db/material-deletion.sql` is **PENDING user inspection/application**. `docs/db/material-deletion.test.sql` is its rollback-only review suite. The agent has not applied either externally.
- Existing fictional selling values, calculation rules, immutable cost revisions, price events and notification cursors remain unchanged. No deletion notification is generated.

## Deletion contract
- Verified effective owner/accountant sees an explicit Arabic delete action. Confirmation names the exact selected material, provides cancel/delete and blocks duplicate requests while pending.
- Selected saved-material editing also shows «مسح الخامة» alongside «حفظ الخامة». It captures the saved catalog ID/version/name, not the edited unsaved name; cancel retains edits, confirmed deletion closes only the deleted material's draft. No unselected/global action or new-draft deletion exists. Identity transitions cancel the confirmation; existing route identity keys remount drafts.
- Referenced rows are disabled with an explanation. Server enforcement inspects **every historical revision**, not merely the latest recipe.
- `delete_cost_material(company,id,expected_version)` derives the actor from `auth.uid()`, uses existing `_costing_lock` actor/member/role rechecks, locks the company-scoped material row, checks version/reference history, deletes only an unreferenced input and returns exact company/id/deleted acknowledgement. Authenticated clients still have no direct DELETE grant; anon/PUBLIC cannot execute the RPC.
- Confirmed deletion removes only the selected cached row, closes the dialog and refreshes same-company costing/notification queries. Unrelated new-material drafts remain; even a manual refresh preserves an unsaved new-material form. Committed deletion with failed refresh is reported separately and cannot be repeated from the closed dialog. Stale, referenced, missing or uncertain acknowledgements require closing and refreshing; no blind automatic retry.
- Existing events retain IDs and values. Notification nullable material names display «خامة محذوفة»; history uses the company-scoped current catalog for names, showing the same fallback only after successful catalog loading. Failed catalog reads display an unavailable name rather than falsely claiming deletion.
- Recipe saves and material setters share the same company lock: recipe-first prevents deletion; delete-first makes an absent material invalid for a subsequent recipe. No tombstone/archive table or cascade.

## Password controls
- Reusable ref-forwarding Input wrapper defaults to password; each field has independent state, contextual Arabic eye labels, aria-pressed/controls and a non-submit Button. Values, autocomplete, required/minLength, direction and refs are preserved; busy fields/toggles are disabled.
- Mode remount resets visibility. Signup/recovery still require twelve characters and matching confirmation; login retains no new-password minimum. Visibility is local UI state, never persisted or transmitted. Client validation remains UX, not provider security.

## Local evidence and limits
- 146 tests PASS across 23 files after the selected-material clarification: existing regression suite plus exact delete acknowledgement, safe referenced errors, owner/accountant/forbidden gates, selected saved name/ID/version, identity cancellation, cancel/conflict/pending/committed-refresh failure/draft preservation and independent password/confirmation/mode/remount/busy/value/non-submit/ref attributes.
- Fresh **local PostgreSQL 17.11** chain: core → applied price-list reference → historical costing → fictional baseline → notifications → pending deletion. Deletion, notification and existing costing rollback suites all PASS; fixtures rolled back. Historical guard, ACL/roles/actor states, foreign/stale/missing IDs, new-UUID re-add, events/cursors/snapshots preserved and both serialized race order outcomes covered.
- SQL race tests verify the shared-lock contract and sequential outcomes; they are not a claim of hosted concurrent-session testing.
- Fresh Playwright contexts with intercepted external requests at 1280×1800 and 390×844: login/signup eye + keyboard activation/mode reset, recovery independent eyes, mock owner deletion cancel/conflict/success with unsaved draft retained, warehouse/factory denial; no auth write requests, page errors or overflow. Screenshots inspected locally after transitions completed; none uploaded externally.
- `bun audit`: no vulnerabilities found, 587 packages; no added dependencies. Harness build/typecheck OK; `git diff --check` clean.
- Hosted deletion and real login/recovery/multi-device/concurrent flows remain unverified. Deletion cannot work against the external database until the user applies the pending follow-up. Prior externally reported notification/auth security limitations remain unchanged.