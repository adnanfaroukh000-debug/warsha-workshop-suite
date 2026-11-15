-- Rollback-only synthetic fixtures. Requires applied core + price + costing + fictional
-- + notifications + deletion + PENDING team-management-activity.sql. Never run old ERP.
begin;
create function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception 'FAIL: %',label; end if; end $$;
create function pg_temp.expect_error(statement text,expected text) returns void language plpgsql as $$ declare h text; begin
 begin execute statement; exception when sqlstate 'P0001' then get stacked diagnostics h=PG_EXCEPTION_HINT; if h=expected then return; end if; raise; when insufficient_privilege then if expected='ACL' then return; end if; raise; end;
 raise exception 'FAIL expected %: %',expected,statement;
end $$;
do $test$
declare c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); f uuid:=gen_random_uuid(); w uuid:=gen_random_uuid(); x uuid:=gen_random_uuid(); bad uuid:=gen_random_uuid(); banned uuid:=gen_random_uuid(); anonymous uuid:=gen_random_uuid(); inactive uuid:=gen_random_uuid(); newcomer uuid:=gen_random_uuid(); actor uuid; inv uuid; stale uuid; r jsonb; stamp timestamptz; seen timestamptz; n integer; material uuid:=gen_random_uuid();
begin
 insert into auth.users(id,email,email_confirmed_at) values(o,'owner@team.invalid',now()),(a,'accountant@team.invalid',now()),(f,'factory@team.invalid',now()),(w,'warehouse@team.invalid',now()),(x,'other@team.invalid',now()),(bad,'unconfirmed@team.invalid',null),(banned,'banned@team.invalid',now()),(anonymous,'anonymous@team.invalid',now()),(inactive,'inactive@team.invalid',now()),(newcomer,'new@team.invalid',now());
 update auth.users set banned_until=now()+interval '1 day' where id=banned;
 update auth.users set is_anonymous=true where id=anonymous;
 insert into public.companies(id,name,owner_user_id) values(c,'__team_test__',o),(d,'__team_other__',x);
 insert into public.company_members(company_id,user_id,email,role,active) values(c,o,'owner@team.invalid','owner',true),(c,a,'accountant@team.invalid','accountant',true),(c,f,'factory@team.invalid','factory',true),(c,w,'warehouse@team.invalid','warehouse',true),(d,x,'other@team.invalid','owner',true),(c,bad,'unconfirmed@team.invalid','accountant',true),(c,banned,'banned@team.invalid','accountant',true),(c,anonymous,'anonymous@team.invalid','factory',true),(c,inactive,'inactive@team.invalid','factory',false),(d,a,'accountant@team.invalid','accountant',true);
 perform set_config('request.jwt.claim.sub',o::text,true); execute 'set local role authenticated';
 perform pg_temp.assert_true(jsonb_array_length(public.owner_team_activity(c)->'members')=8,'owner sees active and inactive own tenant only');
 perform pg_temp.expect_error(format('select public.owner_team_activity(%L)',d),'FORBIDDEN');
 perform pg_temp.expect_error(format('select public.revoke_member(%L,%L)',c,o),'OWNER_PROTECTED');
 perform pg_temp.expect_error(format('select public.update_member_role(%L,%L,''factory'')',c,o),'OWNER_PROTECTED');
 perform pg_temp.expect_error(format('select public.update_member_role(%L,%L,''owner'')',c,a),'INVALID_ROLE');
 execute 'reset role'; select updated_at into stamp from public.company_members where company_id=c and user_id=a; execute 'set local role authenticated';
 perform public.team_change_member(c,a,'factory',stamp);
 perform pg_temp.expect_error(format('select public.team_change_member(%L,%L,''accountant'',%L::timestamptz)',c,a,stamp),'CONFLICT');
 perform public.update_member_role(c,a,'accountant');
 -- Pending invitation for an existing member must not survive revocation.
 execute 'reset role'; insert into public.invitations(company_id,email,role,invited_by) values(c,'accountant@team.invalid','accountant',o) returning id into inv; execute 'set local role authenticated';
 perform public.revoke_member(c,a);
 execute 'reset role';
 perform pg_temp.assert_true((select status='revoked' from public.invitations where id=inv),'old pending invitation revoked atomically');
 perform pg_temp.assert_true((select active from public.company_members where company_id=d and user_id=a),'other company unaffected');
 perform pg_temp.assert_true(exists(select 1 from auth.users where id=a),'auth account preserved');
 execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub',a::text,true);
 r:=public.bootstrap_session();
 perform pg_temp.assert_true(not exists(select 1 from jsonb_array_elements(r->'memberships') m where m->>'company_id'=c::text),'revoked invitation cannot reactivate');
 perform pg_temp.expect_error(format('select public.membership_heartbeat(%L)',c),'FORBIDDEN');
 perform pg_temp.expect_error(format('select public.set_cost_material(%L,%L,''Blocked'',''piece'',1,0)',c,material),'FORBIDDEN');
 perform set_config('request.jwt.claim.sub',o::text,true);
 inv:=public.invite_member(c,'accountant@team.invalid','accountant');
 execute 'reset role';
 perform pg_temp.assert_true((select created_at>(select updated_at from public.company_members where company_id=c and user_id=a) from public.invitations where id=inv),'fresh invite uses clock timestamp after revocation within same transaction');
 execute 'set local role authenticated';
 perform set_config('request.jwt.claim.sub',a::text,true); r:=public.bootstrap_session();
 perform pg_temp.assert_true(exists(select 1 from jsonb_array_elements(r->'memberships') m where m->>'company_id'=c::text and m->>'effective_role'='accountant'),'fresh deliberate invitation reactivates');
 -- Stored address and current confirmed Auth address differ. Both pending invites
 -- must be cancelled; a third old alias must fail the membership time guard later.
 execute 'reset role';
 update auth.users set email='new-address@team.invalid',email_confirmed_at=clock_timestamp() where id=a;
 insert into public.invitations(company_id,email,role,invited_by,created_at) values
 (c,'accountant@team.invalid','accountant',o,clock_timestamp()),
 (c,'new-address@team.invalid','accountant',o,clock_timestamp()),
 (c,'older-alias@team.invalid','accountant',o,clock_timestamp());
 execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub',o::text,true);
 perform public.revoke_member(c,a);
 execute 'reset role';
 perform pg_temp.assert_true(not exists(select 1 from public.invitations where company_id=c and email in ('accountant@team.invalid','new-address@team.invalid') and status='pending'),'revocation cancels stored and current confirmed Auth email');
 execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub',a::text,true);
 r:=public.bootstrap_session();
 perform pg_temp.assert_true(not exists(select 1 from jsonb_array_elements(r->'memberships') m where m->>'company_id'=c::text),'changed confirmed email old invitation cannot reactivate');
 execute 'reset role'; update auth.users set email='older-alias@team.invalid' where id=a;
 execute 'set local role authenticated'; r:=public.bootstrap_session();
 perform pg_temp.assert_true(not exists(select 1 from jsonb_array_elements(r->'memberships') m where m->>'company_id'=c::text),'old alias invitation before revocation rejected by time guard');
 execute 'reset role';
 update public.invitations set created_at=(select updated_at from public.company_members where company_id=c and user_id=a) where company_id=c and email='older-alias@team.invalid' and status='pending';
 execute 'set local role authenticated'; r:=public.bootstrap_session();
 perform pg_temp.assert_true(not exists(select 1 from jsonb_array_elements(r->'memberships') m where m->>'company_id'=c::text),'invitation exactly at inactive revision rejected');
 execute 'reset role'; update auth.users set email='new-address@team.invalid' where id=a;
 execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub',o::text,true);
 inv:=public.invite_member(c,'new-address@team.invalid','accountant');
 perform set_config('request.jwt.claim.sub',a::text,true); r:=public.bootstrap_session();
 perform pg_temp.assert_true(exists(select 1 from jsonb_array_elements(r->'memberships') m where m->>'company_id'=c::text and m->>'effective_role'='accountant'),'fresh post-revoke changed-address invitation accepted');
 perform set_config('request.jwt.claim.sub',o::text,true);
 inv:=public.invite_member(c,'susan@team.invalid','factory');
 perform pg_temp.expect_error(format('select public.invite_member(%L,''bad space@team.invalid'',''factory'')',c),'INVALID_INPUT');
 perform set_config('request.jwt.claim.sub',a::text,true);
 -- Server clock / no business heartbeat log / throttle.
 execute 'reset role'; select count(*) into n from public.audit_logs where company_id=c; execute 'set local role authenticated';
 r:=public.membership_heartbeat(c);
 perform pg_temp.assert_true(r->>'user_id'=a::text and r->>'company_id'=c::text,'server derives uid and tenant');
 perform pg_temp.assert_true(abs(extract(epoch from ((r->>'server_time')::timestamptz-clock_timestamp())))<2,'server clock not caller timestamp');
 execute 'reset role'; select last_seen_at into seen from public.member_presence where company_id=c and user_id=a; execute 'set local role authenticated';
 perform public.membership_heartbeat(c);
 perform pg_temp.assert_true((select count(*)=0 from public.member_presence),'employee cannot read any presence including own');
 perform pg_temp.expect_error(format('insert into public.member_presence values(%L,%L,now())',c,f),'ACL');
 execute 'reset role';
 perform pg_temp.assert_true((select last_seen_at=seen from public.member_presence where company_id=c and user_id=a),'server heartbeat throttled');
 perform pg_temp.assert_true((select count(*)=n from public.audit_logs where company_id=c),'no heartbeat business audit');
 execute 'set local role authenticated';
 -- Actual recorded cost action, never a presence-generated action or fake backfill.
 perform public.set_cost_material(c,material,'Activity fixture','piece',100,0);
 perform set_config('request.jwt.claim.sub',o::text,true); r:=public.owner_team_activity(c);
 perform pg_temp.assert_true(exists(select 1 from jsonb_array_elements(r->'members') m where m->>'user_id'=a::text and m->'latest_action'->>'action'='cost_material.saved' and m->'latest_action'->>'entity_name'='Activity fixture'),'latest actual costing action and company-scoped material name');
 perform pg_temp.assert_true((select count(*)=1 from public.member_presence),'owner sees own-company presence');
 perform public.set_role_preview(c,'warehouse');
 perform pg_temp.expect_error(format('select public.owner_team_activity(%L)',c),'FORBIDDEN');
 perform pg_temp.expect_error(format('select public.invite_member(%L,''preview@team.invalid'',''factory'')',c),'FORBIDDEN');
 perform pg_temp.expect_error(format('select public.set_cost_material(%L,%L,''Blocked'',''piece'',1,0)',c,gen_random_uuid()),'FORBIDDEN');
 perform public.set_role_preview(c,'owner');
 perform pg_temp.assert_true(public.current_company_role(c)='owner','verified actual owner exits preview');
 foreach actor in array array[a,f,w,x,bad,banned,anonymous,inactive] loop
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform pg_temp.expect_error(format('select public.owner_team_activity(%L)',c),'FORBIDDEN');
  perform pg_temp.expect_error(format('select public.invite_member(%L,''denied@team.invalid'',''factory'')',c),'FORBIDDEN');
  perform pg_temp.expect_error(format('select public.revoke_member(%L,%L)',c,f),'FORBIDDEN');
  perform pg_temp.expect_error(format('select public.update_member_role(%L,%L,''warehouse'')',c,f),'FORBIDDEN');
  perform pg_temp.expect_error(format('select public.revoke_invitation(%L)',inv),'FORBIDDEN');
  perform pg_temp.expect_error(format('select public.team_revoke_member(%L,%L,now())',c,f),'FORBIDDEN');
  perform pg_temp.expect_error(format('select public.team_change_member(%L,%L,''warehouse'',now())',c,f),'FORBIDDEN');
  perform pg_temp.expect_error(format('select public.set_role_preview(%L,''owner'')',c),'FORBIDDEN');
 end loop;
 foreach actor in array array[f,w] loop
  perform set_config('request.jwt.claim.sub',actor::text,true); perform public.membership_heartbeat(c);
  perform pg_temp.expect_error(format('select public.list_cost_materials(%L)',c),'FORBIDDEN');
 end loop;
 foreach actor in array array[bad,banned,anonymous,inactive,x] loop
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform pg_temp.expect_error(format('select public.membership_heartbeat(%L)',c),'FORBIDDEN');
 end loop;
 -- Revoked, unconfirmed and stale-authority invitations.
 perform set_config('request.jwt.claim.sub',o::text,true); inv:=public.invite_member(c,'new@team.invalid','factory'); perform public.revoke_invitation(inv);
 perform set_config('request.jwt.claim.sub',newcomer::text,true); r:=public.bootstrap_session();
 perform pg_temp.assert_true(r->'memberships'='[]'::jsonb,'revoked invitation cannot be accepted');
 perform set_config('request.jwt.claim.sub',o::text,true); inv:=public.invite_member(c,'new@team.invalid','factory');
 perform public.set_role_preview(c,'warehouse');
 perform set_config('request.jwt.claim.sub',newcomer::text,true); r:=public.bootstrap_session();
 perform pg_temp.assert_true(r->'memberships'='[]'::jsonb,'inviter effective owner preview authority rechecked');
 perform set_config('request.jwt.claim.sub',o::text,true); perform public.set_role_preview(c,'owner');
 execute 'reset role'; update auth.users set banned_until=now()+interval '1 day' where id=o; execute 'set local role authenticated';
 perform set_config('request.jwt.claim.sub',newcomer::text,true); r:=public.bootstrap_session();
 perform pg_temp.assert_true(r->'memberships'='[]'::jsonb,'stale inviter authority rejected after company lock');
 execute 'reset role'; update auth.users set banned_until=null where id=o; update auth.users set email_confirmed_at=null where id=newcomer; execute 'set local role authenticated';
 r:=public.bootstrap_session(); perform pg_temp.assert_true(r->>'email_verified'='false','unconfirmed cannot accept invitation');
 execute 'reset role'; update auth.users set email_confirmed_at=clock_timestamp(),deleted_at=clock_timestamp() where id=newcomer; execute 'set local role authenticated';
 r:=public.bootstrap_session(); perform pg_temp.assert_true(r->>'email_verified'='false' and r->'memberships'='[]'::jsonb,'deleted actor cannot accept invitation');
 execute 'reset role';
 perform pg_temp.assert_true(not has_function_privilege('anon','public.membership_heartbeat(uuid)','EXECUTE'),'anon heartbeat denied');
 perform pg_temp.assert_true(not has_function_privilege('anon','public.bootstrap_session()','EXECUTE'),'anon bootstrap denied');
 perform pg_temp.assert_true(not has_function_privilege('authenticated','public._team_lock(uuid,boolean)','EXECUTE'),'private lock denied');
 perform pg_temp.assert_true(not has_table_privilege('authenticated','public.member_presence','UPDATE'),'no direct presence update');
 perform pg_temp.assert_true(not has_table_privilege('authenticated','public.member_presence','DELETE'),'no direct presence delete');
 perform pg_temp.assert_true(not has_function_privilege('anon','public.owner_team_activity(uuid)','EXECUTE'),'anon owner activity denied');
 perform pg_temp.assert_true((select relrowsecurity from pg_class where oid='public.member_presence'::regclass),'presence RLS enabled');
end $test$;
rollback;