<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- For each new feature, finish its local repair cycle before starting another feature. Exercise the feature in the isolated preview, run the application and browser regression suites, type-check and build. Fix failures, rerun the affected checks and record the verified outcome in the development PDF.
- UI is Arabic RTL (`<html dir="rtl">`); use logical Tailwind utilities (`ms-`, `pe-`, `start-`, `end-`, `text-start`) instead of left/right.
- Money is integer piastres end-to-end; cost math lives in `src/lib/costing.ts` (unit-tested) and must mirror the database functions.
- Pages wrap their content in `AppShell` (`src/components/app/app-shell.tsx`) rather than a root layout, so auth pages can render without the sidebar.
- Business writes go through role-checked database RPCs, never direct table writes from the client; monetary data stays in separate finance tables.
- Price-list modules are lazy-loaded behind verified membership and effective financial-role gates; persist company-scoped overrides via a version-checked external RPC, separate from all inventory/business records.
- Current SQL tests use core + applied price-list reference + historical costing-standalone.sql + fictional-selling-prices.sql before the rollback suite; preserve already-applied bodies as history and use follow-ups for changes. Archived ERP SQL is never a dependency or applied by the agent.
- Detailed recipes use millionth-unit integer quantities and half-up per-line piastre rounding; the catalog is separate input-price data so legacy stock/value/history are untouched.
- Cost revisions are immutable; reads recalculate with current material prices without rewriting snapshots, and company locks serialize versioned writes with existing selling-price saves.
- Baseline price amounts live only in external SQL-authorized reads; browser price catalog contains names/images, never financial defaults; public illustrative demo values live separately and are never authenticated read fallbacks.
- Session identity transitions centrally cancel/clear caches and remount drafts; async auth responses must carry a generation guard to prevent stale identity restoration.
- Notification reads use per-company/user/effective-role query identities behind a lazy verified finance gate; only existing immutable events are notifications, with server-owned per-user cursors and snapshot-ID acknowledgements.
- New-password UI shares a validation helper for signup/recovery confirmations; login has no new-password minimum, because existing credentials must remain usable and provider policy is enforced separately.
- Password fields share a ref-forwarding visibility input with per-field remount state; toggles are non-submit buttons so visibility never triggers authentication.
- Material deletion uses a follow-up versioned RPC under the existing company lock and checks every historical revision; immutable events/cursors survive unreferenced deletion with nullable-name display fallbacks.
- Team RPCs serialize company before membership/invitation and preserve protected ownership; presence is server-owned and owner reads are lazy identity-scoped, to prevent tenant/role leaks.
- Foreground checks compare server revisions before refresh; unchanged checks preserve drafts, structured authorization/identity failures clear them, transient failures retain drafts with bounded visible retry, and stale generations never restore permissions.

- PDF analysis uses request-owned bounded abort stages (including PDF validation) and same-origin routes with externally verified bearer/finance membership before bytes or spending; disconnects must never start paid work. Timer races bound asynchronous waiting, not hard parser CPU/memory isolation.
- Custom piece keys are company-allocated under the costing lock; declared PDF costs and atomic idempotent import receipts remain separate from immutable detailed recipes.

- Import confirmations snapshot selected payload and prior versions before Save; background revisions invalidate unattempted review while ambiguous retries keep the identical attempted request.
- Unsaved financial drafts use the shared `unsaved-guard` (dialog + router/beforeunload blocker that never blocks once the session is not ready); cost status filters come only from `costing-status.ts` and PDF-declared totals never count as calculated.
- Dimension-to-quantity math lives in `wood-geometry.ts` (BigInt, single half-up rounding, no cross-unit conversion, no assumed board size).
- Projects save immutable revisions only after a server preview; saves send the captured fingerprint/expected version/request UUID, so repricing is always an explicit new revision and retries cannot duplicate.
- Leave guards block while writes are pending; same-route search changes are unblocked only where the dirty row stays visible; editors save against the version captured at draft creation.
- Supplier ledger is append-only (posting ordinal = account version, server-derived signs, reversal/adjustment instead of edits) so history and running balances are never rewritten.
- Finance access uses a provider-owned QueryClient-scoped monotonic generation: synchronous protected-query denials invalidate async actions; only a successful read started in the current generation authorizes that query, so recovery never revives old exports.
