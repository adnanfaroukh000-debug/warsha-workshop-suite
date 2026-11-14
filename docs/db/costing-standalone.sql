-- ALREADY APPLIED externally after explicit user approval on 2026-11-14. DO NOT RERUN.
-- Applied via external MCP: standalone_piece_costing_and_verified_access.
-- Exact approved SQL body from commit 0caa830; reference only, not an application instruction.
-- Requires ONLY original four-role core and ALREADY APPLIED price_list_prices.
-- No ERP dependencies, stock writes, auth configuration, or business seeds.
create or replace function public._confirmed_actor() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null
 and u.deleted_at is null and not coalesce(u.is_anonymous,false)
 and (u.banned_until is null or u.banned_until<=clock_timestamp()))
$$;
revoke all on function public._confirmed_actor() from public,anon,authenticated;
-- CREATE OR REPLACE preserves existing helper signatures and ACLs.
create or replace function public.current_company_role(_company uuid) returns public.app_role
language sql stable security definer set search_path='' as $$
 select case when m.role='owner' and m.preview_role is not null then m.preview_role else m.role end
 from public.company_members m where m.company_id=_company and m.user_id=auth.uid() and m.active and public._confirmed_actor()
$$;
create or replace function public.has_company_role(_company uuid,_roles public.app_role[]) returns boolean
language sql stable security definer set search_path='' as $$ select coalesce(public.current_company_role(_company)=any(_roles),false) $$;
create or replace function public.is_company_member(_company uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public._confirmed_actor() and exists(select 1 from public.company_members where company_id=_company and user_id=auth.uid() and active)
$$;
create or replace function public._require_role(_company uuid,_roles public.app_role[]) returns void
language plpgsql stable security definer set search_path='' as $$ begin
 if auth.uid() is null then perform public._fail('NOT_AUTHENTICATED','يجب تسجيل الدخول أولاً'); end if;
 if not public._confirmed_actor() or _company is null or not public.has_company_role(_company,_roles) then perform public._fail('FORBIDDEN','ليست لديك صلاحية'); end if;
end $$;
-- Restrictive actor policies close the core own-membership SELECT bypass without
-- widening or replacing tenant/owner policies. Exactly the confirmed 16 core tables.
create function public.costing_confirmed_actor() returns boolean language sql stable security definer set search_path='' as $$ select public._confirmed_actor() $$;
revoke all on function public.costing_confirmed_actor() from public,anon,authenticated;
grant execute on function public.costing_confirmed_actor() to authenticated;
do $$ declare t text; begin
 foreach t in array array['app_config','companies','company_members','invitations','raw_materials','raw_material_finance','products','product_recipe_items','product_finance','work_orders','work_order_costs','sales','stock_movements','stock_movement_costs','audit_logs','price_list_prices'] loop
 execute format('create policy costing_confirmed_actor_required on public.%I as restrictive for select to authenticated using(public.costing_confirmed_actor())',t);
 end loop;
end $$;
-- Private source PDF SELLING prices, NOT costs. Original data retained, no overrides seeded.
create policy costing_active_membership_required on public.company_members as restrictive for select to authenticated using(public.is_company_member(company_id));
create function public._costing_selling_baseline(k integer) returns bigint language sql immutable set search_path='' as $$
 select (array[22000,4500,55000,43000,37000,18000,28000,25500,2750,52000,55000,20000,12000,12000,17000,25000,8500,16000,7100,100000,0,0,4500,5500,20000,37000]::bigint[])[k]*100
$$;
revoke all on function public._costing_selling_baseline(integer) from public,anon,authenticated;
create function public.list_price_list_prices(_company uuid) returns setof public.price_list_prices
language plpgsql stable security definer set search_path='' as $$ begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 return query select _company,k,coalesce(p.price_piastres,public._costing_selling_baseline(k)),coalesce(p.version,0),coalesce(p.updated_at,statement_timestamp()),coalesce(p.updated_by,auth.uid())
 from generate_series(1,26) k left join public.price_list_prices p on p.company_id=_company and p.item_key=k order by k;
end $$;
revoke all on function public.list_price_list_prices(uuid) from public,anon,authenticated;
grant execute on function public.list_price_list_prices(uuid) to authenticated;

create table public.cost_materials (
 company_id uuid not null references public.companies(id), id uuid not null,
 name text not null check(char_length(btrim(name)) between 1 and 120),
 unit text not null check(unit in ('piece','board','linear_m','m2','m3','kg','litre')),
 price_piastres bigint not null check(price_piastres between 0 and 10000000000),
 version integer not null check(version>=1), updated_at timestamptz not null default clock_timestamp(), updated_by uuid not null,
 primary key(company_id,id), unique(company_id,name)
);
revoke all on public.cost_materials from public,anon,authenticated;
grant select on public.cost_materials to authenticated;
grant all on public.cost_materials to service_role;
alter table public.cost_materials enable row level security;
create policy costing_finance_select on public.cost_materials for select to authenticated using(public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create table public.piece_cost_revisions (
 company_id uuid not null references public.companies(id), item_key integer not null check(item_key between 1 and 26),
 version integer not null check(version>=1), lines jsonb not null, expenses jsonb not null,
 snapshot_total_piastres bigint not null check(snapshot_total_piastres between 0 and 10000000000),
 updated_at timestamptz not null default clock_timestamp(), updated_by uuid not null,
 primary key(company_id,item_key,version)
);
revoke all on public.piece_cost_revisions from public,anon,authenticated;
grant select on public.piece_cost_revisions to authenticated;
grant all on public.piece_cost_revisions to service_role;
alter table public.piece_cost_revisions enable row level security;
create policy costing_finance_select on public.piece_cost_revisions for select to authenticated using(public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create table public.cost_price_events (
 id bigint generated always as identity primary key, company_id uuid not null references public.companies(id),
 kind text not null check(kind in ('selling','material')), entity_key text not null,
 previous_piastres bigint not null check(previous_piastres between 0 and 10000000000),
 new_piastres bigint not null check(new_piastres between 0 and 10000000000),
 direction text not null check(direction in ('increase','decrease')), created_at timestamptz not null default clock_timestamp(), actor_id uuid not null,
 check(previous_piastres<>new_piastres)
);
revoke all on public.cost_price_events from public,anon,authenticated;
grant select on public.cost_price_events to authenticated;
grant all on public.cost_price_events to service_role;
alter table public.cost_price_events enable row level security;
create policy costing_finance_select on public.cost_price_events for select to authenticated using(public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create function public._costing_immutable() returns trigger language plpgsql set search_path='' as $$ begin perform public._fail('IMMUTABLE','السجل محفوظ ولا يقبل التعديل'); return null; end $$;
revoke all on function public._costing_immutable() from public,anon,authenticated;
create trigger immutable_cost_revision before update or delete on public.piece_cost_revisions for each row execute function public._costing_immutable();
create trigger immutable_cost_event before update or delete on public.cost_price_events for each row execute function public._costing_immutable();
-- All writes serialize with the EXISTING selling-price RPC's company row lock.
create function public._costing_lock(_company uuid) returns void language plpgsql security definer set search_path='' as $$ begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 perform 1 from public.companies where id=_company for update;
 if not found then perform public._fail('FORBIDDEN','الشركة غير متاحة'); end if;
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 perform 1 from public.company_members where company_id=_company and user_id=auth.uid() and active for share;
 if not found then perform public._fail('FORBIDDEN','عضوية غير نشطة'); end if;
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
end $$;
revoke all on function public._costing_lock(uuid) from public,anon,authenticated;
create function public._costing_price_event() returns trigger language plpgsql security definer set search_path='' as $$
declare previous bigint; k text; kind_value text; begin
 if tg_table_name='price_list_prices' then
 previous:=case when tg_op='INSERT' then public._costing_selling_baseline(new.item_key) else old.price_piastres end;
 k:=new.item_key::text; kind_value:='selling';
 else
 if tg_op='INSERT' then return new; end if;
 previous:=old.price_piastres; k:=new.id::text; kind_value:='material';
 end if;
 if previous<>new.price_piastres then
 insert into public.cost_price_events(company_id,kind,entity_key,previous_piastres,new_piastres,direction,actor_id)
 values(new.company_id,kind_value,k,previous,new.price_piastres,case when new.price_piastres>previous then 'increase' else 'decrease' end,auth.uid());
 end if; return new;
end $$;
revoke all on function public._costing_price_event() from public,anon,authenticated;
create trigger costing_selling_event after insert or update on public.price_list_prices for each row execute function public._costing_price_event();
create trigger costing_material_event after update on public.cost_materials for each row execute function public._costing_price_event();
create function public.list_cost_materials(_company uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 return coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('referenced',exists(select 1 from public.piece_cost_revisions r, jsonb_array_elements(r.lines) l where r.company_id=m.company_id and l->>'material_id'=m.id::text)) order by m.name) from public.cost_materials m where m.company_id=_company),'[]');
end $$;
create function public.set_cost_material(_company uuid,_id uuid,_name text,_unit text,_price bigint,_expected_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$ declare old_row public.cost_materials; new_row public.cost_materials; used boolean; begin
 perform public._costing_lock(_company);
 if _id is null or _name is null or char_length(btrim(_name)) not between 1 and 120 or _unit is null or _unit not in ('piece','board','linear_m','m2','m3','kg','litre') or _expected_version is null or _expected_version<0 then perform public._fail('INVALID_INPUT','بيانات الخامة غير صالحة'); end if;
 perform public._check_money(_price,'سعر الخامة');
 select * into old_row from public.cost_materials where company_id=_company and id=_id for update;
 if coalesce(old_row.version,0)<>_expected_version then perform public._fail('CONFLICT','الخامة تغيرت؛ حدّث القائمة'); end if;
 if _expected_version=2147483647 then perform public._fail('INVALID_INPUT','حد الإصدار'); end if;
 select exists(select 1 from public.piece_cost_revisions r,jsonb_array_elements(r.lines) l where r.company_id=_company and l->>'material_id'=_id::text) into used;
 if used and old_row.unit<>_unit then perform public._fail('IMMUTABLE','وحدة الخامة مستخدمة في وصفة محفوظة'); end if;
 insert into public.cost_materials(company_id,id,name,unit,price_piastres,version,updated_by) values(_company,_id,btrim(_name),_unit,_price,_expected_version+1,auth.uid())
 on conflict(company_id,id) do update set name=excluded.name,unit=excluded.unit,price_piastres=excluded.price_piastres,version=excluded.version,updated_at=clock_timestamp(),updated_by=excluded.updated_by returning * into new_row;
 perform public._audit(_company,'cost_material.saved','cost_material',_id::text,jsonb_build_object('old_price',old_row.price_piastres,'new_price',_price,'version',new_row.version));
 return to_jsonb(new_row)||jsonb_build_object('referenced',used);
end $$;
-- One private evaluator validates inputs and builds frozen material evidence; read mode
-- recalculates with current catalog prices but NEVER updates stored revisions.
create function public._costing_evaluate(_company uuid,_lines jsonb,_expenses jsonb,_strict boolean) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare l jsonb; m public.cost_materials; q bigint; total numeric:=0; output jsonb:='[]'; expense_output jsonb:='{}'; k text; v bigint; seen uuid[]:='{}'; mid uuid; begin
 if _lines is null or jsonb_typeof(_lines)<>'array' or jsonb_array_length(_lines)>100 or _expenses is null or jsonb_typeof(_expenses)<>'object' then perform public._fail('INVALID_INPUT','تفاصيل التكلفة غير صالحة'); end if;
 if exists(select 1 from jsonb_object_keys(_expenses) x where x not in ('labor','finishing','accessories','packing','transport','overhead')) then perform public._fail('INVALID_INPUT','مصروف غير معروف'); end if;
 for l in select value from jsonb_array_elements(_lines) loop
 if jsonb_typeof(l)<>'object' or coalesce(l->>'quantity_micros','') !~ '^[0-9]{1,12}$' or coalesce(l->>'material_version','') !~ '^[0-9]{1,10}$' then perform public._fail('INVALID_INPUT','كمية أو إصدار غير صالح'); end if;
 begin mid:=(l->>'material_id')::uuid; exception when invalid_text_representation then perform public._fail('INVALID_INPUT','الخامة غير صالحة'); end;
 if mid is null or mid=any(seen) then perform public._fail('INVALID_INPUT','خامة مكررة أو مفقودة'); end if; seen:=array_append(seen,mid);
 q:=(l->>'quantity_micros')::bigint;
 if q<1 or q>100000000000 then perform public._fail('INVALID_INPUT','الكمية غير صالحة'); end if;
 select * into m from public.cost_materials where company_id=_company and id=mid;
 if not found or (l->>'unit') is distinct from m.unit then perform public._fail('INVALID_INPUT','الخامة أو الوحدة غير صالحة للشركة'); end if;
 if _strict and (l->>'material_version')::bigint<>m.version then perform public._fail('CONFLICT','سعر الخامة تغير؛ حدّث التفاصيل'); end if;
 total:=total+round(q::numeric*m.price_piastres/1000000);
 output:=output||jsonb_build_array(jsonb_build_object('material_id',m.id,'material_name',m.name,'unit',m.unit,'material_version',m.version,'quantity_micros',q,'price_piastres',m.price_piastres));
 end loop;
 foreach k in array array['labor','finishing','accessories','packing','transport','overhead'] loop
 if coalesce(_expenses->>k,'') !~ '^[0-9]{1,11}$' then perform public._fail('INVALID_INPUT','المصروف غير صالح'); end if;
 v:=(_expenses->>k)::bigint; perform public._check_money(v,k); total:=total+v; expense_output:=expense_output||jsonb_build_object(k,v);
 end loop;
 if total>10000000000 then perform public._fail('INVALID_INPUT','إجمالي التكلفة يتجاوز الحد المسموح'); end if;
 return jsonb_build_object('lines',output,'expenses',expense_output,'total',total::bigint);
end $$;
revoke all on function public._costing_evaluate(uuid,jsonb,jsonb,boolean) from public,anon,authenticated;
create function public.list_piece_costs(_company uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r public.piece_cost_revisions; evaluated jsonb; result jsonb:='[]'; begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 for r in select distinct on(item_key) * from public.piece_cost_revisions where company_id=_company order by item_key,version desc loop
 evaluated:=public._costing_evaluate(_company,r.lines,r.expenses,false);
 result:=result||jsonb_build_array(to_jsonb(r)||jsonb_build_object('lines',evaluated->'lines','current_total_piastres',(evaluated->>'total')::bigint,'materials_changed',r.lines<>evaluated->'lines'));
 end loop; return result;
end $$;
create function public.set_piece_cost(_company uuid,_item_key integer,_expected_version integer,_lines jsonb,_expenses jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$ declare version_now integer; evaluated jsonb; r public.piece_cost_revisions; begin
 perform public._costing_lock(_company);
 if _item_key is null or _item_key not between 1 and 26 or _expected_version is null or _expected_version<0 or _expected_version=2147483647 then perform public._fail('INVALID_INPUT','رقم أو إصدار القطعة غير صالح'); end if;
 select coalesce(max(version),0) into version_now from public.piece_cost_revisions where company_id=_company and item_key=_item_key;
 if version_now<>_expected_version then perform public._fail('CONFLICT','التفاصيل تغيرت؛ حدّث القائمة'); end if;
 evaluated:=public._costing_evaluate(_company,_lines,_expenses,true);
 insert into public.piece_cost_revisions(company_id,item_key,version,lines,expenses,snapshot_total_piastres,updated_by)
 values(_company,_item_key,version_now+1,evaluated->'lines',evaluated->'expenses',(evaluated->>'total')::bigint,auth.uid()) returning * into r;
 perform public._audit(_company,'piece_cost.saved','piece_cost',_item_key::text,jsonb_build_object('version',r.version,'total_piastres',r.snapshot_total_piastres));
 return to_jsonb(r)||jsonb_build_object('current_total_piastres',r.snapshot_total_piastres,'materials_changed',false);
end $$;
create function public.list_cost_price_events(_company uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 return coalesce((select jsonb_agg(to_jsonb(e) order by id desc) from (select * from public.cost_price_events where company_id=_company order by id desc limit 200) e),'[]');
end $$;
revoke all on function public.list_cost_materials(uuid),public.set_cost_material(uuid,uuid,text,text,bigint,integer),public.list_piece_costs(uuid),public.set_piece_cost(uuid,integer,integer,jsonb,jsonb),public.list_cost_price_events(uuid) from public,anon,authenticated;
grant execute on function public.list_cost_materials(uuid),public.set_cost_material(uuid,uuid,text,text,bigint,integer),public.list_piece_costs(uuid),public.set_piece_cost(uuid,integer,integer,jsonb,jsonb),public.list_cost_price_events(uuid) to authenticated;
notify pgrst,'reload schema';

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
  perform public._require_role(_company, array['owner','accountant']::public.app_role[]);
  if _item_key is null or _item_key < 1 or _item_key > 26 then
    perform public._fail('INVALID_INPUT','رقم المنتج غير صالح');
  end if;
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
