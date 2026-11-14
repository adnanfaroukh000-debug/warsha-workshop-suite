-- Run AFTER applying price-list-prices.sql in the external SQL environment.
-- Fake IDs only, no auth.users rows, no real records. ALWAYS rolls back.
-- Assertions raise exceptions; successful completion ends with ROLLBACK.
begin;
create temporary table price_list_test_ids (company_a uuid, company_b uuid, owner_id uuid, accountant_id uuid, warehouse_id uuid, factory_id uuid, inactive_id uuid);
insert into price_list_test_ids values (gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
grant select on price_list_test_ids to authenticated;
insert into public.companies(id,name,owner_user_id)
  select company_a,'Price list QA A',owner_id from price_list_test_ids union all
  select company_b,'Price list QA B',gen_random_uuid() from price_list_test_ids;
insert into public.company_members(company_id,user_id,email,role,active)
  select company_a,owner_id,'owner@price-list.invalid','owner'::public.app_role,true from price_list_test_ids union all
  select company_a,accountant_id,'accountant@price-list.invalid','accountant'::public.app_role,true from price_list_test_ids union all
  select company_a,warehouse_id,'warehouse@price-list.invalid','warehouse'::public.app_role,true from price_list_test_ids union all
  select company_a,factory_id,'factory@price-list.invalid','factory'::public.app_role,true from price_list_test_ids union all
  select company_a,inactive_id,'inactive@price-list.invalid','accountant'::public.app_role,false from price_list_test_ids;

-- Tests execute with real authenticated privileges/RLS, not the SQL admin role.
set local role authenticated;
select set_config('request.jwt.claim.sub',owner_id::text,true) from price_list_test_ids;
do $$
declare t record; r public.price_list_prices; hint text; n integer;
begin
  select * into t from price_list_test_ids;
  select count(*) into n from public.price_list_prices where company_id=t.company_a;
  if n <> 0 then raise exception 'Overrides must start empty'; end if;
  r := public.set_price_list_price(t.company_a,21,0,0);
  if r.price_piastres <> 0 or r.version <> 1 or r.updated_by <> t.owner_id then raise exception 'Zero/create/actor failed'; end if;
  r := public.set_price_list_price(t.company_a,22,0,0);
  if r.price_piastres <> 0 then raise exception 'Second zero failed'; end if;
  r := public.set_price_list_price(t.company_a,1,12550,0);
  if r.price_piastres <> 12550 or r.version <> 1 then raise exception 'Decimal price failed'; end if;
  r := public.set_price_list_price(t.company_a,1,10000000000,1);
  if r.price_piastres <> 10000000000 or r.version <> 2 then raise exception 'Max/update failed'; end if;
  begin
    perform public.set_price_list_price(t.company_a,1,99,1);
    raise exception 'Stale version unexpectedly succeeded';
  exception when sqlstate 'P0001' then
    get stacked diagnostics hint = pg_exception_hint;
    if hint is distinct from 'CONFLICT' then raise; end if;
  end;
  begin
    perform public.set_price_list_price(t.company_a,1,99,0);
    raise exception 'Duplicate initial write succeeded';
  exception when sqlstate 'P0001' then
    get stacked diagnostics hint = pg_exception_hint;
    if hint is distinct from 'CONFLICT' then raise; end if;
  end;
  -- Every invalid boundary must raise INVALID_INPUT, never mutate/audit.
  for n in 1..8 loop
    begin
      case n
      when 1 then perform public.set_price_list_price(t.company_a,0,0,0);
      when 2 then perform public.set_price_list_price(t.company_a,27,0,0);
      when 3 then perform public.set_price_list_price(t.company_a,null,0,0);
      when 4 then perform public.set_price_list_price(t.company_a,2,-1,0);
      when 5 then perform public.set_price_list_price(t.company_a,2,10000000001,0);
      when 6 then perform public.set_price_list_price(t.company_a,2,null,0);
      when 7 then perform public.set_price_list_price(t.company_a,2,0,-1);
      when 8 then perform public.set_price_list_price(t.company_a,2,0,null);
      end case;
      raise exception 'Invalid boundary % succeeded',n;
    exception when sqlstate 'P0001' then
      get stacked diagnostics hint = pg_exception_hint;
      if hint is distinct from 'INVALID_INPUT' then raise; end if;
    end;
  end loop;
  begin
    perform public.set_price_list_price(t.company_b,1,100,0);
    raise exception 'Cross-company write succeeded';
  exception when sqlstate 'P0001' then
    get stacked diagnostics hint = pg_exception_hint;
    if hint is distinct from 'FORBIDDEN' then raise; end if;
  end;
  if exists(select 1 from public.price_list_prices where company_id=t.company_b) then raise exception 'Cross-company read'; end if;
  begin
    update public.price_list_prices set price_piastres=4 where company_id=t.company_a;
    raise exception 'Direct update succeeded';
  exception when insufficient_privilege then null; end;
  if has_table_privilege('authenticated','public.price_list_prices','INSERT')
     or has_table_privilege('authenticated','public.price_list_prices','DELETE') then raise exception 'Direct write grants'; end if;
  if has_table_privilege('anon','public.price_list_prices','SELECT') or
     has_function_privilege('anon','public.set_price_list_price(uuid,integer,bigint,integer)','EXECUTE') then raise exception 'Anon grants'; end if;
  select count(*) into n from public.audit_logs where company_id=t.company_a and action='price_list.price_updated';
  if n <> 4 then raise exception 'Audit count mismatch: %',n; end if;
  if not exists(select 1 from public.audit_logs where company_id=t.company_a and entity='price_list' and entity_id='1'
    and actor_id=t.owner_id and details @> '{"old_price_piastres":12550,"new_price_piastres":10000000000,"old_version":1,"new_version":2}'::jsonb)
    then raise exception 'Audit snapshot failed'; end if;
end $$;

select set_config('request.jwt.claim.sub',accountant_id::text,true) from price_list_test_ids;
do $$
declare t record; r public.price_list_prices;
begin
  select * into t from price_list_test_ids;
  if (select count(*) from public.price_list_prices where company_id=t.company_a) <> 3 then raise exception 'Accountant read failed'; end if;
  r := public.set_price_list_price(t.company_a,1,12550,2);
  if r.version <> 3 or r.price_piastres <> 12550 or r.updated_by <> t.accountant_id then raise exception 'Accountant save failed'; end if;
end $$;

-- Warehouse, factory, inactive membership and unrelated UUID are all denied.
do $$
declare t record; u uuid; hint text;
begin
  select * into t from price_list_test_ids;
  foreach u in array array[t.warehouse_id,t.factory_id,t.inactive_id,gen_random_uuid()] loop
    perform set_config('request.jwt.claim.sub',u::text,true);
    if exists(select 1 from public.price_list_prices where company_id=t.company_a) then raise exception 'Forbidden read for %',u; end if;
    begin
      perform public.set_price_list_price(t.company_a,1,0,3);
      raise exception 'Forbidden role save succeeded';
    exception when sqlstate 'P0001' then
      get stacked diagnostics hint = pg_exception_hint;
      if hint is distinct from 'FORBIDDEN' then raise; end if;
    end;
  end loop;
  perform set_config('request.jwt.claim.sub','',true);
  begin
    perform public.set_price_list_price(t.company_a,1,0,3);
    raise exception 'Unauthenticated save succeeded';
  exception when sqlstate 'P0001' then
    get stacked diagnostics hint = pg_exception_hint;
    if hint is distinct from 'NOT_AUTHENTICATED' then raise; end if;
  end;
end $$;
reset role;
update public.company_members set preview_role='warehouse' where user_id=(select owner_id from price_list_test_ids);
set local role authenticated;
select set_config('request.jwt.claim.sub',owner_id::text,true) from price_list_test_ids;
do $$
declare t record; hint text;
begin
  select * into t from price_list_test_ids;
  if exists(select 1 from public.price_list_prices where company_id=t.company_a) then raise exception 'Owner preview leaked prices'; end if;
  begin
    perform public.set_price_list_price(t.company_a,1,0,3);
    raise exception 'Owner preview save succeeded';
  exception when sqlstate 'P0001' then
    get stacked diagnostics hint = pg_exception_hint;
    if hint is distinct from 'FORBIDDEN' then raise; end if;
  end;
end $$;
reset role;
rollback;
-- Lock/concurrency: company FOR UPDATE serializes writers, then exact version
-- comparison rejects the loser. This rollback suite checks both stale existing
-- and duplicate version-0 inserts; a two-session live race remains user QA.
