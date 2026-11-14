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
- UI is Arabic RTL (`<html dir="rtl">`); use logical Tailwind utilities (`ms-`, `pe-`, `start-`, `end-`, `text-start`) instead of left/right.
- Money is integer piastres end-to-end; cost math lives in `src/lib/costing.ts` (unit-tested) and must mirror the database functions.
- Pages wrap their content in `AppShell` (`src/components/app/app-shell.tsx`) rather than a root layout, so auth pages can render without the sidebar.
- Business writes go through role-checked database RPCs, never direct table writes from the client; monetary data stays in separate finance tables.
- Price-list modules are lazy-loaded behind verified membership and effective financial-role gates; persist company-scoped overrides via a version-checked external RPC, separate from all inventory/business records.
- ERP SQL belongs in ordered external reference files under docs/db; never apply it to the inherited backend, and keep live core-definition compatibility an explicit review gate.
- ERP locations partition legacy stock integers using an explicit immutable per-item quantum; never add location totals to legacy totals or rescale historical quantities/value snapshots.
- Baseline price amounts live only in external SQL-authorized reads; browser price catalog contains names/images, never financial defaults.
- Session identity transitions centrally cancel/clear caches and remount drafts; async auth responses must carry a generation guard to prevent stale identity restoration.
