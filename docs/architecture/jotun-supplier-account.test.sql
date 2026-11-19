-- Rollback-only verification for jotun-supplier-account.sql (requires Phase B projects reference first).
-- Synthetic auth.users/companies only; everything rolls back; never calls nextval/setval directly.
-- Identity values consumed inside the rolled-back transaction are not returned (normal PostgreSQL). NEVER run on the inherited backend.
begin;
create function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception 'FAIL: %',label; end if; end $$;
create function pg_temp.expect_error(statement text,expected text) returns void language plpgsql as $$ declare h text; begin
 begin execute statement; exception when sqlstate 'P0001' then get stacked diagnostics h=PG_EXCEPTION_HINT; if h=expected then return; end if; raise; when insufficient_privilege then if expected='ACL' then return; end if; raise; end;
 raise exception 'FAIL expected %: %',expected,statement;
end $$;
do $test$
declare c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); f uuid:=gen_random_uuid(); w uuid:=gen_random_uuid();
 outsider uuid:=gen_random_uuid(); bad uuid:=gen_random_uuid(); inactive uuid:=gen_random_uuid(); mat uuid:=gen_random_uuid(); proj uuid:=gen_random_uuid(); fproj uuid:=gen_random_uuid();
 r jsonb; acc jsonb; inv jsonb; pay jsonb; rev jsonb; req uuid; events_before integer; audits integer; actor uuid; today date; mv integer;
