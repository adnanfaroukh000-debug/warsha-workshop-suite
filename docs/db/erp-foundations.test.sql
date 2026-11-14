-- ROLLBACK ONLY. PostgreSQL owner connection required, never application credential.
-- Fake UUID members; no auth.users INSERT. Temporarily replace only NEW verification
-- helper inside transaction to simulate verified identity; rollback restores it.
-- This tests authorization/RLS under authenticated, NOT real email confirmation.
begin;
create or replace function public.erp_verified_member(_company uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and public.is_company_member(_company)
$$;
create temp table fixture(c uuid,other_c uuid,actor uuid,customer uuid,ord uuid,line uuid,quote uuid,material uuid,loc uuid,item uuid,po uuid,pl uuid);
grant all on fixture to authenticated;
insert into fixture(c,other_c,actor) values(gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
insert into public.companies(id,name,owner_user_id) select c,'ERP TEST ONLY',actor from fixture;
insert into public.companies(id,name,owner_user_id) select other_c,'OTHER TEST ONLY',gen_random_uuid() from fixture;
insert into public.company_members(company_id,user_id,email,role) select c,actor,'fixture@example.invalid','owner' from fixture;
select set_config('request.jwt.claim.sub',(select actor::text from fixture),true);
set local role authenticated;
do $$
#variable_conflict use_column
declare f fixture; id uuid; k uuid; old_price bigint; hint text; b uuid; s uuid;
begin
 select * into f from fixture;
 id:=public.erp_command(f.c,'customer','{"name":"Test Customer"}',gen_random_uuid()); update fixture set customer=id;
 id:=public.erp_command(f.c,'order',jsonb_build_object('customer_id',id,'due_date',current_date+2),gen_random_uuid()); update fixture set ord=id;
 id:=public.erp_command(f.c,'line',jsonb_build_object('order_id',id,'source_key',21,'name','Arm Chair','quantity_quanta',2,'quantum',1,'unit','piece','kind','internal'),gen_random_uuid()); update fixture set line=id;
 k:=gen_random_uuid();
 id:=public.erp_command(f.c,'quote',jsonb_build_object('order_id',(select ord from fixture),'lines',jsonb_build_array(jsonb_build_object('line_id',id,'expected_source_version',0))),k); update fixture set quote=id;
 assert (select total_piastres=0 from public.erp_quotes where id=(select quote from fixture)),'zero quote must stay zero';
 assert public.erp_command(f.c,'quote',jsonb_build_object('order_id',(select ord from fixture),'lines',jsonb_build_array(jsonb_build_object('line_id',(select line from fixture),'expected_source_version',0))),k)=id,'exact replay';
 begin perform public.erp_command(f.c,'customer','{"name":"Different"}',k); raise exception 'missing replay conflict'; exception when sqlstate 'P0001' then get stacked diagnostics hint=pg_exception_hint; assert hint='CONFLICT'; end;
 perform public.erp_command(f.c,'accept_quote',jsonb_build_object('quote_id',id,'expected_order_version',1),gen_random_uuid());
 perform public.set_price_list_price(f.c,21,12550,0);
 assert (select total_piastres=0 from public.erp_quotes where id=(select quote from fixture)),'accepted price frozen';
 begin perform public.erp_command(f.c,'line',jsonb_build_object('order_id',(select ord from fixture)),gen_random_uuid()); raise exception 'accepted line changed'; exception when sqlstate 'P0001' then get stacked diagnostics hint=pg_exception_hint; assert hint='INVALID_STATE'; end;
 begin perform public.erp_command(f.other_c,'customer','{"name":"Cross tenant"}',gen_random_uuid()); raise exception 'cross tenant allowed'; exception when sqlstate 'P0001' then get stacked diagnostics hint=pg_exception_hint; assert hint='FORBIDDEN'; end;
 assert not has_table_privilege('authenticated','public.erp_payments','INSERT'),'no direct finance insert';
 assert not has_function_privilege('anon','public.erp_command(uuid,text,jsonb,uuid)','EXECUTE'),'anon RPC denied';
 assert not has_function_privilege('authenticated','public._erp_lock(uuid,public.app_role[])','EXECUTE'),'internal helper denied';
 id:=public.create_raw_material(f.c,'Test Quantum Material','0.01 kg',0); update fixture set material=id;
 id:=public.erp_command(f.c,'location','{"name":"Raw test","kind":"raw"}',gen_random_uuid()); update fixture set loc=id;
 id:=public.erp_command(f.c,'stock_enroll',jsonb_build_object('material_id',(select material from fixture),'location_id',id,'quantum',0.01,'unit','kg'),gen_random_uuid()); update fixture set item=id;
 perform public.receive_material((select material from fixture),100,50,'Test receive');
 assert (select sum(on_hand)=100 from public.erp_location_balances where item_id=(select item from fixture)),'bridge receive';
 assert (select sum(on_hand)*0.01=1 from public.erp_location_balances where item_id=(select item from fixture)),'decimal kg quantum exact';
 select id into b from public.erp_location_balances where item_id=(select item from fixture);
 id:=public.erp_command(f.c,'reserve',jsonb_build_object('order_id',(select ord from fixture),'balance_id',b,'quantity_quanta',80),gen_random_uuid());
 begin perform public.issue_material((select material from fixture),21,'Test overspend'); raise exception 'reserved stock spent'; exception when sqlstate 'P0001' then get stacked diagnostics hint=pg_exception_hint; assert hint='INSUFFICIENT_STOCK'; end;
 perform public.issue_material((select material from fixture),20,'Test partial issue');
 assert (select stock_qty=80 from public.raw_materials where id=(select material from fixture));
 assert (select on_hand=80 and reserved=80 from public.erp_location_balances where id=b);
 perform public.erp_command(f.c,'release',jsonb_build_object('reservation_id',id,'quantity_quanta',40),gen_random_uuid());
 assert (select reserved=40 from public.erp_location_balances where id=b);
 id:=public.erp_command(f.c,'supplier','{"name":"Test Supplier"}',gen_random_uuid());
 id:=public.erp_command(f.c,'purchase_order',jsonb_build_object('supplier_id',id,'order_id',(select ord from fixture),'due_date',current_date+1),gen_random_uuid()); update fixture set po=id;
 id:=public.erp_command(f.c,'purchase_line',jsonb_build_object('purchase_order_id',id,'material_id',(select material from fixture),'quantity_quanta',10,'unit_cost_piastres',100),gen_random_uuid()); update fixture set pl=id;
 k:=gen_random_uuid(); s:=public.erp_command(f.c,'purchase_receipt',jsonb_build_object('line_id',id,'quantity_quanta',4),k);
 assert public.erp_command(f.c,'purchase_receipt',jsonb_build_object('line_id',id,'quantity_quanta',4),k)=s;
 assert (select stock_qty=84 from public.raw_materials where id=(select material from fixture)),'no duplicate receipt';
 assert (select stock_value_piastres=4400 from public.raw_material_finance where material_id=(select material from fixture)),'weighted pool reused';
 begin perform public.erp_command(f.c,'purchase_receipt',jsonb_build_object('line_id',id,'quantity_quanta',7),gen_random_uuid()); raise exception 'over receive'; exception when sqlstate 'P0001' then get stacked diagnostics hint=pg_exception_hint; assert hint='INVALID_INPUT'; end;
 k:=gen_random_uuid(); id:=public.erp_command(f.c,'payment',jsonb_build_object('order_id',(select ord from fixture),'direction','customer_receipt','amount_piastres',12550,'paid_date',current_date,'reference','Test Deposit'),k);
 assert public.erp_command(f.c,'payment',jsonb_build_object('order_id',(select ord from fixture),'direction','customer_receipt','amount_piastres',12550,'paid_date',current_date,'reference','Test Deposit'),k)=id;
 assert (select count(*)=1 from public.erp_payments where company_id=f.c),'idempotent money';
 id:=public.erp_command(f.c,'stage',jsonb_build_object('line_id',(select line from fixture),'stage','packing','planned',2),gen_random_uuid());
 perform public.erp_command(f.c,'stage_progress',jsonb_build_object('stage_id',id,'completed_delta',2,'scrap_delta',0),gen_random_uuid());
 -- owner may use all effective operation permissions.
 id:=public.erp_command(f.c,'qc',jsonb_build_object('line_id',(select line from fixture),'result','pass','quantity_quanta',2,'reason','Test pass'),gen_random_uuid());
 begin perform public.erp_command(f.c,'qc',jsonb_build_object('line_id',(select line from fixture),'result','pass','quantity_quanta',1,'reason','Too much'),gen_random_uuid()); raise exception 'over QC'; exception when sqlstate 'P0001' then get stacked diagnostics hint=pg_exception_hint; assert hint='INVALID_INPUT'; end;
 id:=public.erp_command(f.c,'delivery',jsonb_build_object('line_id',(select line from fixture),'kind','dispatch','quantity_quanta',1),gen_random_uuid());
 perform public.erp_command(f.c,'confirm_delivery',jsonb_build_object('delivery_id',id,'confirmation_ref','Signed test receipt'),gen_random_uuid());
 begin perform public.erp_command(f.c,'delivery',jsonb_build_object('line_id',(select line from fixture),'kind','dispatch','quantity_quanta',2),gen_random_uuid()); raise exception 'over delivery'; exception when sqlstate 'P0001' then get stacked diagnostics hint=pg_exception_hint; assert hint='INSUFFICIENT_STOCK'; end;
 assert public.erp_dashboard(f.c) ? 'collections_due_piastres';
 assert public.erp_order_financials(f.c,(select ord from fixture))->>'received_piastres'='12550';
end $$;
reset role;
-- Authenticated role matrix: a real JWT sub is simulated, not an auth account.
do $$ declare f fixture; role_name text; hint text; begin
 select * into f from fixture;
 for role_name in select unnest(array['sales','technical','purchasing','quality','delivery','warehouse','factory']) loop
 update public.company_members set role=role_name::public.app_role,preview_role=null where company_id=f.c and user_id=f.actor;
 execute 'set local role authenticated';
 assert not exists(select 1 from public.erp_payments where company_id=f.c),'finance leaked';
 assert not (public.erp_dashboard(f.c) ? 'collections_due_piastres'),'dashboard finance leaked';
 assert not exists(select 1 from public.erp_cost_entries where company_id=f.c),'cost leaked';
 begin perform public.erp_command(f.c,'payment','{}',gen_random_uuid()); raise exception 'finance write allowed'; exception when sqlstate 'P0001' then get stacked diagnostics hint=pg_exception_hint; assert hint='FORBIDDEN'; end;
 execute 'reset role';
 end loop;
 update public.company_members set role='owner',preview_role='warehouse' where company_id=f.c and user_id=f.actor;
 execute 'set local role authenticated';
 assert not exists(select 1 from public.erp_quotes where company_id=f.c),'owner preview quotes leaked';
 execute 'reset role';
 update public.company_members set preview_role=null,active=false where company_id=f.c and user_id=f.actor;
 execute 'set local role authenticated';
 assert not exists(select 1 from public.erp_orders where company_id=f.c),'inactive read';
 execute 'reset role';
end $$;
-- Catalog assertions apply to all new tables and functions, not inherited objects.
do $$ declare r record; begin
 for r in select oid,relname,relrowsecurity from pg_class where relnamespace='public'::regnamespace and relname like 'erp_%' and relkind='r' loop
 assert r.relrowsecurity,'RLS disabled';
 assert not has_table_privilege('anon',r.oid,'SELECT'),'anon table read';
 assert not has_table_privilege('authenticated',r.oid,'INSERT,UPDATE,DELETE'),'direct write';
 end loop;
 for r in select oid,proname,proconfig from pg_proc where pronamespace='public'::regnamespace and (proname like 'erp_%' or proname like '_erp_%') loop
 assert not has_function_privilege('anon',r.oid,'EXECUTE'),'anon execute';
 assert r.proconfig @> array['search_path=""'],'unsafe search path';
 end loop;
end $$;
rollback;
select 'ERP rollback suite completed; fixtures and simulated verification helper rolled back' as result;
