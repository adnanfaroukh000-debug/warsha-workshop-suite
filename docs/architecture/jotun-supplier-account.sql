-- PENDING ROOT REVIEW. NOT APPLIED. External backend fxctkjlqezszkybwxlad only; NEVER run on the inherited backend.
-- Aggregate cap: project totals and signed ledger balances are bounded at ±900000000000000 piastres (9 trillion EGP: 13 whole digits + 2 decimals = 15 significant digits) so EGP display and numeric .xlsx cells keep exact cents; per-entry/unit caps unchanged.
-- Phase C: optional Jotun association for cost materials + finance-only internal Jotun supplier account
-- («حساب مورد: فواتير ومدفوعات ورصيد»). DEPENDS on the exact Phase B reference
-- docs/architecture/projects-cost-reports.sql (projects table for optional entry links, owner_team_activity body).
-- Earlier SQL files/bodies are NOT modified; set_cost_material(uuid,uuid,text,text,bigint,integer) keeps its exact body.
-- UUID keys only (no new sequences). Records internal entries only: no bank, payment, tax, inventory or Jotun integration.
-- Sign convention: balance > 0 = «علينا لجوتن» (we owe Jotun); balance < 0 = «رصيد لصالحنا لدى جوتن» (credit).
-- No seed rows: an account exists only after an explicit, confirmed opening entry.

-- C1 ─ optional supplier metadata on materials (legacy rows stay NULL; not evidence of purchase/official product).
alter table public.cost_materials add column supplier_key text check(supplier_key is null or supplier_key='jotun');

create function public.set_cost_material_supplier(_company uuid,_id uuid,_name text,_unit text,_price bigint,_expected_version integer,_supplier text) returns jsonb
language plpgsql security definer set search_path='' as $$ declare saved jsonb; row_out public.cost_materials; begin
 perform public._costing_lock(_company);
 if _supplier is not null and _supplier<>'jotun' then perform public._fail('INVALID_INPUT','المورد غير صالح'); end if;
 -- Unchanged writer, called exactly once: unit/history/version/conflict/audit/price-event rules stay authoritative.
 saved:=public.set_cost_material(_company,_id,_name,_unit,_price,_expected_version);
 update public.cost_materials m set supplier_key=_supplier where m.company_id=_company and m.id=_id returning * into row_out;
 if row_out.id is null or row_out.version<>_expected_version+1 then perform public._fail('CONFLICT','تعذّر تأكيد حفظ الخامة'); end if;
 return to_jsonb(row_out)||jsonb_build_object('referenced',(saved->>'referenced')::boolean);
end $$;
revoke all on function public.set_cost_material_supplier(uuid,uuid,text,text,bigint,integer,text) from public,anon,authenticated;
grant execute on function public.set_cost_material_supplier(uuid,uuid,text,text,bigint,integer,text) to authenticated;

