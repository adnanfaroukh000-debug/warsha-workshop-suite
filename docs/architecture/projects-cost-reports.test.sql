-- Rollback-only verification for projects-cost-reports.sql. Synthetic auth.users/companies only; everything rolls back.
-- Safe for root review on the external backend AFTER applying the reference: it never calls nextval/setval on
-- production sequences directly. NOTE: audit_logs/cost_price_events identity values consumed inside the rolled-back
-- transaction are not returned (normal PostgreSQL behaviour); no rows survive. NEVER run on the inherited backend.
begin;
create function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception 'FAIL: %',label; end if; end $$;
create function pg_temp.expect_error(statement text,expected text) returns void language plpgsql as $$ declare h text; begin
 begin execute statement; exception when sqlstate 'P0001' then get stacked diagnostics h=PG_EXCEPTION_HINT; if h=expected then return; end if; raise; when insufficient_privilege then if expected='ACL' then return; end if; raise; end;
 raise exception 'FAIL expected %: %',expected,statement;
end $$;
do $test$
declare c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); f uuid:=gen_random_uuid(); w uuid:=gen_random_uuid();
 outsider uuid:=gen_random_uuid(); bad uuid:=gen_random_uuid(); inactive uuid:=gen_random_uuid(); mat uuid:=gen_random_uuid(); proj uuid:=gen_random_uuid(); req uuid:=gen_random_uuid();
 hash text:=encode(sha256('fictional-projects'::bytea),'hex'); zero jsonb:='{"labor":0,"finishing":0,"accessories":0,"packing":0,"transport":0,"overhead":0}';
 lines jsonb; pv jsonb; fp1 text; pg jsonb; seen uuid[]:='{}'; ts timestamptz:='2026-01-01T00:00:00Z'; k2 integer; rev jsonb; again jsonb; k integer; events_before integer; audits integer; actor uuid; i integer; big jsonb:='[]'; cappv jsonb;
