-- ALREADY APPLIED / DO NOT REAPPLY. External backend only; DO NOT run on inherited DB.
-- Root reports successful actual external MCP application on Cairo 2026-11-15:
-- migration reviewed_pdf_price_and_declared_cost_import, exact reviewed 9a12743607f7b08f981709580a5319de2078c6a1 body,
-- verified unchanged in b4ce28d89b1fde9a2713c492984c53df5b1545a8; executable body preserved below.
-- Root reports exact PDF rollback suite plus costing/notifications/deletion/team suites PASS; all fixtures rolled back.
-- Live owner fictional PDF analysis/review/cancel verified by root; no business import/save. See architecture evidence/limits.
-- Requires all already-applied core, costing, fictional prices, notifications, deletion, team references.
-- No PDF storage, no ERP seeds; original 26 metadata and baseline remain immutable.
create table public.custom_pieces (
 company_id uuid not null references public.companies(id), item_key integer not null check(item_key>26),
 name text not null check(char_length(btrim(name)) between 1 and 120), created_at timestamptz not null default clock_timestamp(), actor_id uuid not null,
 primary key(company_id,item_key), unique(company_id,name)
);
revoke all on public.custom_pieces from public,anon,authenticated;
grant select on public.custom_pieces to authenticated;
grant all on public.custom_pieces to service_role;
alter table public.custom_pieces enable row level security;
create policy custom_piece_finance on public.custom_pieces for select to authenticated using(public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create trigger immutable_custom_piece before update or delete on public.custom_pieces for each row execute function public._costing_immutable();
create table public.pdf_import_batches (
 company_id uuid not null references public.companies(id), request_id uuid not null, actor_id uuid not null,
 file_hash text not null check(file_hash ~ '^[a-f0-9]{64}$'), filename text not null check(char_length(filename) between 1 and 180),
 payload jsonb not null, receipt jsonb not null, created_at timestamptz not null default clock_timestamp(), primary key(company_id,request_id)
);
revoke all on public.pdf_import_batches from public,anon,authenticated;
grant select on public.pdf_import_batches to authenticated;
grant all on public.pdf_import_batches to service_role;
alter table public.pdf_import_batches enable row level security;
create policy pdf_batch_finance on public.pdf_import_batches for select to authenticated using(public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create trigger immutable_pdf_batch before update or delete on public.pdf_import_batches for each row execute function public._costing_immutable();
create table public.piece_declared_cost_revisions (
 company_id uuid not null, item_key integer not null check(item_key>=1), version integer not null check(version>=1),
 cost_piastres bigint not null check(cost_piastres between 0 and 10000000000), request_id uuid not null,
 source_page integer not null check(source_page between 1 and 20), actor_id uuid not null, created_at timestamptz not null default clock_timestamp(),
 primary key(company_id,item_key,version), foreign key(company_id,request_id) references public.pdf_import_batches(company_id,request_id) deferrable initially deferred
);
revoke all on public.piece_declared_cost_revisions from public,anon,authenticated;
grant select on public.piece_declared_cost_revisions to authenticated;
grant all on public.piece_declared_cost_revisions to service_role;
alter table public.piece_declared_cost_revisions enable row level security;
create policy declared_cost_finance on public.piece_declared_cost_revisions for select to authenticated using(public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create trigger immutable_declared_cost before update or delete on public.piece_declared_cost_revisions for each row execute function public._costing_immutable();
create table public.pdf_ai_admissions (
 company_id uuid not null, user_id uuid not null, started_at timestamptz not null default clock_timestamp(), request_id uuid not null,
 file_hash text not null check(file_hash ~ '^[a-f0-9]{64}$'), primary key(company_id,user_id,request_id),
 foreign key(company_id,user_id) references public.company_members(company_id,user_id)
);
revoke all on public.pdf_ai_admissions from public,anon,authenticated;
grant all on public.pdf_ai_admissions to service_role;
alter table public.pdf_ai_admissions enable row level security;
create index pdf_ai_user_window on public.pdf_ai_admissions(company_id,user_id,started_at);
create index pdf_ai_company_window on public.pdf_ai_admissions(company_id,started_at);
create index pdf_import_recent_receipts on public.pdf_import_batches(company_id,created_at desc);
create table public.pdf_ai_blocks (
 company_id uuid primary key references public.companies(id), reason text not null, blocked_at timestamptz not null default clock_timestamp()
);
revoke all on public.pdf_ai_blocks from public,anon,authenticated;
grant all on public.pdf_ai_blocks to service_role;
alter table public.pdf_ai_blocks enable row level security;
create function public.pdf_import_authorize(_company uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 return jsonb_build_object('company_id',_company,'user_id',auth.uid(),'role',public.current_company_role(_company));
end $$;
create function public.reserve_pdf_analysis(_company uuid,_request uuid,_hash text) returns void language plpgsql security definer set search_path='' as $$ begin
 perform public._costing_lock(_company);
 if _request is null or _hash is null or _hash !~ '^[a-f0-9]{64}$' then perform public._fail('INVALID_INPUT','طلب التحليل غير صالح'); end if;
 if exists(select 1 from public.pdf_ai_blocks where company_id=_company) then perform public._fail('AI_PAUSED','تحليل PDF متوقف؛ يحتاج المالك إلى مراجعة إعدادات AI وإعادة تفعيله'); end if;
 if exists(select 1 from public.pdf_ai_admissions where company_id=_company and user_id=auth.uid() and request_id=_request) then perform public._fail('CONFLICT','تم بدء هذا التحليل سابقاً؛ ابدأ طلباً جديداً'); end if;
 if (select count(*) from public.pdf_ai_admissions where company_id=_company and user_id=auth.uid() and started_at>clock_timestamp()-interval '1 minute')>=2
 or (select count(*) from public.pdf_ai_admissions where company_id=_company and user_id=auth.uid() and started_at>clock_timestamp()-interval '1 hour')>=6
 or (select count(*) from public.pdf_ai_admissions where company_id=_company and started_at>clock_timestamp()-interval '1 day')>=30 then perform public._fail('RATE_LIMIT','بلغ حد التحليل؛ حاول لاحقاً'); end if;
 insert into public.pdf_ai_admissions(company_id,user_id,request_id,file_hash) values(_company,auth.uid(),_request,_hash);
end $$;
-- Called only with caller's bearer. Pausing can deny service but cannot widen any permission or spend credits.
create function public.pause_pdf_analysis(_company uuid,_reason text) returns void language plpgsql security definer set search_path='' as $$ begin
 perform public._costing_lock(_company);
 insert into public.pdf_ai_blocks(company_id,reason) values(_company,left(coalesce(_reason,'AI unavailable'),240)) on conflict(company_id) do nothing;
end $$;
create function public.resume_pdf_analysis(_company uuid) returns void language plpgsql security definer set search_path='' as $$ begin
 perform public._costing_lock(_company); perform public._require_role(_company,array['owner']::public.app_role[]);
 delete from public.pdf_ai_blocks where company_id=_company;
end $$;
create function public._original_piece_name(k integer) returns text language sql immutable set search_path='' as $$ select (array['Concertina Wall','Pendant Lamp','Exterior Gallery 3Pyramids 5Flat Boards','Exterior Gallery 2 Pyramids 3 Flat Boards','Exterior Gallery 1 Pyramids 2 Flat Boards','Product Wall','Interior Wall Enviroment (120 cm)','Interior Wall Enviroment (90 cm)','Navigation Bar','Brand Wall w/Paint and logo (2,500)','Reception Desk','New Product Activation Unit','Interior Poster HIGH 120*218','Exterior Poster HIGH 180','Interactive Screen','Round Table','Chair','Rectangle Table','IKEA Chair','Sofa','Arm Chair','Coffee Table','JCCE color bar installation','JCCI color bar Installation','cairoTransportation','not cairo']::text[])[k] $$;
revoke all on function public._original_piece_name(integer) from public,anon,authenticated;
create function public._require_piece_key(_company uuid,_key integer) returns void language plpgsql stable security definer set search_path='' as $$ begin
 if _key is null or _key<1 or (_key>26 and not exists(select 1 from public.custom_pieces where company_id=_company and item_key=_key)) then perform public._fail('INVALID_INPUT','القطعة غير مسجلة في هذه الشركة'); end if;
end $$;
revoke all on function public._require_piece_key(uuid,integer) from public,anon,authenticated;
alter table public.price_list_prices drop constraint price_list_prices_item_key_check;
alter table public.price_list_prices add constraint price_list_prices_item_key_check check(item_key>=1);
alter table public.piece_cost_revisions drop constraint piece_cost_revisions_item_key_check;
alter table public.piece_cost_revisions add constraint piece_cost_revisions_item_key_check check(item_key>=1);
alter table public.cost_price_events drop constraint cost_price_events_kind_check;
alter table public.cost_price_events add constraint cost_price_events_kind_check check(kind in ('selling','material','reported_cost'));
-- Defense in depth: even privileged direct inserts cannot register phantom piece keys.
create function public._validate_piece_row() returns trigger language plpgsql security definer set search_path='' as $$ begin
 perform public._require_piece_key(new.company_id,new.item_key); return new;
end $$;
revoke all on function public._validate_piece_row() from public,anon,authenticated;
create trigger price_registered_key before insert or update on public.price_list_prices for each row execute function public._validate_piece_row();
create trigger recipe_registered_key before insert on public.piece_cost_revisions for each row execute function public._validate_piece_row();
create trigger declared_registered_key before insert on public.piece_declared_cost_revisions for each row execute function public._validate_piece_row();
create or replace function public.set_piece_cost(_company uuid,_item_key integer,_expected_version integer,_lines jsonb,_expenses jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$ declare version_now integer; evaluated jsonb; r public.piece_cost_revisions; begin
 perform public._costing_lock(_company);
 perform public._require_piece_key(_company,_item_key);
 if _expected_version is null or _expected_version<0 or _expected_version=2147483647 then perform public._fail('INVALID_INPUT','رقم أو إصدار القطعة غير صالح'); end if;
 select coalesce(max(version),0) into version_now from public.piece_cost_revisions where company_id=_company and item_key=_item_key;
 if version_now<>_expected_version then perform public._fail('CONFLICT','التفاصيل تغيرت؛ حدّث القائمة'); end if;
 evaluated:=public._costing_evaluate(_company,_lines,_expenses,true);
 insert into public.piece_cost_revisions(company_id,item_key,version,lines,expenses,snapshot_total_piastres,updated_by)
 values(_company,_item_key,version_now+1,evaluated->'lines',evaluated->'expenses',(evaluated->>'total')::bigint,auth.uid()) returning * into r;
 perform public._audit(_company,'piece_cost.saved','piece_cost',_item_key::text,jsonb_build_object('version',r.version,'total_piastres',r.snapshot_total_piastres));
 return to_jsonb(r)||jsonb_build_object('current_total_piastres',r.snapshot_total_piastres,'materials_changed',false);
end $$;
CREATE OR REPLACE FUNCTION public.set_price_list_price(_company uuid, _item_key integer, _price bigint, _expected_version integer)
 RETURNS price_list_prices
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_old public.price_list_prices;
  v_new public.price_list_prices;
  v_version integer;
begin
  perform public._costing_lock(_company);
  perform public._require_piece_key(_company,_item_key);
  perform public._check_money(_price,'السعر');
  if _expected_version is null or _expected_version < 0 then
    perform public._fail('INVALID_INPUT','إصدار السعر غير صالح');
  end if;
  -- Serializes both absent-row inserts and existing-row updates per company.
  perform 1 from public.companies where id = _company for update;
  if not found then perform public._fail('FORBIDDEN','الشركة غير متاحة'); end if;
  -- Recheck after waiting for the lock: membership/preview may have changed.
  perform public._require_role(_company, array['owner','accountant']::public.app_role[]);
 perform 1 from public.company_members where company_id=_company and user_id=auth.uid() and active for share;
 if not found then perform public._fail('FORBIDDEN','عضوية غير نشطة'); end if;
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
  select * into v_old from public.price_list_prices
    where company_id = _company and item_key = _item_key for update;
  v_version := coalesce(v_old.version, 0);
  if v_version <> _expected_version then
    perform public._fail('CONFLICT','السعر اتغير من مستخدم آخر؛ حدّث القائمة وحاول تاني');
  end if;
  if v_version = 2147483647 then
    perform public._fail('INVALID_INPUT','بلغ إصدار السعر الحد الأقصى');
  end if;
  insert into public.price_list_prices(company_id,item_key,price_piastres,version,updated_at,updated_by)
    values (_company,_item_key,_price,v_version + 1,clock_timestamp(),auth.uid())
    on conflict (company_id,item_key) do update
      set price_piastres = excluded.price_piastres, version = excluded.version,
          updated_at = excluded.updated_at, updated_by = excluded.updated_by
    returning * into v_new;
  perform public._audit(_company,'price_list.price_updated','price_list',_item_key::text,
    jsonb_build_object('old_price_piastres',v_old.price_piastres,'new_price_piastres',v_new.price_piastres,
      'old_version',v_version,'new_version',v_new.version));
  return v_new;
end $function$
;
notify pgrst,'reload schema';

create or replace function public.list_price_list_prices(_company uuid) returns setof public.price_list_prices language plpgsql stable security definer set search_path='' as $$ begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 return query select _company,k,coalesce(p.price_piastres,public._costing_selling_baseline(k)),coalesce(p.version,0),coalesce(p.updated_at,statement_timestamp()),coalesce(p.updated_by,auth.uid())
 from generate_series(1,26) k left join public.price_list_prices p on p.company_id=_company and p.item_key=k
 union all select p.* from public.price_list_prices p join public.custom_pieces c using(company_id,item_key) where p.company_id=_company and p.item_key>26;
end $$;
create function public.list_pdf_piece_catalog(_company uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 return jsonb_build_object('company_id',_company,'pieces',coalesce((select jsonb_agg(to_jsonb(c) order by item_key) from public.custom_pieces c where company_id=_company),'[]'),
 'declared',coalesce((select jsonb_agg(to_jsonb(d)||jsonb_build_object('filename',b.filename,'file_hash',b.file_hash) order by d.item_key) from
 (select distinct on(item_key) * from public.piece_declared_cost_revisions where company_id=_company order by item_key,version desc) d
 join public.pdf_import_batches b using(company_id,request_id)),'[]'),
 'batches',coalesce((select jsonb_agg(to_jsonb(b)-'payload' order by created_at desc) from (select * from public.pdf_import_batches where company_id=_company order by created_at desc limit 30) b),'[]'));
end $$;
create function public.commit_pdf_price_import(_company uuid,_request uuid,_hash text,_filename text,_rows jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare batch public.pdf_import_batches; r jsonb; k integer; seen integer[]:='{}'; names text[]:='{}'; nm text; cv integer; sv integer; price bigint; cost bigint; old_cost bigint; receipt jsonb:='[]'; begin
 perform public._costing_lock(_company);
 if _request is null or _hash is null or _hash !~ '^[a-f0-9]{64}$' or _filename is null or char_length(_filename) not between 1 and 180 or _rows is null or jsonb_typeof(_rows)<>'array' or jsonb_array_length(_rows) not between 1 and 150 then perform public._fail('INVALID_INPUT','دفعة الاستيراد غير صالحة'); end if;
 select * into batch from public.pdf_import_batches where company_id=_company and request_id=_request;
 if found then
 if batch.actor_id<>auth.uid() or batch.file_hash<>_hash or batch.filename<>_filename or batch.payload<>_rows then perform public._fail('CONFLICT','رقم الطلب مستخدم لبيانات أخرى'); end if;
 return batch.receipt;
 end if;
 for r in select value from jsonb_array_elements(_rows) loop
 if jsonb_typeof(r)<>'object' or (select count(*) from jsonb_object_keys(r))<>7 or not (r ?& array['item_key','name','cost_piastres','selling_piastres','cost_version','selling_version','page'])
 or coalesce(r->>'cost_piastres','') !~ '^[0-9]{1,11}$' or coalesce(r->>'selling_piastres','') !~ '^[0-9]{1,11}$'
 or coalesce(r->>'cost_version','') !~ '^[0-9]{1,10}$' or coalesce(r->>'selling_version','') !~ '^[0-9]{1,10}$'
 or coalesce(r->>'page','') !~ '^[0-9]{1,2}$' or (r->>'page')::integer not between 1 and 20 then perform public._fail('INVALID_INPUT','صف الاستيراد غير صالح'); end if;
 nm:=btrim(r->>'name');
 if nm is null or char_length(nm) not between 1 and 120 then perform public._fail('INVALID_INPUT','اسم القطعة مطلوب'); end if;
 cost:=(r->>'cost_piastres')::bigint; price:=(r->>'selling_piastres')::bigint;
 perform public._check_money(cost,'التكلفة المستوردة'); perform public._check_money(price,'سعر البيع');
 if r->>'item_key' is null then
 if lower(nm)=any(names) or exists(select 1 from public.custom_pieces where company_id=_company and lower(btrim(name))=lower(nm)) or exists(select 1 from generate_series(1,26) i where lower(public._original_piece_name(i))=lower(nm)) then perform public._fail('INVALID_INPUT','اسم قطعة جديدة مكرر'); end if;
 names:=array_append(names,lower(nm));
 select greatest(coalesce(max(item_key),26),26)+1 into k from public.custom_pieces where company_id=_company;
 insert into public.custom_pieces(company_id,item_key,name,actor_id) values(_company,k,nm,auth.uid());
 else
 if r->>'item_key' !~ '^[0-9]{1,10}$' then perform public._fail('INVALID_INPUT','رقم القطعة غير صالح'); end if;
 k:=(r->>'item_key')::integer; perform public._require_piece_key(_company,k);
 if nm is distinct from (case when k<=26 then public._original_piece_name(k) else (select name from public.custom_pieces where company_id=_company and item_key=k) end) then perform public._fail('CONFLICT','اسم الهدف غير مطابق؛ حدّث المراجعة'); end if;
 end if;
 if k=any(seen) then perform public._fail('INVALID_INPUT','قطعة مستهدفة مكررة'); end if; seen:=array_append(seen,k);
 select coalesce(max(version),0) into cv from public.piece_declared_cost_revisions where company_id=_company and item_key=k;
 select coalesce(max(version),0) into sv from public.price_list_prices where company_id=_company and item_key=k;
 if cv<>(r->>'cost_version')::bigint or sv<>(r->>'selling_version')::bigint or cv=2147483647 or sv=2147483647 then perform public._fail('CONFLICT','تغيرت القيم؛ حدّث المراجعة وأكد من جديد'); end if;
 select cost_piastres into old_cost from public.piece_declared_cost_revisions where company_id=_company and item_key=k and version=cv;
 if sv=0 and k>26 or price is distinct from coalesce((select price_piastres from public.price_list_prices where company_id=_company and item_key=k),case when k<=26 then public._costing_selling_baseline(k) end) then perform public.set_price_list_price(_company,k,price,sv);sv:=sv+1; end if;
 if old_cost is null or old_cost<>cost then
 insert into public.piece_declared_cost_revisions(company_id,item_key,version,cost_piastres,request_id,source_page,actor_id) values(_company,k,cv+1,cost,_request,(r->>'page')::integer,auth.uid());
 cv:=cv+1;end if;
 if old_cost is not null and old_cost<>cost then
 insert into public.cost_price_events(company_id,kind,entity_key,previous_piastres,new_piastres,direction,actor_id) values(_company,'reported_cost',k::text,old_cost,cost,case when cost>old_cost then 'increase' else 'decrease' end,auth.uid());
 end if;
 receipt:=receipt||jsonb_build_array(jsonb_build_object('item_key',k,'name',nm,'selling_piastres',price,'cost_piastres',cost,'cost_version',cv,'selling_version',sv));
 end loop;
 receipt:=jsonb_build_object('company_id',_company,'request_id',_request,'actor_id',auth.uid(),'rows',receipt,'created_at',clock_timestamp());
 insert into public.pdf_import_batches(company_id,request_id,actor_id,file_hash,filename,payload,receipt) values(_company,_request,auth.uid(),_hash,_filename,_rows,receipt);
 perform public._audit(_company,'pdf_import.committed','pdf_import',_request::text,jsonb_build_object('row_count',jsonb_array_length(_rows)));
 return receipt;
end $$;
create or replace function public.list_price_notifications(_company uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare cursor_id bigint; latest bigint; unread bigint; items jsonb; begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 select coalesce(max(last_read_event_id),0) into cursor_id from public.price_notification_reads where company_id=_company and user_id=auth.uid();
 select coalesce(max(id),0),count(*) filter(where id>cursor_id) into latest,unread from public.cost_price_events where company_id=_company;
 if latest>9007199254740991 or unread>9007199254740991 then perform public._fail('INVALID_INPUT','بلغ سجل الإشعارات الحد المدعوم'); end if;
 select coalesce(jsonb_agg(to_jsonb(e)||jsonb_build_object('id',e.id::text,'material_name',m.name,'piece_name',c.name) order by e.id desc),'[]') into items
 from (select * from public.cost_price_events where company_id=_company order by id desc limit 20) e
 left join public.cost_materials m on m.company_id=e.company_id and e.kind='material' and m.id::text=e.entity_key
 left join public.custom_pieces c on c.company_id=e.company_id and e.kind in ('selling','reported_cost') and c.item_key::text=e.entity_key;
 return jsonb_build_object('company_id',_company,'user_id',auth.uid(),'cursor',cursor_id::text,'latest_observed_id',latest::text,'unread_count',unread::text,'items',items);
end $$;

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
 ('cost_material.saved','cost_material.deleted','piece_cost.saved','price_list.price_updated','invitation.created','invitation.accepted','invitation.revoked','member.role_changed','member.revoked','company.renamed','pdf_import.committed') order by l.created_at desc,l.id desc limit 1) a on true
 left join public.cost_materials cm on cm.company_id=m.company_id and a.entity='cost_material' and cm.id::text=a.entity_id
 left join public.custom_pieces cp on cp.company_id=m.company_id and a.entity in ('piece_cost','price_list') and cp.item_key::text=a.entity_id
 where m.company_id=_company;
 return result;
end $$;

revoke all on function public.pdf_import_authorize(uuid),public.reserve_pdf_analysis(uuid,uuid,text),public.pause_pdf_analysis(uuid,text),public.resume_pdf_analysis(uuid),public.list_pdf_piece_catalog(uuid),public.commit_pdf_price_import(uuid,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.pdf_import_authorize(uuid),public.reserve_pdf_analysis(uuid,uuid,text),public.pause_pdf_analysis(uuid,text),public.resume_pdf_analysis(uuid),public.list_pdf_piece_catalog(uuid),public.commit_pdf_price_import(uuid,uuid,text,text,jsonb) to authenticated;
notify pgrst,'reload schema';
