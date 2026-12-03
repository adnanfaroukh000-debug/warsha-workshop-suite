-- Fictional balances and prices only. Use the same writer functions as the application.
\set owner '00000000-0000-4000-8000-000000000001'
\set company '00000000-0000-4000-8000-000000000002'
\set project '00000000-0000-4000-8000-000000000003'
\set lines '[{"item_key": 1, "quantity": 2, "cost_source": "unknown"}]'

insert into auth.users(id, email, email_confirmed_at) values (:'owner', 'owner@recovery.invalid', now());
insert into public.companies(id, name, owner_user_id) values (:'company', 'Recovery company fixture', :'owner');
insert into public.company_members(company_id, user_id, email, role, active)
values (:'company', :'owner', 'owner@recovery.invalid', 'owner', true);

set request.jwt.claim.sub to :'owner';
set role authenticated;
select public.set_price_list_price(:'company', 1, 125550, 0);
select public.save_project_revision(:'company', :'project', 0, gen_random_uuid(), 'Recovery fixture', null, 'jotun',
  :'lines'::jsonb, public.preview_project(:'company', :'lines'::jsonb)->>'fingerprint');
select public.supplier_initialize(:'company', 'jotun', gen_random_uuid(), 'owed', 10000, date '2025-01-01', null);
select public.supplier_record(:'company', 'jotun', gen_random_uuid(), 1, 'invoice', 'FIXTURE-001',
  date '2025-01-02', 7500, null, null, :'project');