begin
 insert into auth.users(id,email,email_confirmed_at) values(o,'owner@proj.invalid',now()),(a,'acct@proj.invalid',now()),(f,'factory@proj.invalid',now()),(w,'wh@proj.invalid',now()),(outsider,'other@proj.invalid',now()),(bad,'unconfirmed@proj.invalid',null),(inactive,'inactive@proj.invalid',now());
 insert into public.companies(id,name,owner_user_id) values(c,'__proj_fixture__',o),(d,'__proj_foreign__',outsider);
 insert into public.company_members(company_id,user_id,email,role,active) values(c,o,'owner@proj.invalid','owner',true),(c,a,'acct@proj.invalid','accountant',true),(c,f,'factory@proj.invalid','factory',true),(c,w,'wh@proj.invalid','warehouse',true),(d,outsider,'other@proj.invalid','owner',true),(c,bad,'unconfirmed@proj.invalid','accountant',true),(c,inactive,'inactive@proj.invalid','accountant',false);
 perform pg_temp.assert_true((select bool_and(relrowsecurity) from pg_class where oid in ('public.projects'::regclass,'public.project_revisions'::regclass)),'RLS enabled');
 perform pg_temp.assert_true(not has_table_privilege('authenticated','public.projects','INSERT,UPDATE,DELETE') and not has_table_privilege('authenticated','public.project_revisions','INSERT,UPDATE,DELETE') and not has_table_privilege('anon','public.projects','SELECT') and not has_table_privilege('anon','public.project_revisions','SELECT'),'no direct client writes, no anon reads');
 perform pg_temp.assert_true(not has_function_privilege('anon','public.save_project_revision(uuid,uuid,integer,uuid,text,text,text,jsonb,text)','EXECUTE') and not has_function_privilege('anon','public.preview_project(uuid,jsonb)','EXECUTE') and not has_function_privilege('anon','public.piece_cost_report(uuid,integer)','EXECUTE') and has_function_privilege('authenticated','public.save_project_revision(uuid,uuid,integer,uuid,text,text,text,jsonb,text)','EXECUTE'),'public RPCs authenticated only');
 perform pg_temp.assert_true(not has_function_privilege('authenticated','public._project_resolve(uuid,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public._project_piece(uuid,integer)','EXECUTE') and not has_function_privilege('anon','public._project_resolve(uuid,jsonb)','EXECUTE'),'private helpers denied');
 perform pg_temp.assert_true((select bool_and(p.proconfig @> array['search_path=""']) from pg_proc p where p.proname in ('_project_piece','_project_resolve','_project_revision_json','preview_project','save_project_revision','list_projects','get_project_revision','piece_cost_report')),'fixed empty search_path');
 perform pg_temp.assert_true(not exists(select 1 from pg_class where relkind='S' and relnamespace='public'::regnamespace and relname like 'project%'),'no new sequences');
 perform set_config('request.jwt.claim.sub',o::text,true); execute 'set local role authenticated';
 -- No recipe yet: recipe source is UNKNOWN (never 0); original fictional default selling is labelled.
 pv:=public.preview_project(c,'[{"item_key":1,"quantity":2,"cost_source":"recipe"}]');
 perform pg_temp.assert_true(pv->'cost_total_piastres'='null'::jsonb and (pv->>'cost_unknown_count')::int=1 and (pv->>'cost_known_piastres')::bigint=0,'missing recipe stays unknown');
 perform pg_temp.assert_true((pv->>'selling_total_piastres')::bigint=152400 and pv->'lines'->0->>'selling_basis'='fictional_default','selling 762 EGP x2, fictional default');
 perform public.set_cost_material(c,mat,'Synthetic board','board',100000,0);
 perform public.set_piece_cost(c,1,0,jsonb_build_array(jsonb_build_object('material_id',mat,'material_version',1,'quantity_micros',1500000,'unit','board')),zero||'{"labor":5000}');
 perform public.set_piece_cost(c,2,0,'[]',zero);
 lines:='[{"item_key":1,"quantity":3,"cost_source":"recipe"},{"item_key":2,"quantity":4,"cost_source":"recipe"}]';
 pv:=public.preview_project(c,lines);
 perform pg_temp.assert_true((pv->>'cost_total_piastres')::bigint=465000 and (pv->'lines'->1->>'line_cost_piastres')::bigint=0 and (pv->>'cost_unknown_count')::int=0,'1550 EGP x3 + explicit zero x4 = 4650 EGP, zero valid');
 perform pg_temp.assert_true(pv->'lines'->0->'cost_evidence'->'current_lines'->0->>'price_piastres'='100000' and pv->'lines'->0->'available_sources'->>'declared_pdf'='false','current material evidence captured');
 -- Explicit unknown choice keeps total incomplete even when a recipe exists.
 perform pg_temp.assert_true(public.preview_project(c,'[{"item_key":1,"quantity":1,"cost_source":"unknown"}]')->'cost_total_piastres'='null'::jsonb,'explicit unknown');
 perform pg_temp.assert_true(public.preview_project(c,'[{"item_key":1,"quantity":1,"cost_source":"declared_pdf"}]')->'cost_total_piastres'='null'::jsonb,'no declared cost is unknown, never recipe fallback');
 select count(*) into events_before from public.cost_price_events where company_id=c;
 fp1:=pv->>'fingerprint';
 perform pg_temp.assert_true(fp1 ~ '^[a-f0-9]{64}$','SHA-256 fingerprint');
 rev:=public.save_project_revision(c,proj,0,req,'  Synthetic booth  ','note','jotun',lines,pv->>'fingerprint');
 perform pg_temp.assert_true((rev->>'version')::int=1 and rev->>'name'='Synthetic booth' and rev->>'supplier_key'='jotun' and (rev->>'cost_total_piastres')::bigint=465000 and not (rev ? 'request_hash'),'saved revision 1');
 again:=public.save_project_revision(c,proj,0,req,'Synthetic booth','note','jotun',lines,pv->>'fingerprint');
 perform pg_temp.assert_true((again->>'replayed')::boolean and (again-'replayed')=(rev-'replayed'),'identical retry returns same revision');
 select count(*) into audits from public.audit_logs where company_id=c and action='project.revision_saved';
 perform pg_temp.assert_true(audits=1,'one audit per new revision');
 perform pg_temp.assert_true((select count(*) from public.cost_price_events where company_id=c)=events_before,'saving project creates no price events/notifications');
 perform pg_temp.expect_error(format('select public.save_project_revision(%L,%L,0,%L,''Other name'',null,null,%L::jsonb,%L)',c,proj,req,lines,pv->>'fingerprint'),'CONFLICT');
 perform pg_temp.expect_error(format('select public.save_project_revision(%L,%L,0,%L,''X'',null,null,%L::jsonb,%L)',c,proj,gen_random_uuid(),lines,pv->>'fingerprint'),'CONFLICT');
 -- Material repricing: old fingerprint is STALE; stored revision is not rewritten.
 perform public.set_cost_material(c,mat,'Synthetic board','board',120000,1);
 perform pg_temp.expect_error(format('select public.save_project_revision(%L,%L,1,%L,''Synthetic booth'',null,null,%L::jsonb,%L)',c,proj,gen_random_uuid(),lines,pv->>'fingerprint'),'STALE');
 perform pg_temp.assert_true((public.get_project_revision(c,proj,1)->>'cost_total_piastres')::bigint=465000,'saved snapshot immutable after repricing');
 pv:=public.preview_project(c,lines);
 perform pg_temp.assert_true((pv->>'cost_total_piastres')::bigint=555000,'fresh preview uses current material price ((1800+50)x3)');
 -- Selling change alone also makes the fingerprint stale (recipe version unchanged).
 perform public.set_price_list_price(c,1,80000,0);
 perform pg_temp.expect_error(format('select public.save_project_revision(%L,%L,1,%L,''Synthetic booth'',null,null,%L::jsonb,%L)',c,proj,gen_random_uuid(),lines,pv->>'fingerprint'),'STALE');
 pv:=public.preview_project(c,lines);
 perform pg_temp.assert_true(pv->'lines'->0->>'selling_basis'='override' and (pv->'lines'->0->>'selling_version')::int=1,'override selling evidence');
 rev:=public.save_project_revision(c,proj,1,gen_random_uuid(),'Synthetic booth v2',null,null,lines,pv->>'fingerprint');
 perform pg_temp.assert_true((rev->>'version')::int=2 and rev->'supplier_key'='null'::jsonb and (public.get_project_revision(c,proj)->>'head_version')::int=2 and jsonb_array_length(public.get_project_revision(c,proj)->'history')=2,'explicit new revision + history');
 perform pg_temp.expect_error(format('select public.save_project_revision(%L,%L,1,%L,''stale head'',null,null,%L::jsonb,%L)',c,proj,gen_random_uuid(),lines,pv->>'fingerprint'),'CONFLICT');
 perform pg_temp.assert_true(jsonb_array_length(public.list_projects(c))=1 and public.list_projects(c)->0->>'name'='Synthetic booth v2','list shows latest head');
 perform pg_temp.assert_true(exists(select 1 from jsonb_array_elements(public.owner_team_activity(c)->'members') m where m->'latest_action'->>'action'='project.revision_saved' and m->'latest_action'->>'entity_name'='Synthetic booth v2'),'owner activity shows project');
 -- Declared PDF cost is a distinct source (this custom piece HAS a selling price of 210 EGP).
 perform public.commit_pdf_price_import(c,gen_random_uuid(),hash,'fictional.pdf','[{"item_key":null,"name":"Synthetic shelf","cost_piastres":12550,"selling_piastres":21000,"cost_version":0,"selling_version":0,"page":1}]');
 select item_key into k from public.custom_pieces where company_id=c and name='Synthetic shelf';
 pv:=public.preview_project(c,jsonb_build_array(jsonb_build_object('item_key',k,'quantity',2,'cost_source','declared_pdf')));
 perform pg_temp.assert_true((pv->>'cost_total_piastres')::bigint=25100 and pv->'lines'->0->'cost_evidence'->>'filename'='fictional.pdf','declared PDF cost x2 with source');
 perform pg_temp.assert_true((public.piece_cost_report(c,k)->'declared'->>'cost_piastres')::bigint=12550 and public.piece_cost_report(c,k)->'recipe'='null'::jsonb,'report separates sources');
 perform pg_temp.assert_true(public.piece_cost_report(c,1)->'recipe'->>'historical_total_piastres'='155000' and public.piece_cost_report(c,1)->'recipe'->>'current_total_piastres'='185000','report labels historical vs current');
 -- Custom piece with an actually missing selling price stays NULL; mixed known+unknown selling total is NULL.
 -- (Imports always carry a selling price, so register a bare synthetic custom piece directly as fixture owner.)
 execute 'reset role'; select max(item_key)+1 into k2 from public.custom_pieces where company_id=c;
 insert into public.custom_pieces(company_id,item_key,name,actor_id) values(c,k2,'Synthetic stool',o); execute 'set local role authenticated';
 pv:=public.preview_project(c,jsonb_build_array(jsonb_build_object('item_key',k2,'quantity',1,'cost_source','unknown'),jsonb_build_object('item_key',k,'quantity',1,'cost_source','declared_pdf')));
 perform pg_temp.assert_true(pv->'lines'->0->'unit_selling_piastres'='null'::jsonb and pv->'lines'->0->'line_selling_piastres'='null'::jsonb and pv->'lines'->0->>'selling_basis'='missing' and pv->'selling_total_piastres'='null'::jsonb and (pv->>'selling_known_piastres')::bigint=21000 and (pv->>'selling_unknown_count')::int=1 and pv->'cost_total_piastres'='null'::jsonb and (pv->>'cost_known_piastres')::bigint=12550,'missing selling is NULL, mixed selling total NULL, never 0');
 -- Full positive int32 piece-key range is validated before cast.
 perform pg_temp.expect_error(format('select public.preview_project(%L,%L::jsonb)',c,'[{"item_key":2147483648,"quantity":1,"cost_source":"unknown"}]'),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.preview_project(%L,%L::jsonb)',c,'[{"item_key":99999999999,"quantity":1,"cost_source":"unknown"}]'),'INVALID_INPUT');
 execute 'reset role'; insert into public.custom_pieces(company_id,item_key,name,actor_id) values(c,2147483647,'Synthetic int32 max',o); execute 'set local role authenticated';
 perform pg_temp.assert_true((public.preview_project(c,'[{"item_key":2147483647,"quantity":1,"cost_source":"unknown"}]')->'lines'->0->>'item_key')::bigint=2147483647,'int32 max registered key accepted');
 -- Composite (updated_at,id) cursor: equal timestamps never skip rows.
 perform public.save_project_revision(c,gen_random_uuid(),0,gen_random_uuid(),'Synthetic p2',null,null,lines,public.preview_project(c,lines)->>'fingerprint');
 perform public.save_project_revision(c,gen_random_uuid(),0,gen_random_uuid(),'Synthetic p3',null,null,lines,public.preview_project(c,lines)->>'fingerprint');
 execute 'reset role'; execute 'set local session_replication_role=replica'; update public.projects set updated_at=ts where company_id=c; execute 'set local session_replication_role=origin'; execute 'set local role authenticated';
 pg:=public.list_projects(c,null,null,1);
 while jsonb_array_length(pg)=1 loop seen:=seen||(pg->0->>'id')::uuid; pg:=public.list_projects(c,(pg->0->>'updated_at')::timestamptz,(pg->0->>'id')::uuid,1); end loop;
 perform pg_temp.assert_true(cardinality(seen)=3 and (select count(distinct x) from unnest(seen) x)=3,'composite cursor pages all equal-timestamp projects');
 perform pg_temp.expect_error(format('select public.list_projects(%L,%L,null,1)',c,ts),'INVALID_INPUT');
 -- Invalid inputs.
 foreach i in array array[1,2,3,4,5,6,7] loop
  perform pg_temp.expect_error(format('select public.preview_project(%L,%L::jsonb)',c,(array['[]','[{"item_key":999,"quantity":1,"cost_source":"recipe"}]','[{"item_key":1,"quantity":0,"cost_source":"recipe"}]','[{"item_key":1,"quantity":1.5,"cost_source":"recipe"}]','[{"item_key":1,"quantity":"2","cost_source":"recipe"}]','[{"item_key":1,"quantity":1,"cost_source":"newest"}]','[{"item_key":1,"quantity":1,"cost_source":"recipe"},{"item_key":1,"quantity":1,"cost_source":"unknown"}]'])[i]),'INVALID_INPUT');
 end loop;
 perform pg_temp.expect_error(format('select public.save_project_revision(%L,%L,0,%L,''x'',null,''acme'',%L::jsonb,%L)',c,gen_random_uuid(),gen_random_uuid(),lines,pv->>'fingerprint'),'INVALID_INPUT');
 -- Aggregate cap 900000000000000: exactly cap accepted and saved; cap+1 rejected atomically.
 big:='[]';
 for i in 3..11 loop perform public.set_price_list_price(c,i,10000000000,0); big:=big||jsonb_build_array(jsonb_build_object('item_key',i,'quantity',10000,'cost_source','unknown')); end loop;
 cappv:=public.preview_project(c,big);
 perform pg_temp.assert_true((cappv->>'selling_known_piastres')::bigint=900000000000000 and (cappv->>'selling_total_piastres')::bigint=900000000000000 and cappv->>'cost_total_piastres' is null,'cap accepted, unknown cost stays null');
 rev:=public.save_project_revision(c,gen_random_uuid(),0,gen_random_uuid(),'Cap edge',null,null,big,cappv->>'fingerprint');
 perform pg_temp.assert_true((rev->>'selling_total_piastres')::bigint=900000000000000,'cap saved');
 execute 'reset role'; i:=(select count(*) from public.project_revisions where company_id=c); execute 'set local role authenticated';
 perform public.set_price_list_price(c,12,1,0);
 big:=big||jsonb_build_array(jsonb_build_object('item_key',12,'quantity',1,'cost_source','unknown'));
 perform pg_temp.expect_error(format('select public.preview_project(%L,%L::jsonb)',c,big),'INVALID_INPUT');
 perform pg_temp.expect_error(format('select public.save_project_revision(%L,%L,0,%L,''Cap+1'',null,null,%L::jsonb,%L)',c,gen_random_uuid(),gen_random_uuid(),big,cappv->>'fingerprint'),'INVALID_INPUT');
 execute 'reset role'; perform pg_temp.assert_true((select count(*) from public.project_revisions where company_id=c)=i,'cap+1 atomic no revision'); execute 'set local role authenticated';
 perform pg_temp.expect_error(format('update public.project_revisions set name=''x'' where company_id=%L',c),'ACL');
 perform pg_temp.expect_error(format('insert into public.projects(company_id,id,version,created_by,updated_by) values(%L,%L,1,%L,%L)',c,gen_random_uuid(),o,o),'ACL');
 -- Owner role preview follows effective role.
 execute 'reset role'; update public.company_members set preview_role='factory' where company_id=c and user_id=o; execute 'set local role authenticated';
 perform pg_temp.expect_error(format('select public.list_projects(%L)',c),'FORBIDDEN');
 execute 'reset role';
 update public.company_members set preview_role='accountant' where company_id=c and user_id=o; execute 'set local role authenticated';
 perform pg_temp.assert_true(jsonb_array_length(public.list_projects(c))=4,'owner previewing accountant allowed (incl. cap-edge project)');
 execute 'reset role'; update public.company_members set preview_role=null where company_id=c and user_id=o; execute 'set local role authenticated';
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform pg_temp.assert_true(jsonb_array_length(public.list_projects(c))=4,'accountant reads');
 perform pg_temp.assert_true((select count(*) from public.project_revisions where company_id=c)=5,'accountant RLS select');
 -- Authorized different actor reusing the owner's request UUID with the identical payload is rejected before stale checks.
 perform pg_temp.expect_error(format('select public.save_project_revision(%L,%L,0,%L,''Synthetic booth'',''note'',''jotun'',%L::jsonb,%L)',c,proj,req,lines,fp1),'CONFLICT');
 foreach actor in array array[f,w,outsider,bad,inactive] loop
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform pg_temp.expect_error(format('select public.list_projects(%L)',c),'FORBIDDEN');
  perform pg_temp.expect_error(format('select public.preview_project(%L,%L::jsonb)',c,lines),'FORBIDDEN');
  perform pg_temp.expect_error(format('select public.get_project_revision(%L,%L)',c,proj),'FORBIDDEN');
  perform pg_temp.expect_error(format('select public.piece_cost_report(%L,1)',c),'FORBIDDEN');
  perform pg_temp.expect_error(format('select public.save_project_revision(%L,%L,2,%L,''x'',null,null,%L::jsonb,%L)',c,proj,gen_random_uuid(),lines,pv->>'fingerprint'),'FORBIDDEN');
  perform pg_temp.assert_true((select count(*) from public.project_revisions where company_id=c)=0,'RLS hides revisions');
 end loop;
 perform set_config('request.jwt.claim.sub','',true);
 perform pg_temp.expect_error(format('select public.list_projects(%L)',c),'NOT_AUTHENTICATED');
 execute 'reset role'; execute 'set local role anon';
 perform pg_temp.expect_error(format('select public.list_projects(%L)',c),'ACL');
 execute 'reset role';
 perform pg_temp.expect_error(format('update public.project_revisions set name=''x'' where company_id=%L',c),'IMMUTABLE');
 perform pg_temp.expect_error(format('delete from public.projects where company_id=%L',c),'IMMUTABLE');
 raise notice 'Projects/cost reports PASS: arithmetic, unknown vs zero, cap, sources, staleness, retry/conflict, immutability, ACL/RLS, roles, tenants, preview, revoked/unconfirmed';
end $test$;
rollback;
