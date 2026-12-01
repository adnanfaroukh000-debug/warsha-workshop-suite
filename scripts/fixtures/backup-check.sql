\set owner '00000000-0000-4000-8000-000000000001'
\set company '00000000-0000-4000-8000-000000000002'
\set project '00000000-0000-4000-8000-000000000003'

set request.jwt.claim.sub to :'owner';
set role authenticated;
with fixture as (
  select public.get_project_revision(:'company', :'project') as project,
    public.supplier_account(:'company', 'jotun') as ledger
)
select project->>'name', project->>'version', project->>'selling_total_piastres',
  (select price_piastres from public.list_price_list_prices(:'company') where item_key = 1),
  ledger->>'balance_piastres',
  jsonb_array_length(ledger->'entries') from fixture;
