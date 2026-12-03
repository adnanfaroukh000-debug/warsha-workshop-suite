# مكتبي (Maktabi)

Arabic RTL internal company costing tool: the original 26 pieces show editable selling price including profit and detailed calculated manufacturing cost excluding profit. No storefront, checkout, customer orders, or profit/margin KPI. Legacy inventory/production/sales records are preserved; their old routes redirect to costing.

Built with TanStack Start (React 19), Tailwind CSS v4, and a dedicated external Supabase project as the backend.

## Backend

The app's data lives in a **dedicated external Supabase project** owned by the user's organization. The app connects with the publishable, browser-safe key only (`src/integrations/external/client.ts`) — all authorization is enforced server-side:

- Every table has RLS enabled; anonymous callers can read nothing and execute nothing.
- Clients get `SELECT` only. **All business writes go through role-checked `SECURITY DEFINER` RPCs** (fixed `search_path`, row locks, idempotency keys).
- Monetary data lives in separate `*_finance` / `*_costs` / `sales` tables readable only by owner + accountant.
- Sales, stock movements, movement costs, work-order costs and the audit log are immutable (trigger-guarded).

The generated inherited client under `src/integrations/supabase/` is intentionally left untouched and is **not** used by business pages. Native linkage of the external project in the Lovable editor is pending; the app does not depend on it.

Schema changes are applied directly on the external project by its owner (the core schema is already applied and reviewed).

**ALREADY APPLIED by the user, DO NOT RERUN:** `docs/db/costing-standalone.sql` (2026-11-14) and `docs/db/fictional-selling-prices.sql` (Cairo 2026-11-15). The follow-up supersedes only the historical PDF selling baseline with illustrative prices 762..1062 EGP, increasing by 12 in original source order. Tables/details/overview label «أسعار بيع خيالية للتجربة — غير معتمدة». Overrides are preserved; manufacturing cost remains «لم تُحسب بعد» until supplied details, never inferred from selling price. Local fresh test order: core + canonical price reference + standalone + fictional follow-up, then `costing-standalone.test.sql` (rollback only). Never apply archived `erp-00..08`. API/security/QA contract: `docs/architecture/costing-standalone.md`.

## Roles

| الدور | الصلاحيات |
|---|---|
| المالك (owner) | الأسعار والتكلفة والخامات وسجل الأسعار + الفريق والتدقيق وتجربة الصلاحيات |
| محاسب (accountant) | الأسعار والتكلفة ودليل تكلفة الخامات وسجل الأسعار؛ لا إدارة الفريق |
| أمين مخزن (warehouse) | عضوية محفوظة؛ صفحات التكلفة والأسعار محجوبة |
| مدير إنتاج (factory) | عضوية محفوظة؛ صفحات التكلفة والأسعار محجوبة |

صلاحيات البيانات القديمة محفوظة؛ لم تُنشأ أدوار ERP. العضوية بالدعوة عبر البريد فقط؛ البريد المالك المهيأ في `app_config` هو الوحيد الذي يُنشئ شركة تلقائياً.

## Auth flows

- Sign up / sign in / forgot password at `/auth`; recovery lands on `/reset-password`.
- Email confirmation is required. After confirming, `bootstrap_session` (RPC) creates the owner company for the configured owner email and/or accepts pending invitations.
- Signed-in users with no membership see an access-pending screen.

## Demo

- `/demo` shows the same two-field costing table and detailed recipes with explicitly fictitious prices/costs, never real PDF selling prices. No costing writes; the original 26 names/images remain.
- Separately, the owner can seed a one-time **demo company** (real database rows, clearly marked, fully isolated from the real company) from the team page.

## Money & dates

- All money is integer **piastres** end-to-end (1 EGP = 100 piastres); cost math lives in `src/lib/costing.ts` (unit-tested) and mirrors the database functions.
- Dates display in Africa/Cairo; amounts in EGP.

## Development

```sh
npm i
npm run dev
npm run test   # vitest: cost math, CSV escaping, routing
```

## Publishing & GitHub

- Publishing is done from the Lovable editor after QA (not yet published).
- GitHub sync: connect the repository in Project settings → Git; changes then commit both ways.
- Auth redirect URLs for the external project must include the published origin (site URL + `/reset-password` redirect) — configure them in the external project's Auth settings when publishing.
