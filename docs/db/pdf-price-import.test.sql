-- Rollback-only isolated fixtures. Full applied core/price/costing/fictional/notification/deletion/team chain + pending PDF SQL.
begin;
do $$ begin
 if not exists(select 1 from pg_indexes where schemaname='public' and indexname='pdf_ai_user_window' and indexdef like '%(company_id, user_id, started_at)%') or not exists(select 1 from pg_indexes where schemaname='public' and indexname='pdf_ai_company_window' and indexdef like '%(company_id, started_at)%') or not exists(select 1 from pg_indexes where schemaname='public' and indexname='pdf_import_recent_receipts' and indexdef like '%(company_id, created_at DESC)%') then raise exception 'FAIL durable quota/receipt indexes'; end if;
end $$;
create function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception 'FAIL: %',label; end if; end $$;
create function pg_temp.expect_error(statement text,expected text) returns void language plpgsql as $$ declare h text; begin
 begin execute statement; exception when sqlstate 'P0001' then get stacked diagnostics h=PG_EXCEPTION_HINT; if h=expected then return; end if; raise; when insufficient_privilege then if expected='ACL' then return; end if; raise; end;
 raise exception 'FAIL expected %: %',expected,statement;
end $$;
do $test$
declare c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); f uuid:=gen_random_uuid(); w uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); bad uuid:=gen_random_uuid(); banned uuid:=gen_random_uuid(); anonuser uuid:=gen_random_uuid(); inactive uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); second uuid:=gen_random_uuid(); material uuid:=gen_random_uuid(); actor uuid; payload jsonb; receipt jsonb; k integer; n integer; cursor_id bigint; hash text:=repeat('a',64); expenses jsonb:='{"labor":0,"finishing":0,"accessories":0,"packing":0,"transport":0,"overhead":0}';
begin
 insert into auth.users(id,email,email_confirmed_at) values(o,'owner@pdf.invalid',now()),(a,'accountant@pdf.invalid',now()),(f,'factory@pdf.invalid',now()),(w,'warehouse@pdf.invalid',now()),(outsider,'other@pdf.invalid',now()),(bad,'unconfirmed@pdf.invalid',null),(banned,'banned@pdf.invalid',now()),(anonuser,'anonymous@pdf.invalid',now()),(inactive,'inactive@pdf.invalid',now());
 update auth.users set banned_until=now()+interval '1 day' where id=banned; update auth.users set is_anonymous=true where id=anonuser;
 insert into public.companies(id,name,owner_user_id) values(c,'__pdf_fixture__',o),(d,'__pdf_foreign__',outsider);
 insert into public.company_members(company_id,user_id,email,role,active) values(c,o,'owner@pdf.invalid','owner',true),(c,a,'accountant@pdf.invalid','accountant',true),(c,f,'factory@pdf.invalid','factory',true),(c,w,'warehouse@pdf.invalid','warehouse',true),(d,outsider,'other@pdf.invalid','owner',true),(c,bad,'unconfirmed@pdf.invalid','accountant',true),(c,banned,'banned@pdf.invalid','accountant',true),(c,anonuser,'anonymous@pdf.invalid','accountant',true),(c,inactive,'inactive@pdf.invalid','accountant',false);
 perform set_config('request.jwt.claim.sub',o::text,true); execute 'set local role authenticated';
 perform pg_temp.assert_true(public.pdf_import_authorize(c)->>'role'='owner','verified owner');
 payload:=jsonb_build_array(jsonb_build_object('item_key',null,'name','Synthetic shelf','cost_piastres',0,'selling_piastres',21000,'cost_version',0,'selling_version',0,'page',1));
 receipt:=public.commit_pdf_price_import(c,req,hash,'fictional.pdf',payload); k:=(receipt->'rows'->0->>'item_key')::integer;
 perform pg_temp.assert_true(k=27,'company allocated custom key, not page ID');
 perform pg_temp.assert_true(public.commit_pdf_price_import(c,req,hash,'fictional.pdf',payload)=receipt,'exact retry returns immutable receipt');
 perform pg_temp.assert_true(jsonb_array_length(public.list_cost_price_events(c))=0,'creation unknown previous is NOT increase from zero');
 perform pg_temp.assert_true((public.list_pdf_piece_catalog(c)->'declared'->0->>'cost_piastres')::bigint=0,'explicit zero declared cost');
 perform pg_temp.expect_error(format('select public.commit_pdf_price_import(%L,%L,%L,''different.pdf'',%L::jsonb)',c,req,hash,payload),'CONFLICT');
 perform pg_temp.expect_error(format('select public.set_price_list_price(%L,999,1,0)',c),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.set_piece_cost(%L,999,0,''[]'',%L::jsonb)',c,expenses),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.set_price_list_price(%L,%s,1,0)',d,k),'FORBIDDEN');
 perform public.set_piece_cost(c,k,0,'[]',expenses);
 perform pg_temp.assert_true((public.list_piece_costs(c)->0->>'item_key')::integer=k,'custom recipe supported');
 payload:=jsonb_build_array(jsonb_build_object('item_key',k,'name','Synthetic shelf','cost_piastres',12550,'selling_piastres',22000,'cost_version',1,'selling_version',1,'page',1));
 perform public.commit_pdf_price_import(c,second,hash,'fictional.pdf',payload);
 perform pg_temp.assert_true(jsonb_array_length(public.list_cost_price_events(c))=2,'later selling and reported cost each emit actual differences');
 perform pg_temp.assert_true(exists(select 1 from jsonb_array_elements(public.list_price_notifications(c)->'items') e where e->>'kind'='reported_cost' and e->>'piece_name'='Synthetic shelf'),'declared cost notification kind and custom name');
 cursor_id:=(public.list_price_notifications(c)->>'latest_observed_id')::bigint; perform public.mark_price_notifications_read(c,cursor_id);
 payload:=jsonb_build_array(jsonb_build_object('item_key',k,'name','Synthetic shelf','cost_piastres',12550,'selling_piastres',22000,'cost_version',2,'selling_version',2,'page',1));
 perform public.commit_pdf_price_import(c,gen_random_uuid(),hash,'fictional.pdf',payload);
 perform pg_temp.assert_true(jsonb_array_length(public.list_cost_price_events(c))=2,'unchanged values skip events');
 perform pg_temp.assert_true((public.list_price_notifications(c)->>'cursor')::bigint=cursor_id,'cursor preserved');
 perform pg_temp.assert_true((public.list_piece_costs(c)->0->>'version')::integer=1,'import never overwrites detailed recipe');
 -- Earlier successful rows roll back if a later row conflicts.
 payload:=jsonb_build_array(jsonb_build_object('item_key',null,'name','Must rollback','cost_piastres',1,'selling_piastres',1,'cost_version',0,'selling_version',0,'page',1),jsonb_build_object('item_key',k,'name','Synthetic shelf','cost_piastres',2,'selling_piastres',2,'cost_version',0,'selling_version',0,'page',1));
 perform pg_temp.expect_error(format('select public.commit_pdf_price_import(%L,%L,%L,''fictional.pdf'',%L::jsonb)',c,gen_random_uuid(),hash,payload),'CONFLICT');
 perform pg_temp.assert_true(not exists(select 1 from public.custom_pieces where company_id=c and name='Must rollback'),'atomic all rows rollback');
 perform pg_temp.expect_error(format('select public.commit_pdf_price_import(%L,%L,%L,''fictional.pdf'',''[{"item_key":null,"name":"Synthetic shelf","cost_piastres":1,"selling_piastres":1,"cost_version":0,"selling_version":0,"page":1}]'')',c,gen_random_uuid(),hash),'INVALID_INPUT');
 perform pg_temp.expect_error(format('update public.piece_declared_cost_revisions set cost_piastres=0 where company_id=%L',c),'ACL');
 perform pg_temp.expect_error(format('insert into public.custom_pieces(company_id,item_key,name,actor_id) values(%L,900,''hack'',%L)',c,o),'ACL');
 perform public.reserve_pdf_analysis(c,gen_random_uuid(),hash); perform public.reserve_pdf_analysis(c,gen_random_uuid(),hash);
 perform pg_temp.expect_error(format('select public.reserve_pdf_analysis(%L,%L,%L)',c,gen_random_uuid(),hash),'RATE_LIMIT');
 perform public.pause_pdf_analysis(c,'quota'); perform pg_temp.expect_error(format('select public.reserve_pdf_analysis(%L,%L,%L)',c,gen_random_uuid(),hash),'AI_PAUSED'); perform public.resume_pdf_analysis(c);
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform pg_temp.assert_true(public.pdf_import_authorize(c)->>'role'='accountant','accountant allowed');
 perform pg_temp.expect_error(format('select public.commit_pdf_price_import(%L,%L,%L,''fictional.pdf'',%L::jsonb)',c,req,hash,jsonb_build_array(jsonb_build_object('item_key',null,'name','Synthetic shelf','cost_piastres',0,'selling_piastres',21000,'cost_version',0,'selling_version',0,'page',1))),'CONFLICT');
 perform pg_temp.assert_true((public.list_price_notifications(c)->>'unread_count')::integer=2,'independent accountant cursor');
 foreach actor in array array[f,w,outsider,bad,banned,anonuser,inactive] loop
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform pg_temp.expect_error(format('select public.pdf_import_authorize(%L)',c),'FORBIDDEN');
 perform pg_temp.expect_error(format('select public.list_pdf_piece_catalog(%L)',c),'FORBIDDEN');
 perform pg_temp.expect_error(format('select public.commit_pdf_price_import(%L,%L,%L,''fictional.pdf'',''[]'')',c,gen_random_uuid(),hash),'FORBIDDEN');
 end loop;
 perform set_config('request.jwt.claim.sub',o::text,true); perform public.set_role_preview(c,'warehouse'); perform pg_temp.expect_error(format('select public.pdf_import_authorize(%L)',c),'FORBIDDEN'); perform public.set_role_preview(c,null);
 execute 'reset role';
 perform pg_temp.expect_error(format('update public.pdf_import_batches set filename=''tampered'' where company_id=%L',c),'IMMUTABLE');
 perform pg_temp.expect_error(format('delete from public.piece_declared_cost_revisions where company_id=%L',c),'IMMUTABLE');
 perform pg_temp.assert_true(not has_function_privilege('anon','public.commit_pdf_price_import(uuid,uuid,text,text,jsonb)','EXECUTE'),'anon RPC denied');
 perform pg_temp.assert_true(not has_function_privilege('authenticated','public._require_piece_key(uuid,integer)','EXECUTE'),'private helper denied');
end $test$;
rollback;
