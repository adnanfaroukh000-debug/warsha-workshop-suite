# ورشة — roadmap

## Done
- [x] Step 1: Arabic RTL dashboard shell, navigation for all sections, empty states, local piece-costing calculator, honest "database not connected" banner

## Current iteration (remix in khalil300 workspace — full working build)
- [ ] External Supabase client (fxctkjlqezszkybwxlad project, publishable key only) — separate from inherited generated client; keep generated client untouched
- [ ] Auth on external client: login / signup / forgot + reset password, verified email; owner bootstrap only for adnan.faroukh000@gmail.com (server-side via bootstrap_session RPC); access-pending screen
- [ ] Premium design upgrade: midnight navy, copper/brass accents, ivory canvas, Cairo typography, editorial spacing, bespoke workshop branding; responsive
- [ ] Wire pages to real data via RPCs only: materials (receive weighted avg, issue w/ reason), products + recipes + costing, work orders (consume once at create, freeze cost, credit once on completion), sales (snapshot cost, no oversell, idempotent, gross profit label), dashboard chart from real sales
- [ ] RBAC: owner all; accountant finance/costing/receipts/sales/reports; warehouse quantities/materials/issue/movements; factory work orders only; ALL roles see inventory quantities; finance hidden from warehouse/factory
- [ ] Team page: invite / change role / revoke; owner-only "تجربة الصلاحيات" server-enforced
- [ ] Owner-only one-time demo seed in separate demo company (seed_demo_data RPC)
- [ ] Sales CSV export with formula-injection escaping; search + date filters; loading/error/empty states; toasts
- [ ] Public landing: 'استكشف النسخة التجريبية' + 'تسجيل الدخول'; read-only demo route with bundled fictitious labeled data (dashboard/stock/production/costing); writes say "requires sign-in"
- [ ] Review pass 1: calculations / business behavior / auth / RBAC
- [ ] Review pass 2: visual / navigation / responsive / runtime errors
- [ ] Tests: cost math, pool share, CSV escaping, parse helpers
- [ ] README update: external backend setup, roles matrix, publish steps

## Pending on user / platform
- [ ] Native external Supabase connector linkage (report as pending if not auto-attachable)
- [ ] GitHub sync — user connects in Project settings → Git
- [ ] Publish — user will call after QA
