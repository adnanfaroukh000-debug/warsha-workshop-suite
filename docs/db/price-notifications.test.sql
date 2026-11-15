-- Rollback-only LOCAL/EXTERNAL review suite. Requires core + price reference +
-- standalone + fictional follow-up + price-notifications.sql. NO ERP.
begin;
create function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception 'FAIL: %',label; end if; end $$;
create function pg_temp.expect_error(statement text,expected text) returns void language plpgsql as $$ declare h text; begin
 begin execute statement; exception when sqlstate 'P0001' then get stacked diagnostics h=PG_EXCEPTION_HINT; if h=expected then return; end if; raise; when insufficient_privilege then if expected='ACL' then return; end if; raise; end;
 raise exception 'FAIL expected %: %',expected,statement;
end $$;
do $test$
declare c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); w uuid:=gen_random_uuid(); f uuid:=gen_random_uuid(); x uuid:=gen_random_uuid(); bad uuid:=gen_random_uuid(); inactive uuid:=gen_random_uuid(); m uuid:=gen_random_uuid(); e bigint; later bigint; foreign_id bigint; r jsonb; actor uuid; p public.price_list_prices; n integer; begin
 insert into auth.users(id,email,email_confirmed_at) values(u,'notify-owner@fixture.invalid',now()),(a,'notify-account@fixture.invalid',now()),(w,'notify-warehouse@fixture.invalid',now()),(f,'notify-factory@fixture.invalid',now()),(x,'notify-other@fixture.invalid',now()),(bad,'notify-unconfirmed@fixture.invalid',null),(inactive,'notify-inactive@fixture.invalid',now());
 insert into public.companies(id,name,owner_user_id) values(c,'__notification__',u),(d,'__other_notification__',x);
 insert into public.company_members(company_id,user_id,email,role,active) values(c,u,'notify-owner@fixture.invalid','owner',true),(c,a,'notify-account@fixture.invalid','accountant',true),(c,w,'notify-warehouse@fixture.invalid','warehouse',true),(c,f,'notify-factory@fixture.invalid','factory',true),(c,bad,'notify-unconfirmed@fixture.invalid','accountant',true),(c,inactive,'notify-inactive@fixture.invalid','accountant',false),(d,x,'notify-other@fixture.invalid','owner',true);
 perform set_config('request.jwt.claim.sub',u::text,true); execute 'set local role authenticated';
 r:=public.list_price_notifications(c); perform pg_temp.assert_true((r->>'unread_count')::bigint=0 and r->'items'='[]','honest empty');
 r:=public.set_cost_material(c,m,'Notification wood','m2',10000,0); perform pg_temp.assert_true((public.list_price_notifications(c)->>'unread_count')::bigint=0,'material creation no event');
 p:=public.set_price_list_price(c,1,76200,0); perform pg_temp.assert_true((public.list_price_notifications(c)->>'unread_count')::bigint=0,'baseline same price no event');
 p:=public.set_price_list_price(c,1,80000,1); r:=public.list_price_notifications(c); e:=(r->>'latest_observed_id')::bigint;
 perform pg_temp.assert_true((r->>'unread_count')::bigint=1 and r->'items'->0->>'direction'='increase' and (r->'items'->0->>'previous_piastres')::bigint=76200,'selling increase exact');
 r:=public.set_cost_material(c,m,'Notification wood','m2',0,1); later:=(public.list_price_notifications(c)->>'latest_observed_id')::bigint;
 perform pg_temp.assert_true(public.list_price_notifications(c)->'items'->0->>'material_name'='Notification wood' and public.list_price_notifications(c)->'items'->0->>'direction'='decrease','named material decrease');
 r:=public.mark_price_notifications_read(c,e); r:=public.list_price_notifications(c); perform pg_temp.assert_true((r->>'cursor')::bigint=e and (r->>'unread_count')::bigint=1,'late event not marked');
 r:=public.mark_price_notifications_read(c,0); perform pg_temp.assert_true((r->>'cursor')::bigint=e,'stale zero monotonic');
 r:=public.mark_price_notifications_read(c,later); r:=public.mark_price_notifications_read(c,e); perform pg_temp.assert_true((r->>'cursor')::bigint=later,'stale snapshot monotonic');
 perform pg_temp.assert_true((public.list_price_notifications(c)->>'unread_count')::bigint=0,'owner all read');
 perform set_config('request.jwt.claim.sub',a::text,true); perform pg_temp.assert_true((public.list_price_notifications(c)->>'unread_count')::bigint=2,'accountant independent');
 r:=public.mark_price_notifications_read(c,e); perform pg_temp.assert_true((select count(*)=1 from public.price_notification_reads where company_id=c),'self read only');
 perform pg_temp.expect_error(format('insert into public.price_notification_reads values(%L,%L,0)',c,a),'ACL');
 perform pg_temp.expect_error(format('update public.price_notification_reads set last_read_event_id=0 where company_id=%L',c),'ACL');
 perform pg_temp.expect_error(format('select public.mark_price_notifications_read(%L,-1)',c),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.mark_price_notifications_read(%L,9007199254740992)',c),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.mark_price_notifications_read(%L,9007199254740991)',c),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.mark_price_notifications_read(%L,null)',c),'INVALID_INPUT');
 perform set_config('request.jwt.claim.sub',x::text,true); p:=public.set_price_list_price(d,2,0,0); foreign_id:=(public.list_price_notifications(d)->>'latest_observed_id')::bigint;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform pg_temp.expect_error(format('select public.mark_price_notifications_read(%L,%s)',c,foreign_id),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.list_price_notifications(%L)',d),'FORBIDDEN');
 n:=(public.list_price_notifications(c)->>'unread_count')::integer;
 r:=public.set_cost_material(c,m,'Notification wood','m2',0,2); p:=public.set_price_list_price(c,1,80000,2);
 perform pg_temp.expect_error(format('select public.set_cost_material(%L,%L,''Notification wood'',''m2'',10,2)',c,m),'CONFLICT');
 perform pg_temp.expect_error(format('select public.set_price_list_price(%L,1,90000,2)',c),'CONFLICT');
 perform pg_temp.assert_true((public.list_price_notifications(c)->>'unread_count')::integer=n,'same price and failed/stale retry no events');
 for i in 1..21 loop p:=public.set_price_list_price(c,1,80000+i,2+i); end loop;
 r:=public.list_price_notifications(c); perform pg_temp.assert_true(jsonb_array_length(r->'items')=20 and (r->>'unread_count')::bigint=21,'twenty recent but full unread count');
 foreach actor in array array[w,f,x,bad,inactive] loop
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform pg_temp.expect_error(format('select public.list_price_notifications(%L)',c),'FORBIDDEN');
 perform pg_temp.expect_error(format('select public.mark_price_notifications_read(%L,%s)',c,e),'FORBIDDEN');
 perform pg_temp.assert_true((select count(*)=0 from public.price_notification_reads where company_id=c),'denied RLS');
 end loop;
 execute 'reset role'; update public.company_members set preview_role='warehouse' where company_id=c and user_id=u;
 perform set_config('request.jwt.claim.sub',u::text,true); execute 'set local role authenticated';
 perform pg_temp.expect_error(format('select public.list_price_notifications(%L)',c),'FORBIDDEN');
 perform pg_temp.expect_error(format('select public.mark_price_notifications_read(%L,%s)',c,e),'FORBIDDEN');
 execute 'reset role'; execute 'set local role anon';
 perform pg_temp.expect_error(format('select public.list_price_notifications(%L)',c),'ACL');
 perform pg_temp.expect_error(format('select public.mark_price_notifications_read(%L,0)',c),'ACL');
 perform pg_temp.expect_error('select * from public.price_notification_reads','ACL'); execute 'reset role';
 -- Exact safe maximum is accepted only when it is a real same-company event.
 insert into public.cost_price_events(id,company_id,kind,entity_key,previous_piastres,new_piastres,direction,actor_id) overriding system value values(9007199254740991,d,'selling','1',76200,80000,'increase',x);
 perform set_config('request.jwt.claim.sub',x::text,true); execute 'set local role authenticated';
 r:=public.mark_price_notifications_read(d,9007199254740991); perform pg_temp.assert_true(r->>'cursor'='9007199254740991','max cursor exact wire');
 execute 'reset role';
 raise notice 'Price notifications PASS: self/tenant/roles/ACL, monotonic snapshot cursor, late events, exact values, non-events, twenty-window, safe range';
end $test$;
rollback;