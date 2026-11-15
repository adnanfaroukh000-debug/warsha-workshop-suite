# Authentication policy evidence — 2026-11-15 Cairo

## Independently observed by the user, not by this agent
The user inspected the real external project's visible provider UI: Confirm email ON, anonymous sign-ins OFF, secure email change ON. Minimum password length was 6; the user saved **12**, reopened the page and verified 12 with a success toast. No actual password was entered or changed. The agent did not call any hosted database/auth configuration tool.

Leaked-password protection is OFF and explicitly Pro-only; the user verified the organization is on the free plan. No upgrade is requested or performed. Captcha is OFF. No backup was shown in the overview; this does not establish absence of backups. Restore, MFA, rate controls and enforced CSP are not verified or configured. Existing app CSP remains report-only, not blocking/enforced. No unhackability guarantee.

## UI alignment (not a security boundary)
`src/lib/password-policy.ts` is a shared **client UX constant/helper**, not a live read of provider configuration and not server security enforcement. Signup and recovery/new-password fields and confirmation require 12 characters; handlers independently reject too-short or mismatched input before invoking the auth API. Password strings are not trimmed or transformed. Login remains required but has **no new-password minimum** so existing shorter credentials can be submitted to the provider for authentication. Changing screens clears typed passwords and validation; pending submissions disable mode switches. Recovery still requires verified recovery initialization.

Provider policy enforcement remains external and separate. Tests use synthetic strings and mocked auth APIs only; no email delivery, real password submission/change, real login or provider-error acceptance claim.

Checks: full regression suite **124 passed in 20 files**, dependency audit clean across 587 packages, harness build/typecheck OK. Browser inspected signup fields/confirmation at desktop 1280×1800 and 390×844, login lacks new minimum, no-session recovery hides form, synthetic notification bell retained. No auth/data POST requests; no page errors or horizontal overflow. Mobile mode labels wrap within buttons instead of clipping.

## Notifications retained
Notification implementation commit `c45aa403c85a4ab3503969f2ed8be063d3082402` is preserved. `docs/db/price-notifications.sql` remains **PENDING**, not applied by the agent: `(company_id,id desc)` index, STABLE feed for consistent statement snapshot of rows/count/cursor, exact same-company nonzero event existence, company/membership locks, monotonic read cursor, independent owner/accountant state, bigint-safe strings/range. Its rollback test covers foreign/future/maximum IDs, stale marks/late events, own reads, non-events and forbidden roles. No additional hosted SQL operation is needed in this UI follow-up.