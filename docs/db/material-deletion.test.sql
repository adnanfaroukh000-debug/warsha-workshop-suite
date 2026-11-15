-- Rollback-only. Requires core + price + costing + fictional + notifications + deletion.
-- No hosted execution by agent; fixtures exist only inside this transaction.
begin;
create function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception 'FAIL: %',label; end if; end $$;
create function pg_temp.expect_error(statement text,expected text) returns void language plpgsql as $$ declare h text; begin
 begin execute statement; exception when sqlstate 'P0001' then get stacked diagnostics h=PG_EXCEPTION_HINT; if h=expected then return; end if; raise; when insufficient_privilege then if expected='ACL' then return; end if; raise; end;
 raise exception 'FAIL expected %: %',expected,statement;
end $$;
do $test$
declare c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); w uuid:=gen_random_uuid(); f uuid:=gen_random_uuid(); x uuid:=gen_random_uuid(); bad uuid:=gen_random_uuid(); banned uuid:=gen_random_uuid(); inactive uuid:=gen_random_uuid(); anonymous uuid:=gen_random_uuid(); m uuid:=gen_random_uuid(); replacement uuid:=gen_random_uuid(); used uuid:=gen_random_uuid(); foreign_m uuid:=gen_random_uuid(); r jsonb; events_before jsonb; revisions_before jsonb; reads_before jsonb; actor uuid;
expenses jsonb:='{"labor":0,"finishing":0,"accessories":0,"packing":0,"transport":0,"overhead":0}'; begin
 insert into auth.users(id,email,email_confirmed_at) values(u,'delete-owner@fixture.invalid',now()),(a,'delete-account@fixture.invalid',now()),(w,'delete-warehouse@fixture.invalid',now()),(f,'delete-factory@fixture.invalid',now()),(x,'delete-other@fixture.invalid',now()),(bad,'delete-unconfirmed@fixture.invalid',null),(banned,'delete-banned@fixture.invalid',now()),(inactive,'delete-inactive@fixture.invalid',now()),(anonymous,'delete-anon@fixture.invalid',now());
 update auth.users set banned_until=now()+interval '1 day' where id=banned;
 update auth.users set is_anonymous=true where id=anonymous;
 insert into public.companies(id,name,owner_user_id) values(c,'__deletion__',u),(d,'__other_deletion__',x);
 insert into public.company_members(company_id,user_id,email,role,active) values(c,u,'delete-owner@fixture.invalid','owner',true),(c,a,'delete-account@fixture.invalid','accountant',true),(c,w,'delete-warehouse@fixture.invalid','warehouse',true),(c,f,'delete-factory@fixture.invalid','factory',true),(c,bad,'delete-unconfirmed@fixture.invalid','accountant',true),(c,banned,'delete-banned@fixture.invalid','accountant',true),(c,inactive,'delete-inactive@fixture.invalid','accountant',false),(c,anonymous,'delete-anon@fixture.invalid','accountant',true),(d,x,'delete-other@fixture.invalid','owner',true);
 perform set_config('request.jwt.claim.sub',x::text,true); execute 'set local role authenticated';
 r:=public.set_cost_material(d,foreign_m,'Foreign material','kg',100,0);
 perform set_config('request.jwt.claim.sub',u::text,true);
 r:=public.set_cost_material(c,m,'Wrong input','kg',100,0);
 r:=public.set_cost_material(c,m,'Wrong input','kg',200,1);
 r:=public.mark_price_notifications_read(c,(public.list_price_notifications(c)->>'latest_observed_id')::bigint);
 perform pg_temp.expect_error(format('delete from public.cost_materials where company_id=%L and id=%L',c,m),'ACL');
 perform pg_temp.expect_error(format('select public.delete_cost_material(%L,%L,1)',c,m),'CONFLICT');
 perform pg_temp.expect_error(format('select public.delete_cost_material(%L,%L,1)',c,foreign_m),'NOT_FOUND');
 perform pg_temp.expect_error(format('select public.delete_cost_material(%L,%L,1)',c,gen_random_uuid()),'NOT_FOUND');
 perform pg_temp.expect_error(format('select public.delete_cost_material(%L,%L,0)',c,m),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.delete_cost_material(%L,null,1)',c),'INVALID_INPUT');
 events_before:=(select jsonb_agg(to_jsonb(e) order by id) from public.cost_price_events e where company_id=c);
 reads_before:=(select jsonb_agg(to_jsonb(n)) from public.price_notification_reads n where company_id=c);
 r:=public.delete_cost_material(c,m,2);
 perform pg_temp.assert_true(r=jsonb_build_object('company_id',c,'id',m,'deleted',true),'owner confirmation exact');
 perform pg_temp.assert_true(not exists(select 1 from public.cost_materials where company_id=c and id=m),'unreferenced removed');
 perform pg_temp.assert_true(events_before=(select jsonb_agg(to_jsonb(e) order by id) from public.cost_price_events e where company_id=c),'immutable history untouched no deletion event');
 perform pg_temp.assert_true(reads_before=(select jsonb_agg(to_jsonb(n)) from public.price_notification_reads n where company_id=c),'cursors untouched');
 perform pg_temp.assert_true(public.list_price_notifications(c)->'items'->0->'material_name'='null'::jsonb,'deleted name is safely nullable');
 perform pg_temp.expect_error(format('select public.delete_cost_material(%L,%L,2)',c,m),'NOT_FOUND');
 r:=public.set_cost_material(c,replacement,'Wrong input','kg',100,0);
 perform pg_temp.assert_true(r->>'id'=replacement::text and replacement<>m,'re-add new UUID');
 perform set_config('request.jwt.claim.sub',a::text,true); r:=public.delete_cost_material(c,replacement,1);
 perform pg_temp.assert_true((r->>'deleted')::boolean,'accountant allowed');
 perform set_config('request.jwt.claim.sub',u::text,true);
 r:=public.set_cost_material(c,used,'Historical input','kg',100,0);
 r:=public.set_piece_cost(c,1,0,jsonb_build_array(jsonb_build_object('material_id',used,'material_version',1,'quantity_micros',1000000,'unit','kg')),expenses);
 r:=public.set_piece_cost(c,1,1,'[]',expenses);
 revisions_before:=(select jsonb_agg(to_jsonb(v) order by version) from public.piece_cost_revisions v where company_id=c);
 perform pg_temp.assert_true((public.list_cost_materials(c)->0->>'referenced')::boolean,'historical referenced flag');
 perform pg_temp.expect_error(format('select public.delete_cost_material(%L,%L,1)',c,used),'MATERIAL_REFERENCED');
 perform pg_temp.assert_true(revisions_before=(select jsonb_agg(to_jsonb(v) order by version) from public.piece_cost_revisions v where company_id=c),'all snapshots preserved');
 -- Race ordering contract: delete first => recipe cannot use absent ID; recipe first => historical guard.
 perform pg_temp.expect_error(format('select public.set_piece_cost(%L,2,0,%L::jsonb,%L::jsonb)',c,jsonb_build_array(jsonb_build_object('material_id',replacement,'material_version',1,'quantity_micros',1000000,'unit','kg')),expenses),'INVALID_INPUT');
 perform pg_temp.assert_true(position('_costing_lock(_company)' in pg_get_functiondef('public.delete_cost_material(uuid,uuid,integer)'::regprocedure))>0 and position('_costing_lock(_company)' in pg_get_functiondef('public.set_piece_cost(uuid,integer,integer,jsonb,jsonb)'::regprocedure))>0 and position('_costing_lock(_company)' in pg_get_functiondef('public.set_cost_material(uuid,uuid,text,text,bigint,integer)'::regprocedure))>0,'all three serialize on same company lock');
 foreach actor in array array[w,f,x,bad,banned,inactive,anonymous] loop
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform pg_temp.expect_error(format('select public.delete_cost_material(%L,%L,1)',c,used),'FORBIDDEN');
 end loop;
 execute 'reset role'; update public.company_members set preview_role='warehouse' where company_id=c and user_id=u;
 perform set_config('request.jwt.claim.sub',u::text,true); execute 'set local role authenticated';
 perform pg_temp.expect_error(format('select public.delete_cost_material(%L,%L,1)',c,used),'FORBIDDEN');
 execute 'reset role'; execute 'set local role anon';
 perform pg_temp.expect_error(format('select public.delete_cost_material(%L,%L,1)',c,used),'ACL');
 execute 'reset role';
 perform pg_temp.assert_true(not has_table_privilege('authenticated','public.cost_materials','DELETE'),'no direct delete grant');
 perform pg_temp.assert_true(not has_function_privilege('anon','public.delete_cost_material(uuid,uuid,integer)','EXECUTE'),'anon denied');
end $test$;
rollback;