begin
 insert into auth.users(id,email,email_confirmed_at) values(o,'owner@sup.invalid',now()),(a,'acct@sup.invalid',now()),(f,'factory@sup.invalid',now()),(w,'wh@sup.invalid',now()),(outsider,'other@sup.invalid',now()),(bad,'unconfirmed@sup.invalid',null),(inactive,'inactive@sup.invalid',now());
 insert into public.companies(id,name,owner_user_id) values(c,'__sup_fixture__',o),(d,'__sup_foreign__',outsider);
 insert into public.company_members(company_id,user_id,email,role,active) values(c,o,'owner@sup.invalid','owner',true),(c,a,'acct@sup.invalid','accountant',true),(c,f,'factory@sup.invalid','factory',true),(c,w,'wh@sup.invalid','warehouse',true),(d,outsider,'other@sup.invalid','owner',true),(c,bad,'unconfirmed@sup.invalid','accountant',true),(c,inactive,'inactive@sup.invalid','accountant',false);
 -- Structure / ACL
 perform pg_temp.assert_true((select bool_and(relrowsecurity) from pg_class where oid in ('public.supplier_accounts'::regclass,'public.supplier_ledger_entries'::regclass)),'RLS enabled');
 perform pg_temp.assert_true(not has_table_privilege('authenticated','public.supplier_accounts','INSERT,UPDATE,DELETE') and not has_table_privilege('authenticated','public.supplier_ledger_entries','INSERT,UPDATE,DELETE') and not has_table_privilege('anon','public.supplier_ledger_entries','SELECT') and not has_table_privilege('anon','public.supplier_accounts','SELECT'),'no client writes, no anon reads');
 perform pg_temp.assert_true(not has_function_privilege('anon','public.supplier_record(uuid,text,uuid,integer,text,text,date,bigint,text,text,uuid)','EXECUTE') and not has_function_privilege('anon','public.set_cost_material_supplier(uuid,uuid,text,text,bigint,integer,text)','EXECUTE') and has_function_privilege('authenticated','public.supplier_reverse(uuid,text,uuid,integer,uuid,text)','EXECUTE'),'RPCs authenticated only');
 perform pg_temp.assert_true(not has_function_privilege('authenticated','public._supplier_post(uuid,integer,text,text,date,bigint,bigint,text,uuid,uuid,uuid,text,text)','EXECUTE') and not has_function_privilege('authenticated','public._supplier_replay(uuid,uuid,text)','EXECUTE'),'private helpers denied');
 perform pg_temp.assert_true((select bool_and(p.proconfig @> array['search_path=""']) from pg_proc p where p.proname in ('set_cost_material_supplier','_supplier_today','_supplier_entry_json','_supplier_replay','_supplier_post','supplier_account','supplier_initialize','supplier_record','supplier_reverse','_supplier_account_no_delete')),'fixed empty search_path');
 perform pg_temp.assert_true(not exists(select 1 from pg_class where relkind='S' and relnamespace='public'::regnamespace and relname like 'supplier%'),'no new sequences');
 perform pg_temp.assert_true((select pg_get_functiondef('public.set_cost_material(uuid,uuid,text,text,bigint,integer)'::regprocedure) not like '%supplier%'),'legacy writer body untouched');

 perform set_config('request.jwt.claim.sub',o::text,true); execute 'set local role authenticated';
 today:=(statement_timestamp() at time zone 'Africa/Cairo')::date;
 events_before:=(select count(*) from public.cost_price_events where company_id=c);
 -- C1 material association
 r:=public.set_cost_material(c,mat,'Synthetic paint','litre',5000,0);
 perform pg_temp.assert_true(r->'supplier_key'='null'::jsonb,'legacy create stays NULL');
 r:=public.set_cost_material_supplier(c,mat,'Synthetic paint','litre',5000,1,'jotun');
 perform pg_temp.assert_true(r->>'supplier_key'='jotun' and (r->>'version')::int=2 and r->>'id'=mat::text and r->>'company_id'=c::text,'link-only edit advances version exactly once');
 perform pg_temp.assert_true((select count(*) from public.cost_price_events where company_id=c)=events_before,'no fake price event when amount unchanged');
 perform pg_temp.assert_true((select count(*) from public.audit_logs where company_id=c and action='cost_material.saved')=2,'one material audit per save');
 r:=public.set_cost_material(c,mat,'Synthetic paint','litre',6000,2);
 perform pg_temp.assert_true(r->>'supplier_key'='jotun' and (r->>'version')::int=3,'old client edit preserves link');
 perform pg_temp.assert_true((select count(*) from public.cost_price_events where company_id=c)=events_before+1,'real price change still emits one event');
 r:=public.set_cost_material_supplier(c,mat,'Synthetic paint','litre',6000,3,null);
 perform pg_temp.assert_true(r->'supplier_key'='null'::jsonb and (r->>'version')::int=4,'unlink');
 perform pg_temp.expect_error(format('select public.set_cost_material_supplier(%L,%L,''Synthetic paint'',''litre'',6000,4,''other'')',c,mat),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.set_cost_material_supplier(%L,%L,''Synthetic paint'',''litre'',6000,3,''jotun'')',c,mat),'CONFLICT');
 perform pg_temp.assert_true((select version from public.cost_materials where company_id=c and id=mat)=4,'failed calls change nothing');
 perform pg_temp.assert_true(exists(select 1 from jsonb_array_elements(public.list_cost_materials(c)) m where m->>'id'=mat::text and m ? 'supplier_key'),'list exposes optional field');
 events_before:=(select count(*) from public.cost_price_events where company_id=c);

 -- C2 uninitialised: unknown, not zero
 acc:=public.supplier_account(c,'jotun');
 perform pg_temp.assert_true(acc->>'initialized'='false' and acc->'balance_piastres'='null'::jsonb and (acc->>'version')::int=0,'missing account is unknown');
 perform pg_temp.assert_true((select count(*) from public.supplier_accounts where company_id=c)=0,'reading creates nothing');
 perform pg_temp.expect_error(format('select public.supplier_record(%L,''jotun'',%L,1,''invoice'',''INV-1'',%L,100,null,null,null)',c,gen_random_uuid(),today),'CONFLICT');
 perform pg_temp.expect_error(format('select public.supplier_initialize(%L,''jotun'',%L,''owed'',100,%L,null)',c,gen_random_uuid(),today+1),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.supplier_initialize(%L,''jotun'',%L,''owed'',-1,%L,null)',c,gen_random_uuid(),today),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.supplier_initialize(%L,''jotun'',%L,''sideways'',1,%L,null)',c,gen_random_uuid(),today),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.supplier_initialize(%L,''other'',%L,''owed'',1,%L,null)',c,gen_random_uuid(),today),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.supplier_initialize(%L,''jotun'',%L,''owed'',10000000001,%L,null)',c,gen_random_uuid(),today),'INVALID_INPUT');
 -- Signed opening as credit (negative), opening date boundary
 req:=gen_random_uuid();
 r:=public.supplier_initialize(c,'jotun',req,'credit',20000,today-10,'Synthetic opening');
 perform pg_temp.assert_true((r->>'delta_piastres')::bigint=-20000 and (r->>'balance_after_piastres')::bigint=-20000 and (r->>'ordinal')::int=1 and r->>'kind'='opening' and r->>'replayed'='false','signed credit opening');
 perform pg_temp.assert_true(public.supplier_initialize(c,'jotun',req,'credit',20000,today-10,'Synthetic opening')->>'replayed'='true','exact replay returns receipt');
 perform pg_temp.expect_error(format('select public.supplier_initialize(%L,''jotun'',%L,''owed'',20000,%L,null)',c,req,today-10),'CONFLICT');
 perform pg_temp.expect_error(format('select public.supplier_initialize(%L,''jotun'',%L,''owed'',0,%L,null)',c,gen_random_uuid(),today),'CONFLICT');
 perform pg_temp.assert_true((select count(*) from public.supplier_ledger_entries where company_id=c)=1,'opening recorded once');
 perform pg_temp.expect_error(format('select public.supplier_record(%L,''jotun'',%L,1,''invoice'',''INV-0'',%L,100,null,null,null)',c,gen_random_uuid(),today-11),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.supplier_record(%L,''jotun'',%L,1,''invoice'',''INV-0'',%L,100,null,null,null)',c,gen_random_uuid(),today+1),'INVALID_INPUT');
 -- Invoice + (server-derived) and backdated document date keeps posting order
 inv:=public.supplier_record(c,'jotun',gen_random_uuid(),1,'invoice','INV-1',today-10,150000,null,'Synthetic invoice',null);
 perform pg_temp.assert_true((inv->>'delta_piastres')::bigint=150000 and (inv->>'balance_after_piastres')::bigint=130000 and (inv->>'ordinal')::int=2,'invoice increases owed');
 perform pg_temp.expect_error(format('select public.supplier_record(%L,''jotun'',%L,1,''invoice'',''INV-2'',%L,1,null,null,null)',c,gen_random_uuid(),today),'CONFLICT');
 perform pg_temp.expect_error(format('select public.supplier_record(%L,''jotun'',%L,2,''invoice'',null,%L,1,null,null,null)',c,gen_random_uuid(),today),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.supplier_record(%L,''jotun'',%L,2,''invoice'',''X'',%L,0,null,null,null)',c,gen_random_uuid(),today),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.supplier_record(%L,''jotun'',%L,2,''payment'',''X'',%L,5,''owed'',null,null)',c,gen_random_uuid(),today),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.supplier_record(%L,''jotun'',%L,2,''refund'',''X'',%L,5,null,null,null)',c,gen_random_uuid(),today),'INVALID_INPUT');
 -- Payment − with overpayment giving credit; project links validated same-company
 execute 'reset role';
 insert into public.projects(company_id,id,version,created_by,updated_by) values(c,proj,1,o,o),(d,fproj,1,outsider,outsider);
 execute 'set local role authenticated';
 perform pg_temp.expect_error(format('select public.supplier_record(%L,''jotun'',%L,2,''payment'',''PAY-X'',%L,10,null,null,%L)',c,gen_random_uuid(),today,fproj),'INVALID_INPUT');
 pay:=public.supplier_record(c,'jotun',gen_random_uuid(),2,'payment','PAY-1',today-12+3,200000,null,null,proj);
 perform pg_temp.assert_true((pay->>'delta_piastres')::bigint=-200000 and (pay->>'balance_after_piastres')::bigint=-70000 and pay->>'project_id'=proj::text,'overpayment yields credit');
 -- Adjustment (opening correction path) requires reason + direction
 perform pg_temp.expect_error(format('select public.supplier_record(%L,''jotun'',%L,3,''adjustment'',null,%L,5000,''owed'',null,null)',c,gen_random_uuid(),today),'INVALID_INPUT');
 r:=public.supplier_record(c,'jotun',gen_random_uuid(),3,'adjustment',null,today-10,5000,'owed','Opening was understated',null);
 perform pg_temp.assert_true((r->>'balance_after_piastres')::bigint=-65000 and (r->>'ordinal')::int=4,'opening adjustment keeps history');
 -- Reversal once; reversal-of-reversal and opening reversal rejected; tenant-bound target
 req:=gen_random_uuid();
 rev:=public.supplier_reverse(c,'jotun',req,4,(inv->>'id')::uuid,'Entered on wrong supplier');
 perform pg_temp.assert_true((rev->>'delta_piastres')::bigint=-150000 and (rev->>'balance_after_piastres')::bigint=-215000 and rev->>'reverses_id'=inv->>'id' and (rev->>'document_date')::date=today,'full opposite reversal');
 perform pg_temp.assert_true(public.supplier_reverse(c,'jotun',req,4,(inv->>'id')::uuid,'Entered on wrong supplier')->>'replayed'='true','reversal replay');
 perform pg_temp.expect_error(format('select public.supplier_reverse(%L,''jotun'',%L,5,%L,''again please'')',c,gen_random_uuid(),inv->>'id'),'CONFLICT');
 perform pg_temp.expect_error(format('select public.supplier_reverse(%L,''jotun'',%L,5,%L,''undo undo'')',c,gen_random_uuid(),rev->>'id'),'IMMUTABLE');
 perform pg_temp.expect_error(format('select public.supplier_reverse(%L,''jotun'',%L,5,%L,''undo opening'')',c,gen_random_uuid(),(select id from public.supplier_ledger_entries where company_id=c and ordinal=1)),'IMMUTABLE');
 perform pg_temp.expect_error(format('select public.supplier_reverse(%L,''jotun'',%L,5,%L,''x'')',c,gen_random_uuid(),pay->>'id'),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.supplier_reverse(%L,''jotun'',%L,5,%L,''missing'')',c,gen_random_uuid(),gen_random_uuid()),'INVALID_INPUT');
 -- Running balance consistency by posting ordinal + statement read/pagination
 perform pg_temp.assert_true((select bool_and(e.balance_after_piastres=s.run) from public.supplier_ledger_entries e join (select id,sum(delta_piastres) over(order by ordinal) run from public.supplier_ledger_entries where company_id=c) s using(id)),'running balance by ordinal');
 acc:=public.supplier_account(c,'jotun',null,2);
 perform pg_temp.assert_true(acc->>'initialized'='true' and (acc->>'balance_piastres')::bigint=-215000 and (acc->>'version')::int=5 and jsonb_array_length(acc->'entries')=2 and acc->>'has_more'='true' and (acc->'entries'->0->>'ordinal')::int=5,'statement page');
 perform pg_temp.assert_true((public.supplier_account(c,'jotun',4,50)->'entries'->0->>'ordinal')::int=3,'pagination before ordinal');
 perform pg_temp.assert_true(public.supplier_account(c,'jotun',null,50)->'entries'->3->>'reversed_by'=rev->>'id','reversed_by exposed');
 perform pg_temp.assert_true((select count(*) from public.audit_logs where company_id=c and action like 'supplier.%')=5,'one audit per entry');
 perform pg_temp.assert_true((select count(*) from public.cost_price_events where company_id=c)=events_before,'ledger emits no price events');
 perform pg_temp.assert_true((select price_piastres from public.cost_materials where company_id=c and id=mat)=6000,'ledger never changes material prices');
 perform pg_temp.assert_true(exists(select 1 from jsonb_array_elements(public.owner_team_activity(c)->'members') m where m->'latest_action'->>'action'='supplier.reversal_recorded' and m->'latest_action'->>'entity_name' like 'جوتن — عكس%'),'owner activity shows supplier action');
 -- Signed cap
 perform pg_temp.expect_error(format('select public.supplier_record(%L,''jotun'',%L,5,''invoice'',''BIG'',%L,10000000001,null,null,null)',c,gen_random_uuid(),today),'INVALID_INPUT');
 -- Explicit zero opening on another company
 execute 'reset role'; perform set_config('request.jwt.claim.sub',outsider::text,true); execute 'set local role authenticated';
 r:=public.supplier_initialize(d,'jotun',gen_random_uuid(),'owed',0,today,null);
 perform pg_temp.assert_true((public.supplier_account(d,'jotun')->>'balance_piastres')::bigint=0 and public.supplier_account(d,'jotun')->>'initialized'='true','explicit zero is known');
 perform pg_temp.expect_error(format('select public.supplier_account(%L,''jotun'')',c),'FORBIDDEN');
 perform pg_temp.expect_error(format('select public.supplier_reverse(%L,''jotun'',%L,2,%L,''cross tenant'')',d,gen_random_uuid(),pay->>'id'),'INVALID_INPUT');
 -- Accountant allowed; owner preview to factory denied
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform pg_temp.assert_true(public.supplier_record(c,'jotun',gen_random_uuid(),5,'payment',null,today,1,null,null,null)->>'ordinal'='6','accountant writes');
 -- A different authorized actor reusing the owner's request UUID with the identical payload is a CONFLICT, not a replay; nothing changes
 perform pg_temp.expect_error(format('select public.supplier_reverse(%L,''jotun'',%L,4,%L,''Entered on wrong supplier'')',c,req,inv->>'id'),'CONFLICT');
 execute 'reset role';
 perform pg_temp.assert_true((select version from public.supplier_accounts where company_id=c)=6 and (select count(*) from public.supplier_ledger_entries where company_id=c)=6 and (select count(*) from public.audit_logs where company_id=c and action like 'supplier.%')=6,'cross-actor reuse atomic no-op'); execute 'set local role authenticated';
 -- Resulting SIGNED balance bound (each amount within cap): positive and negative edges, rejected atomically
 execute 'reset role'; update public.supplier_accounts set balance_piastres=9007199254740991-5 where company_id=c; audits:=(select count(*) from public.audit_logs where company_id=c); execute 'set local role authenticated';
 perform pg_temp.expect_error(format('select public.supplier_record(%L,''jotun'',%L,6,''invoice'',''EDGE+'',%L,6,null,null,null)',c,gen_random_uuid(),today),'INVALID_INPUT');
 execute 'reset role';
 perform pg_temp.assert_true((select version=6 and balance_piastres=9007199254740986 from public.supplier_accounts where company_id=c) and (select count(*) from public.supplier_ledger_entries where company_id=c)=6 and (select count(*) from public.audit_logs where company_id=c)=audits,'positive overflow atomic reject'); execute 'set local role authenticated';
 r:=public.supplier_record(c,'jotun',gen_random_uuid(),6,'invoice','EDGE+',today,5,null,null,null);
 perform pg_temp.assert_true((r->>'balance_after_piastres')::bigint=9007199254740991 and (r->>'ordinal')::int=7,'positive max reachable exactly');
 execute 'reset role'; update public.supplier_accounts set balance_piastres=-9007199254740991+5 where company_id=c; audits:=(select count(*) from public.audit_logs where company_id=c); execute 'set local role authenticated';
 perform pg_temp.expect_error(format('select public.supplier_record(%L,''jotun'',%L,7,''payment'',''EDGE-'',%L,6,null,null,null)',c,gen_random_uuid(),today),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.supplier_record(%L,''jotun'',%L,7,''adjustment'',null,%L,6,''credit'',''edge credit'',null)',c,gen_random_uuid(),today-10),'INVALID_INPUT');
 execute 'reset role';
 perform pg_temp.assert_true((select version=7 and balance_piastres=-9007199254740986 from public.supplier_accounts where company_id=c) and (select count(*) from public.supplier_ledger_entries where company_id=c)=7 and (select count(*) from public.audit_logs where company_id=c)=audits,'negative overflow atomic reject'); execute 'set local role authenticated';
 r:=public.supplier_record(c,'jotun',gen_random_uuid(),7,'payment','EDGE-',today,5,null,null,null);
 perform pg_temp.assert_true((r->>'balance_after_piastres')::bigint=-9007199254740991,'negative max reachable exactly');
 execute 'reset role'; update public.company_members set preview_role='factory' where company_id=c and user_id=o;
 perform set_config('request.jwt.claim.sub',o::text,true); execute 'set local role authenticated';
 perform pg_temp.expect_error(format('select public.supplier_account(%L,''jotun'')',c),'FORBIDDEN');
 perform pg_temp.expect_error(format('select public.supplier_record(%L,''jotun'',%L,8,''payment'',null,%L,1,null,null,null)',c,gen_random_uuid(),today),'FORBIDDEN');
 perform pg_temp.expect_error(format('select public.set_cost_material_supplier(%L,%L,''Synthetic paint'',''litre'',6000,4,''jotun'')',c,mat),'FORBIDDEN');
 execute 'reset role'; update public.company_members set preview_role=null where company_id=c and user_id=o; execute 'set local role authenticated';
 foreach actor in array array[f,w,outsider,bad,inactive] loop
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform pg_temp.expect_error(format('select public.supplier_account(%L,''jotun'')',c),'FORBIDDEN');
  perform pg_temp.expect_error(format('select public.supplier_record(%L,''jotun'',%L,8,''invoice'',''Z'',%L,1,null,null,null)',c,gen_random_uuid(),today),'FORBIDDEN');
  perform pg_temp.expect_error(format('select public.supplier_reverse(%L,''jotun'',%L,8,%L,''nope nope'')',c,gen_random_uuid(),pay->>'id'),'FORBIDDEN');
  perform pg_temp.assert_true((select count(*) from public.supplier_ledger_entries where company_id=c)=0 and (select count(*) from public.supplier_accounts where company_id=c)=0,'RLS hides ledger');
 end loop;
 perform set_config('request.jwt.claim.sub','',true);
 perform pg_temp.expect_error(format('select public.supplier_account(%L,''jotun'')',c),'NOT_AUTHENTICATED');
 execute 'reset role'; execute 'set local role anon';
 perform pg_temp.expect_error(format('select public.supplier_account(%L,''jotun'')',c),'ACL');
 execute 'reset role';
 perform pg_temp.expect_error(format('update public.supplier_ledger_entries set amount_piastres=1 where company_id=%L',c),'IMMUTABLE');
 perform pg_temp.expect_error(format('delete from public.supplier_ledger_entries where company_id=%L',c),'IMMUTABLE');
 perform pg_temp.expect_error(format('delete from public.supplier_accounts where company_id=%L',c),'IMMUTABLE');
 raise notice 'Jotun supplier PASS: cross-actor replay conflict, signed balance edges atomic, material link/version/compat, unknown vs zero, signed opening, invoices/payments/credit, running balance, replay/conflict, stale version, dates/caps, reversal rules, opening adjustment, immutability, ACL/RLS, roles, preview, tenants, no price events';
end $test$;
rollback;
