-- REFERENCE ONLY: exact rollback-only test ALREADY EXECUTED against the live external
-- database after applying price-list-prices.sql. Result: 26 assertions passed, all
-- fixtures rolled back (no real company prices seeded or changed). Do NOT rerun as-is.
-- Fake IDs only, no auth.users rows, no real records; fixtures raise ZX001 to roll back.
do $test$
declare
 c uuid := gen_random_uuid(); other_c uuid := gen_random_uuid();
 owner_u uuid := gen_random_uuid(); accountant_u uuid := gen_random_uuid();
 warehouse_u uuid := gen_random_uuid(); factory_u uuid := gen_random_uuid();
 outsider_u uuid := gen_random_uuid(); inactive_u uuid := gen_random_uuid();
 row_value public.price_list_prices; h text; u uuid; counter integer := 0;
begin
 begin
  insert into public.companies(id,name,owner_user_id)
   values(c,'__price_test_rollback__',owner_u),(other_c,'__price_other_rollback__',outsider_u);
  insert into public.company_members(company_id,user_id,email,role,active)
  values(c,owner_u,'owner@example.invalid','owner',true),
   (c,accountant_u,'accountant@example.invalid','accountant',true),
   (c,warehouse_u,'warehouse@example.invalid','warehouse',true),
   (c,factory_u,'factory@example.invalid','factory',true),
   (c,inactive_u,'inactive@example.invalid','accountant',false),
   (other_c,outsider_u,'other@example.invalid','owner',true);
  perform set_config('request.jwt.claim.sub',owner_u::text,true);
  execute 'set local role authenticated';
  row_value := public.set_price_list_price(c,1,12550,0);
  assert row_value.price_piastres=12550 and row_value.version=1 and row_value.updated_by=owner_u,'owner save';
  select * into row_value from public.price_list_prices where company_id=c and item_key=1;
  assert row_value.price_piastres=12550,'persisted select';
  row_value := public.set_price_list_price(c,1,0,1);
  assert row_value.price_piastres=0 and row_value.version=2,'zero save/version';
  counter:=counter+3;
  begin
   perform public.set_price_list_price(c,1,999,1);
   raise exception 'FAIL stale version accepted';
  exception when sqlstate 'P0001' then
   get stacked diagnostics h=PG_EXCEPTION_HINT;
   if h is distinct from 'CONFLICT' then raise; end if;
  end;
  counter:=counter+1;
  foreach u in array array[warehouse_u,factory_u,outsider_u,inactive_u] loop
   perform set_config('request.jwt.claim.sub',u::text,true);
   assert (select count(*)=0 from public.price_list_prices where company_id=c),'RLS denied role read';
   begin
    perform public.set_price_list_price(c,1,500,2);
    raise exception 'FAIL forbidden role saved';
   exception when sqlstate 'P0001' then
    get stacked diagnostics h=PG_EXCEPTION_HINT;
    if h is distinct from 'FORBIDDEN' then raise; end if;
   end;
   counter:=counter+2;
  end loop;
  perform set_config('request.jwt.claim.sub',accountant_u::text,true);
  row_value:=public.set_price_list_price(c,2,450050,0);
  assert row_value.price_piastres=450050,'accountant save';
  assert (select count(*)=2 from public.price_list_prices where company_id=c),'accountant reads';
  counter:=counter+2;
  begin
   update public.price_list_prices set price_piastres=1 where company_id=c;
   raise exception 'FAIL direct write allowed';
  exception when insufficient_privilege then null; end;
  counter:=counter+1;
  begin
   perform public.set_price_list_price(c,27,100,0);
   raise exception 'FAIL invalid key';
  exception when sqlstate 'P0001' then
   get stacked diagnostics h=PG_EXCEPTION_HINT;
   if h is distinct from 'INVALID_INPUT' then raise; end if;
  end;
  begin
   perform public.set_price_list_price(c,3,-1,0);
   raise exception 'FAIL negative price';
  exception when sqlstate 'P0001' then
   get stacked diagnostics h=PG_EXCEPTION_HINT;
   if h is distinct from 'INVALID_INPUT' then raise; end if;
  end;
  begin
   perform public.set_price_list_price(c,3,10000000001,0);
   raise exception 'FAIL excessive price';
  exception when sqlstate 'P0001' then
   get stacked diagnostics h=PG_EXCEPTION_HINT;
   if h is distinct from 'INVALID_INPUT' then raise; end if;
  end;
  counter:=counter+3;
  execute 'reset role';
  update public.company_members set preview_role='warehouse' where company_id=c and user_id=owner_u;
  perform set_config('request.jwt.claim.sub',owner_u::text,true);
  execute 'set local role authenticated';
  assert (select count(*)=0 from public.price_list_prices where company_id=c),'owner preview read denied';
  begin
   perform public.set_price_list_price(c,3,500,0);
   raise exception 'FAIL role preview saved';
  exception when sqlstate 'P0001' then
   get stacked diagnostics h=PG_EXCEPTION_HINT;
   if h is distinct from 'FORBIDDEN' then raise; end if;
  end;
  counter:=counter+2;
  execute 'reset role';
  assert (select count(*)=3 from public.audit_logs where company_id=c and action='price_list.price_updated'),'audit count';
  assert not has_table_privilege('anon','public.price_list_prices','select'),'anon read privilege';
  assert not has_function_privilege('anon','public.set_price_list_price(uuid,integer,bigint,integer)','execute'),'anon rpc privilege';
  counter:=counter+3;
  execute 'set local role anon';
  begin
   perform * from public.price_list_prices;
   raise exception 'FAIL anon select';
  exception when insufficient_privilege then null; end;
  begin
   perform public.set_price_list_price(c,1,123,2);
   raise exception 'FAIL anon rpc';
  exception when insufficient_privilege then null; end;
  counter:=counter+2;
  execute 'reset role';
  raise sqlstate 'ZX001' using message='rollback test fixtures';
 exception when sqlstate 'ZX001' then null;
 end;
 assert not exists(select 1 from public.companies where id in (c,other_c)),'test fixtures rolled back';
 raise notice 'PASSED % assertions; fixtures rolled back',counter+1;
end
$test$;
select '26 backend assertions passed; all fixtures rolled back' as result;
