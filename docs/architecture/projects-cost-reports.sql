-- PENDING ROOT REVIEW. NOT APPLIED. External backend fxctkjlqezszkybwxlad only; NEVER run on the inherited backend.
-- Aggregate cap: project totals and signed ledger balances are bounded at ±900000000000000 piastres (9 trillion EGP: 13 whole digits + 2 decimals = 15 significant digits) so EGP display and numeric .xlsx cells keep exact cents; per-entry/unit caps unchanged.
-- Phase B: company-scoped projects with immutable captured revisions + authorized piece cost report read.
-- Requires the already-applied chain: core, price-list, costing-standalone, fictional prices, notifications,
-- material deletion, team activity, PDF import (custom pieces / declared costs). Earlier bodies are not modified.
-- UUID keys only (no new sequences). No price-change events or notifications are produced by saving a project.
-- Optional supplier link is limited to NULL or 'jotun'; no supplier ledger here.

create table public.projects (
 company_id uuid not null references public.companies(id), id uuid not null,
 version integer not null check(version between 1 and 2147483646),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null,
 updated_at timestamptz not null default clock_timestamp(), updated_by uuid not null,
 primary key(company_id,id),
 foreign key(company_id,created_by) references public.company_members(company_id,user_id),
 foreign key(company_id,updated_by) references public.company_members(company_id,user_id)
);
revoke all on public.projects from public,anon,authenticated;
grant select on public.projects to authenticated;
grant all on public.projects to service_role;
alter table public.projects enable row level security;
create policy project_finance_select on public.projects for select to authenticated using(public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create index projects_recent on public.projects(company_id,updated_at desc,id desc);
create index projects_created_by on public.projects(company_id,created_by);
create index projects_updated_by on public.projects(company_id,updated_by);

create table public.project_revisions (
 company_id uuid not null, project_id uuid not null, version integer not null check(version between 1 and 2147483646),
 name text not null check(char_length(btrim(name)) between 1 and 120 and name=btrim(name)),
 notes text check(notes is null or char_length(notes) between 1 and 2000),
 supplier_key text check(supplier_key is null or supplier_key='jotun'),
 lines jsonb not null check(jsonb_typeof(lines)='array' and jsonb_array_length(lines) between 1 and 200),
 cost_known_piastres bigint not null check(cost_known_piastres between 0 and 900000000000000),
 cost_unknown_count integer not null check(cost_unknown_count between 0 and 200),
 cost_total_piastres bigint check(cost_total_piastres between 0 and 900000000000000),
 selling_known_piastres bigint not null check(selling_known_piastres between 0 and 900000000000000),
 selling_unknown_count integer not null check(selling_unknown_count between 0 and 200),
 selling_total_piastres bigint check(selling_total_piastres between 0 and 900000000000000),
 fingerprint text not null check(fingerprint ~ '^[a-f0-9]{64}$'),
 request_id uuid not null, request_hash text not null check(request_hash ~ '^[a-f0-9]{64}$'),
 actor_id uuid not null, created_at timestamptz not null default clock_timestamp(),
 check((cost_unknown_count=0)=(cost_total_piastres is not null) and (cost_total_piastres is null or cost_total_piastres=cost_known_piastres)),
 check((selling_unknown_count=0)=(selling_total_piastres is not null) and (selling_total_piastres is null or selling_total_piastres=selling_known_piastres)),
 primary key(company_id,project_id,version), unique(company_id,request_id),
 foreign key(company_id,project_id) references public.projects(company_id,id),
 foreign key(company_id,actor_id) references public.company_members(company_id,user_id)
);
create index project_revisions_actor on public.project_revisions(company_id,actor_id);
revoke all on public.project_revisions from public,anon,authenticated;
grant select on public.project_revisions to authenticated;
grant all on public.project_revisions to service_role;
alter table public.project_revisions enable row level security;
create policy project_revision_finance_select on public.project_revisions for select to authenticated using(public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create trigger immutable_project_revision before update or delete on public.project_revisions for each row execute function public._costing_immutable();
create trigger project_head_no_delete before delete on public.projects for each row execute function public._costing_immutable();

-- PRIVATE: full authorized evidence for one registered piece. Both cost sources are reported separately;
-- nothing is chosen by date. Missing custom selling price and missing costs stay NULL (never 0).
create function public._project_piece(_company uuid,_key integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare nm text; p public.price_list_prices; r public.piece_cost_revisions; ev jsonb; d record; sell bigint; sv integer; basis text; recipe jsonb; declared jsonb; begin
 perform public._require_piece_key(_company,_key);
 if _key<=26 then nm:=public._original_piece_name(_key); else select c.name into nm from public.custom_pieces c where c.company_id=_company and c.item_key=_key; end if;
 select * into p from public.price_list_prices x where x.company_id=_company and x.item_key=_key;
 if found then sell:=p.price_piastres; sv:=p.version; basis:='override';
 elsif _key<=26 then sell:=public._costing_selling_baseline(_key); sv:=0; basis:='fictional_default';
 else sell:=null; sv:=0; basis:='missing'; end if;
 select * into r from public.piece_cost_revisions x where x.company_id=_company and x.item_key=_key order by x.version desc limit 1;
 if found then
  ev:=public._costing_evaluate(_company,r.lines,r.expenses,false);
  recipe:=jsonb_build_object('version',r.version,'saved_at',r.updated_at,'historical_total_piastres',r.snapshot_total_piastres,
   'current_total_piastres',(ev->>'total')::bigint,'current_lines',ev->'lines','expenses',ev->'expenses','historical_lines',r.lines,'materials_changed',r.lines<>ev->'lines');
 end if;
 select x.version,x.cost_piastres,x.request_id,x.source_page,x.created_at,b.filename into d
 from public.piece_declared_cost_revisions x join public.pdf_import_batches b on b.company_id=x.company_id and b.request_id=x.request_id
 where x.company_id=_company and x.item_key=_key order by x.version desc limit 1;
 if found then declared:=jsonb_build_object('version',d.version,'cost_piastres',d.cost_piastres,'request_id',d.request_id,'source_page',d.source_page,'imported_at',d.created_at,'filename',d.filename); end if;
 return jsonb_build_object('item_key',_key,'name',nm,'selling_piastres',sell,'selling_version',sv,'selling_basis',basis,'selling_updated_at',p.updated_at,'recipe',recipe,'declared',declared);
end $$;
revoke all on function public._project_piece(uuid,integer) from public,anon,authenticated;

-- PRIVATE shared resolver for preview AND save: identical arithmetic and evidence, fingerprint over resolved lines.
create function public._project_resolve(_company uuid,_lines jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare l jsonb; k integer; q bigint; src text; pc jsonb; uc bigint; us bigint; ev jsonb; output jsonb:='[]'; seen integer[]:='{}';
 ck numeric:=0; cu integer:=0; sk numeric:=0; su integer:=0; cap constant numeric:=900000000000000; begin
 if _lines is null or jsonb_typeof(_lines)<>'array' or jsonb_array_length(_lines) not between 1 and 200 then perform public._fail('INVALID_INPUT','أضف من قطعة إلى 200 قطعة'); end if;
 for l in select value from jsonb_array_elements(_lines) loop
  if jsonb_typeof(l)<>'object' or exists(select 1 from jsonb_object_keys(l) x where x not in ('item_key','quantity','cost_source'))
   or jsonb_typeof(l->'item_key')<>'number' or coalesce(l->>'item_key','') !~ '^[1-9][0-9]{0,9}$' or (l->>'item_key')::numeric>2147483647
   or jsonb_typeof(l->'quantity')<>'number' or coalesce(l->>'quantity','') !~ '^[1-9][0-9]{0,5}$'
   or coalesce(l->>'cost_source','') not in ('recipe','declared_pdf','unknown') then perform public._fail('INVALID_INPUT','سطر المشروع غير صالح'); end if;
  k:=(l->>'item_key')::integer; q:=(l->>'quantity')::bigint; src:=l->>'cost_source';
  if q>100000 then perform public._fail('INVALID_INPUT','الكمية يجب أن تكون عددًا صحيحًا موجبًا حتى 100000'); end if;
  if k=any(seen) then perform public._fail('INVALID_INPUT','القطعة مكررة في المشروع'); end if; seen:=array_append(seen,k);
  pc:=public._project_piece(_company,k);
  us:=(pc->>'selling_piastres')::bigint; uc:=null; ev:=null;
  if src='recipe' and jsonb_typeof(pc->'recipe')='object' then
   uc:=(pc->'recipe'->>'current_total_piastres')::bigint;
   ev:=(pc->'recipe')-'historical_lines';
  elsif src='declared_pdf' and jsonb_typeof(pc->'declared')='object' then
   uc:=(pc->'declared'->>'cost_piastres')::bigint; ev:=pc->'declared';
  end if;
  if uc is null then cu:=cu+1; else ck:=ck+uc::numeric*q; end if;
  if us is null then su:=su+1; else sk:=sk+us::numeric*q; end if;
  if ck>cap or sk>cap then perform public._fail('INVALID_INPUT','إجمالي المشروع يتجاوز الحد المسموح'); end if;
  output:=output||jsonb_build_array(jsonb_build_object('item_key',k,'name',pc->>'name','quantity',q,'cost_source',src,
   'unit_cost_piastres',uc,'line_cost_piastres',uc*q,'cost_evidence',ev,
   'available_sources',jsonb_build_object('recipe',jsonb_typeof(pc->'recipe')='object','declared_pdf',jsonb_typeof(pc->'declared')='object'),
   'unit_selling_piastres',us,'line_selling_piastres',us*q,'selling_version',(pc->>'selling_version')::integer,'selling_basis',pc->>'selling_basis'));
 end loop;
 return jsonb_build_object('lines',output,'cost_known_piastres',ck::bigint,'cost_unknown_count',cu,'cost_total_piastres',case when cu=0 then ck::bigint end,
  'selling_known_piastres',sk::bigint,'selling_unknown_count',su,'selling_total_piastres',case when su=0 then sk::bigint end,'fingerprint',encode(sha256(convert_to(output::text,'UTF8')),'hex'));
end $$;
revoke all on function public._project_resolve(uuid,jsonb) from public,anon,authenticated;

create function public._project_revision_json(r public.project_revisions) returns jsonb language sql stable security definer set search_path='' as $$
 select to_jsonb(r)-'request_hash'
$$;
revoke all on function public._project_revision_json(public.project_revisions) from public,anon,authenticated;

create function public.preview_project(_company uuid,_lines jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 return public._project_resolve(_company,_lines)||jsonb_build_object('company_id',_company,'observed_at',statement_timestamp());
end $$;

create function public.save_project_revision(_company uuid,_project uuid,_expected_version integer,_request uuid,_name text,_notes text,_supplier text,_lines jsonb,_fingerprint text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare h text; existing public.project_revisions; head public.projects; res jsonb; rev public.project_revisions; nm text:=btrim(_name); nt text:=nullif(btrim(coalesce(_notes,'')),''); begin
 perform public._costing_lock(_company);
 if _project is null or _request is null or _expected_version is null or _expected_version<0 or _expected_version>=2147483646
  or nm is null or char_length(nm) not between 1 and 120 or (nt is not null and char_length(nt)>2000)
  or (_supplier is not null and _supplier<>'jotun') or _fingerprint is null or _fingerprint !~ '^[a-f0-9]{64}$' then perform public._fail('INVALID_INPUT','بيانات المشروع غير صالحة'); end if;
 h:=encode(sha256(convert_to(jsonb_build_object('project',_project,'expected',_expected_version,'name',nm,'notes',nt,'supplier',_supplier,'lines',_lines,'fingerprint',_fingerprint)::text,'UTF8')),'hex');
 select * into existing from public.project_revisions x where x.company_id=_company and x.request_id=_request;
 if found then
  if existing.project_id=_project and existing.actor_id=auth.uid() and existing.request_hash=h then return public._project_revision_json(existing)||jsonb_build_object('replayed',true); end if;
  perform public._fail('CONFLICT','معرّف الطلب مستخدم لطلب مختلف');
 end if;
 select * into head from public.projects x where x.company_id=_company and x.id=_project for update;
 if coalesce(head.version,0)<>_expected_version then perform public._fail('CONFLICT','تغيّر المشروع؛ حدّث وراجع من جديد'); end if;
 res:=public._project_resolve(_company,_lines);
 if res->>'fingerprint'<>_fingerprint then perform public._fail('STALE','تغيّرت أسعار أو تكاليف القطع منذ المراجعة'); end if;
 if head.id is null then
  insert into public.projects(company_id,id,version,created_by,updated_by) values(_company,_project,1,auth.uid(),auth.uid()) returning * into head;
 else
  update public.projects x set version=x.version+1,updated_at=clock_timestamp(),updated_by=auth.uid() where x.company_id=_company and x.id=_project returning * into head;
 end if;
 insert into public.project_revisions(company_id,project_id,version,name,notes,supplier_key,lines,cost_known_piastres,cost_unknown_count,cost_total_piastres,
  selling_known_piastres,selling_unknown_count,selling_total_piastres,fingerprint,request_id,request_hash,actor_id)
 values(_company,_project,head.version,nm,nt,_supplier,res->'lines',(res->>'cost_known_piastres')::bigint,(res->>'cost_unknown_count')::integer,(res->>'cost_total_piastres')::bigint,
  (res->>'selling_known_piastres')::bigint,(res->>'selling_unknown_count')::integer,(res->>'selling_total_piastres')::bigint,res->>'fingerprint',_request,h,auth.uid()) returning * into rev;
 perform public._audit(_company,'project.revision_saved','project',_project::text,jsonb_build_object('name',nm,'version',rev.version));
 return public._project_revision_json(rev)||jsonb_build_object('replayed',false);
end $$;

create function public.list_projects(_company uuid,_before_at timestamptz default null,_before_id uuid default null,_limit integer default 50) returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 if _limit is null or _limit not between 1 and 100 or ((_before_at is null)<>(_before_id is null)) then perform public._fail('INVALID_INPUT','حد القائمة غير صالح'); end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'version',p.version,'updated_at',p.updated_at,'name',r.name,'supplier_key',r.supplier_key,
  'line_count',jsonb_array_length(r.lines),'cost_total_piastres',r.cost_total_piastres,'cost_known_piastres',r.cost_known_piastres,'cost_unknown_count',r.cost_unknown_count,
  'selling_total_piastres',r.selling_total_piastres,'selling_known_piastres',r.selling_known_piastres,'selling_unknown_count',r.selling_unknown_count) order by p.updated_at desc,p.id desc)
  from (select * from public.projects x where x.company_id=_company and (_before_at is null or (x.updated_at,x.id)<(_before_at,_before_id)) order by x.updated_at desc,x.id desc limit _limit) p
  join public.project_revisions r on r.company_id=p.company_id and r.project_id=p.id and r.version=p.version),'[]');
end $$;

create function public.get_project_revision(_company uuid,_project uuid,_version integer default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r public.project_revisions; head integer; begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 select x.version into head from public.projects x where x.company_id=_company and x.id=_project;
 if head is null then perform public._fail('NOT_FOUND','المشروع غير موجود'); end if;
 select * into r from public.project_revisions x where x.company_id=_company and x.project_id=_project and x.version=coalesce(_version,head);
 if not found then perform public._fail('NOT_FOUND','الإصدار غير موجود'); end if;
 return public._project_revision_json(r)||jsonb_build_object('head_version',head,'history',(select jsonb_agg(jsonb_build_object('version',h.version,'created_at',h.created_at,'name',h.name) order by h.version desc)
  from (select * from public.project_revisions y where y.company_id=_company and y.project_id=_project order by y.version desc limit 100) h));
end $$;

create function public.piece_cost_report(_company uuid,_item_key integer) returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 return public._project_piece(_company,_item_key)||jsonb_build_object('company_id',_company,'observed_at',statement_timestamp());
end $$;

revoke all on function public.preview_project(uuid,jsonb),public.save_project_revision(uuid,uuid,integer,uuid,text,text,text,jsonb,text),public.list_projects(uuid,timestamptz,uuid,integer),public.get_project_revision(uuid,uuid,integer),public.piece_cost_report(uuid,integer) from public,anon,authenticated;
grant execute on function public.preview_project(uuid,jsonb),public.save_project_revision(uuid,uuid,integer,uuid,text,text,text,jsonb,text),public.list_projects(uuid,timestamptz,uuid,integer),public.get_project_revision(uuid,uuid,integer),public.piece_cost_report(uuid,integer) to authenticated;

-- Owner activity allowlist gains 'project.revision_saved' (name read from audit details). CREATE OR REPLACE keeps the existing ACL.
create or replace function public.owner_team_activity(_company uuid) returns jsonb
language plpgsql security definer set search_path='' as $$ declare result jsonb; begin
 perform public._team_lock(_company);
 select jsonb_build_object('observed_at',clock_timestamp(),'members',coalesce(jsonb_agg(jsonb_build_object(
 'id',m.id,'user_id',m.user_id,'email',m.email,'role',m.role,'active',m.active,'created_at',m.created_at,'updated_at',m.updated_at::text,
 'protected_owner',m.role='owner' or m.user_id=c.owner_user_id,'last_seen_at',p.last_seen_at,
 'latest_action',case when a.id is null then null else jsonb_build_object('action',a.action,'entity',a.entity,'entity_id',a.entity_id,'created_at',a.created_at,
 'entity_name',coalesce(cm.name,cp.name,case when a.entity in ('piece_cost','price_list') and a.entity_id ~ '^[0-9]{1,2}$' then public._original_piece_name(a.entity_id::integer) end,a.details->>'name',a.details->>'email')) end
 ) order by m.created_at),'[]'::jsonb)) into result
 from public.company_members m join public.companies c on c.id=m.company_id
 left join public.member_presence p on p.company_id=m.company_id and p.user_id=m.user_id
 left join lateral(select * from public.audit_logs l where l.company_id=m.company_id and l.actor_id=m.user_id and l.action in
 ('cost_material.saved','cost_material.deleted','piece_cost.saved','price_list.price_updated','invitation.created','invitation.accepted','invitation.revoked','member.role_changed','member.revoked','company.renamed','pdf_import.committed','project.revision_saved') order by l.created_at desc,l.id desc limit 1) a on true
 left join public.cost_materials cm on cm.company_id=m.company_id and a.entity='cost_material' and cm.id::text=a.entity_id
 left join public.custom_pieces cp on cp.company_id=m.company_id and a.entity in ('piece_cost','price_list') and cp.item_key::text=a.entity_id
 where m.company_id=_company;
 return result;
end $$;
notify pgrst,'reload schema';