-- C2 ─ supplier account head + append-only ledger.
create table public.supplier_accounts (
 company_id uuid not null references public.companies(id),
 supplier_key text not null check(supplier_key='jotun'),
 version integer not null check(version between 1 and 2147483646),
 balance_piastres bigint not null check(balance_piastres between -900000000000000 and 900000000000000),
 opening_date date not null check(opening_date>=date '2000-01-01'),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null,
 updated_at timestamptz not null default clock_timestamp(), updated_by uuid not null,
 primary key(company_id,supplier_key),
 foreign key(company_id,created_by) references public.company_members(company_id,user_id),
 foreign key(company_id,updated_by) references public.company_members(company_id,user_id)
);
create table public.supplier_ledger_entries (
 company_id uuid not null, supplier_key text not null check(supplier_key='jotun'), id uuid not null,
 ordinal integer not null check(ordinal between 1 and 2147483646),
 kind text not null check(kind in ('opening','invoice','payment','adjustment','reversal')),
 reference text check(reference is null or (char_length(reference) between 1 and 80 and reference=btrim(reference))),
 document_date date not null check(document_date>=date '2000-01-01'),
 amount_piastres bigint not null check(amount_piastres between 0 and 10000000000),
 delta_piastres bigint not null check(abs(delta_piastres)=amount_piastres),
 balance_after_piastres bigint not null check(balance_after_piastres between -900000000000000 and 900000000000000),
 note text check(note is null or (char_length(note) between 1 and 500 and note=btrim(note))),
 reverses_id uuid, project_id uuid,
 request_id uuid not null, request_hash text not null check(request_hash ~ '^[a-f0-9]{64}$'),
 actor_id uuid not null, created_at timestamptz not null default clock_timestamp(),
 primary key(company_id,id),
 unique(company_id,supplier_key,ordinal), unique(company_id,request_id), unique(company_id,reverses_id),
 foreign key(company_id,supplier_key) references public.supplier_accounts(company_id,supplier_key),
 foreign key(company_id,reverses_id) references public.supplier_ledger_entries(company_id,id),
 foreign key(company_id,project_id) references public.projects(company_id,id),
 foreign key(company_id,actor_id) references public.company_members(company_id,user_id),
 check((kind='reversal')=(reverses_id is not null)),
 check(kind<>'opening' or ordinal=1), check(ordinal<>1 or kind='opening'),
 check(kind<>'invoice' or (delta_piastres>0 and reference is not null)),
 check(kind<>'payment' or delta_piastres<0),
 check(kind not in ('adjustment','reversal') or (amount_piastres>0 and note is not null)),
 check(project_id is null or kind in ('invoice','payment'))
);
create index supplier_accounts_created_by on public.supplier_accounts(company_id,created_by);
create index supplier_accounts_updated_by on public.supplier_accounts(company_id,updated_by);
create index supplier_ledger_actor on public.supplier_ledger_entries(company_id,actor_id);
create index supplier_ledger_project on public.supplier_ledger_entries(company_id,project_id) where project_id is not null;
revoke all on public.supplier_accounts,public.supplier_ledger_entries from public,anon,authenticated;
grant select on public.supplier_accounts,public.supplier_ledger_entries to authenticated;
grant all on public.supplier_accounts,public.supplier_ledger_entries to service_role;
alter table public.supplier_accounts enable row level security;
alter table public.supplier_ledger_entries enable row level security;
create policy supplier_account_finance_select on public.supplier_accounts for select to authenticated using(public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create policy supplier_ledger_finance_select on public.supplier_ledger_entries for select to authenticated using(public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create trigger supplier_ledger_immutable before update or delete on public.supplier_ledger_entries for each row execute function public._costing_immutable();
create function public._supplier_account_no_delete() returns trigger language plpgsql security definer set search_path='' as $$ begin perform public._fail('IMMUTABLE','لا يمكن حذف حساب المورد'); end $$;
revoke all on function public._supplier_account_no_delete() from public,anon,authenticated;
create trigger supplier_account_no_delete before delete on public.supplier_accounts for each row execute function public._supplier_account_no_delete();

create function public._supplier_today() returns date language sql stable security definer set search_path='' as $$ select (statement_timestamp() at time zone 'Africa/Cairo')::date $$;
revoke all on function public._supplier_today() from public,anon,authenticated;

create function public._supplier_entry_json(e public.supplier_ledger_entries) returns jsonb language sql stable security definer set search_path='' as $$
 select (to_jsonb(e)-'request_hash')||jsonb_build_object('reversed_by',(select r.id from public.supplier_ledger_entries r where r.company_id=e.company_id and r.reverses_id=e.id))
$$;
revoke all on function public._supplier_entry_json(public.supplier_ledger_entries) from public,anon,authenticated;

-- Replay lookup: same actor + same canonical payload returns the original receipt; any other reuse is a CONFLICT.
create function public._supplier_replay(_company uuid,_request uuid,_hash text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.supplier_ledger_entries; begin
 select * into e from public.supplier_ledger_entries x where x.company_id=_company and x.request_id=_request;
 if not found then return null; end if;
 if e.actor_id=auth.uid() and e.request_hash=_hash then return public._supplier_entry_json(e)||jsonb_build_object('replayed',true); end if;
 perform public._fail('CONFLICT','معرّف الطلب مستخدم لعملية مختلفة');
end $$;
revoke all on function public._supplier_replay(uuid,uuid,text) from public,anon,authenticated;

-- Single private posting path: exact expected version, server-derived delta, bounded signed balance, one audit.
create function public._supplier_post(_company uuid,_expected integer,_kind text,_ref text,_date date,_amount bigint,_delta bigint,_note text,_reverses uuid,_project uuid,_request uuid,_hash text,_label text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare acc public.supplier_accounts; nb numeric; e public.supplier_ledger_entries; begin
 select * into acc from public.supplier_accounts x where x.company_id=_company and x.supplier_key='jotun' for update;
 if not found then perform public._fail('CONFLICT','حساب جوتن غير مُهيأ بعد'); end if;
 if acc.version<>_expected then perform public._fail('CONFLICT','تغيّر حساب جوتن؛ حدّث الكشف وراجع من جديد'); end if;
 if acc.version>=2147483646 then perform public._fail('INVALID_INPUT','حد الإصدار'); end if;
 if _date<acc.opening_date or _date>public._supplier_today() then perform public._fail('INVALID_INPUT','تاريخ المستند يجب أن يكون بين تاريخ الرصيد الافتتاحي واليوم'); end if;
 nb:=acc.balance_piastres::numeric+_delta;
 if abs(nb)>900000000000000 then perform public._fail('INVALID_INPUT','الرصيد يتجاوز الحد المسموح'); end if;
 insert into public.supplier_ledger_entries(company_id,supplier_key,id,ordinal,kind,reference,document_date,amount_piastres,delta_piastres,balance_after_piastres,note,reverses_id,project_id,request_id,request_hash,actor_id)
 values(_company,'jotun',gen_random_uuid(),acc.version+1,_kind,_ref,_date,_amount,_delta,nb::bigint,_note,_reverses,_project,_request,_hash,auth.uid()) returning * into e;
 update public.supplier_accounts x set version=e.ordinal,balance_piastres=e.balance_after_piastres,updated_at=clock_timestamp(),updated_by=auth.uid() where x.company_id=_company and x.supplier_key='jotun';
 perform public._audit(_company,'supplier.'||_kind||'_recorded','supplier_ledger',e.id::text,jsonb_build_object('name',_label,'supplier','jotun','ordinal',e.ordinal,'delta_piastres',e.delta_piastres,'balance_after_piastres',e.balance_after_piastres));
 return public._supplier_entry_json(e)||jsonb_build_object('replayed',false);
end $$;
revoke all on function public._supplier_post(uuid,integer,text,text,date,bigint,bigint,text,uuid,uuid,uuid,text,text) from public,anon,authenticated;

create function public.supplier_account(_company uuid,_supplier text,_before integer default null,_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path='' as $$ declare acc public.supplier_accounts; rows jsonb; n integer; begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 if _supplier is distinct from 'jotun' or _limit is null or _limit not between 1 and 100 or (_before is not null and _before<1) then perform public._fail('INVALID_INPUT','طلب كشف غير صالح'); end if;
 select * into acc from public.supplier_accounts x where x.company_id=_company and x.supplier_key='jotun';
 if not found then
  return jsonb_build_object('company_id',_company,'supplier_key','jotun','initialized',false,'balance_piastres',null,'version',0,'opening_date',null,'entries','[]'::jsonb,'has_more',false,'observed_at',statement_timestamp(),'today',public._supplier_today());
 end if;
 select coalesce(jsonb_agg(public._supplier_entry_json(e) order by e.ordinal desc),'[]'),count(*) into rows,n from (
  select * from public.supplier_ledger_entries x where x.company_id=_company and x.supplier_key='jotun' and (_before is null or x.ordinal<_before) order by x.ordinal desc limit _limit+1) e;
 if n>_limit then rows:=rows-_limit; end if;
 return jsonb_build_object('company_id',_company,'supplier_key','jotun','initialized',true,'balance_piastres',acc.balance_piastres,'version',acc.version,'opening_date',acc.opening_date,
  'entries',rows,'has_more',n>_limit,'observed_at',statement_timestamp(),'today',public._supplier_today());
end $$;

create function public.supplier_initialize(_company uuid,_supplier text,_request uuid,_direction text,_amount bigint,_date date,_note text) returns jsonb
language plpgsql security definer set search_path='' as $$ declare h text; r jsonb; nt text:=nullif(btrim(coalesce(_note,'')),''); d bigint; e public.supplier_ledger_entries; begin
 perform public._costing_lock(_company);
 if _supplier is distinct from 'jotun' or _request is null or _direction is null or _direction not in ('owed','credit') or _amount is null or _amount not between 0 and 10000000000
  or _date is null or _date<date '2000-01-01' or _date>public._supplier_today() or (nt is not null and char_length(nt)>500) then perform public._fail('INVALID_INPUT','بيانات الرصيد الافتتاحي غير صالحة'); end if;
 d:=case when _direction='credit' then -_amount else _amount end;
 h:=encode(sha256(convert_to(jsonb_build_object('op','initialize','supplier','jotun','delta',d,'date',_date,'note',nt)::text,'UTF8')),'hex');
 r:=public._supplier_replay(_company,_request,h); if r is not null then return r; end if;
 perform 1 from public.supplier_accounts x where x.company_id=_company and x.supplier_key='jotun' for update;
 if found then perform public._fail('CONFLICT','الرصيد الافتتاحي مسجّل بالفعل؛ استخدم تسوية افتتاحية'); end if;
 insert into public.supplier_accounts(company_id,supplier_key,version,balance_piastres,opening_date,created_by,updated_by) values(_company,'jotun',1,d,_date,auth.uid(),auth.uid());
 insert into public.supplier_ledger_entries(company_id,supplier_key,id,ordinal,kind,reference,document_date,amount_piastres,delta_piastres,balance_after_piastres,note,request_id,request_hash,actor_id)
 values(_company,'jotun',gen_random_uuid(),1,'opening',null,_date,_amount,d,d,nt,_request,h,auth.uid()) returning * into e;
 perform public._audit(_company,'supplier.opening_recorded','supplier_ledger',e.id::text,jsonb_build_object('name','جوتن — رصيد افتتاحي','supplier','jotun','ordinal',1,'delta_piastres',d,'balance_after_piastres',d));
 return public._supplier_entry_json(e)||jsonb_build_object('replayed',false);
end $$;

create function public.supplier_record(_company uuid,_supplier text,_request uuid,_expected integer,_kind text,_reference text,_date date,_amount bigint,_direction text,_note text,_project uuid) returns jsonb
language plpgsql security definer set search_path='' as $$ declare h text; r jsonb; rf text:=nullif(btrim(coalesce(_reference,'')),''); nt text:=nullif(btrim(coalesce(_note,'')),''); d bigint; label text; begin
 perform public._costing_lock(_company);
 if _supplier is distinct from 'jotun' or _request is null or _expected is null or _expected<1 or _kind is null or _kind not in ('invoice','payment','adjustment')
  or _amount is null or _amount not between 1 and 10000000000 or _date is null or (rf is not null and char_length(rf)>80) or (nt is not null and char_length(nt)>500)
  or (_kind='invoice' and rf is null) or (_kind='adjustment' and (nt is null or _direction is null or _direction not in ('owed','credit') or _project is not null))
  or (_kind<>'adjustment' and _direction is not null) then perform public._fail('INVALID_INPUT','بيانات الحركة غير صالحة'); end if;
 if _project is not null and not exists(select 1 from public.projects p where p.company_id=_company and p.id=_project) then perform public._fail('INVALID_INPUT','المشروع غير موجود في هذه الشركة'); end if;
 -- Server derives the signed movement: invoice increases what we owe, paid payment decreases it.
 d:=case _kind when 'invoice' then _amount when 'payment' then -_amount else case when _direction='credit' then -_amount else _amount end end;
 h:=encode(sha256(convert_to(jsonb_build_object('op',_kind,'supplier','jotun','expected',_expected,'reference',rf,'date',_date,'delta',d,'note',nt,'project',_project)::text,'UTF8')),'hex');
 r:=public._supplier_replay(_company,_request,h); if r is not null then return r; end if;
 label:='جوتن — '||case _kind when 'invoice' then 'فاتورة' when 'payment' then 'دفعة مسددة' else 'تسوية افتتاحية' end||coalesce(' '||rf,'');
 return public._supplier_post(_company,_expected,_kind,rf,_date,_amount,d,nt,null,_project,_request,h,label);
end $$;

create function public.supplier_reverse(_company uuid,_supplier text,_request uuid,_expected integer,_entry uuid,_reason text) returns jsonb
language plpgsql security definer set search_path='' as $$ declare h text; r jsonb; rs text:=btrim(coalesce(_reason,'')); t public.supplier_ledger_entries; begin
 perform public._costing_lock(_company);
 if _supplier is distinct from 'jotun' or _request is null or _expected is null or _expected<1 or _entry is null or char_length(rs) not between 3 and 500 then perform public._fail('INVALID_INPUT','سبب العكس مطلوب'); end if;
 h:=encode(sha256(convert_to(jsonb_build_object('op','reversal','supplier','jotun','expected',_expected,'entry',_entry,'reason',rs)::text,'UTF8')),'hex');
 r:=public._supplier_replay(_company,_request,h); if r is not null then return r; end if;
 select * into t from public.supplier_ledger_entries x where x.company_id=_company and x.supplier_key='jotun' and x.id=_entry;
 if not found then perform public._fail('INVALID_INPUT','الحركة غير موجودة في حساب هذه الشركة'); end if;
 if t.kind='reversal' then perform public._fail('IMMUTABLE','لا يمكن عكس حركة عكس'); end if;
 if t.kind='opening' then perform public._fail('IMMUTABLE','الرصيد الافتتاحي لا يُعكس؛ استخدم تسوية افتتاحية'); end if;
 if exists(select 1 from public.supplier_ledger_entries x where x.company_id=_company and x.reverses_id=_entry) then perform public._fail('CONFLICT','الحركة معكوسة بالفعل'); end if;
 return public._supplier_post(_company,_expected,'reversal',t.reference,public._supplier_today(),t.amount_piastres,-t.delta_piastres,rs,_entry,null,_request,h,'جوتن — عكس حركة رقم '||t.ordinal);
end $$;

revoke all on function public.supplier_account(uuid,text,integer,integer),public.supplier_initialize(uuid,text,uuid,text,bigint,date,text),
 public.supplier_record(uuid,text,uuid,integer,text,text,date,bigint,text,text,uuid),public.supplier_reverse(uuid,text,uuid,integer,uuid,text) from public,anon,authenticated;
grant execute on function public.supplier_account(uuid,text,integer,integer),public.supplier_initialize(uuid,text,uuid,text,bigint,date,text),
 public.supplier_record(uuid,text,uuid,integer,text,text,date,bigint,text,text,uuid),public.supplier_reverse(uuid,text,uuid,integer,uuid,text) to authenticated;

-- Owner activity allowlist gains the five supplier ledger actions (label read from audit details.name). Phase B body otherwise identical.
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
 ('cost_material.saved','cost_material.deleted','piece_cost.saved','price_list.price_updated','invitation.created','invitation.accepted','invitation.revoked','member.role_changed','member.revoked','company.renamed','pdf_import.committed','project.revision_saved','supplier.opening_recorded','supplier.invoice_recorded','supplier.payment_recorded','supplier.adjustment_recorded','supplier.reversal_recorded') order by l.created_at desc,l.id desc limit 1) a on true
 left join public.cost_materials cm on cm.company_id=m.company_id and a.entity='cost_material' and cm.id::text=a.entity_id
 left join public.custom_pieces cp on cp.company_id=m.company_id and a.entity in ('piece_cost','price_list') and cp.item_key::text=a.entity_id
 where m.company_id=_company;
 return result;
end $$;
notify pgrst,'reload schema';
