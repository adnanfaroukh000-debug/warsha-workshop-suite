# ورشة — roadmap

## Done
- [x] Step 1: Arabic RTL dashboard shell, navigation for all sections, empty states, local piece-costing calculator, honest "database not connected" banner

## Next (backend step — all earlier security/business requirements still apply)
- [ ] Apply schema migration (draft in docs/db/schema-draft.sql): companies, invite-only membership, roles, finance tables separated, RLS, SECURITY DEFINER RPCs with fixed search_path + role checks, row locks, idempotency, immutable audit
- [ ] Auth: login / signup / forgot + reset password, verified email, Google; owner init only for adnan.faroukh000@gmail.com; access-pending screen
- [ ] Wire pages to real data: materials (receive w/ weighted avg, issue w/ reason), products + recipes, work orders (consume at create, freeze cost, add stock once on completion), sales (snapshot cost, no oversell, idempotent), dashboard chart from real sales
- [ ] Team page: invite / change role / revoke; owner-only "تجربة الصلاحيات" enforced server-side
- [ ] Owner-only one-time demo seed in a separate demo company
- [ ] Sales CSV export with formula-injection escaping
- [ ] DB integration tests: stock constraints, sale snapshot, repeated completion, role isolation
- [ ] README: setup, roles matrix, auth redirect settings, GitHub sync instructions (GitHub not connected yet — user connects it in Project settings → Git)
