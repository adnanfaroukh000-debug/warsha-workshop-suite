-- ALREADY APPLIED / DO NOT REAPPLY. Root applied this exact body externally via MCP on Cairo 2026-11-15.
-- Migration: owner_team_management_presence_and_activity. External database only; never execute via inherited backend.
-- Additive follow-up to applied core/costing/notifications/deletion. No ERP dependencies or backfill.
-- All serialized team/heartbeat operations acquire company first, then membership/invitation.
create function public._team_lock(_company uuid, _owner boolean default true) returns void
language plpgsql security definer set search_path='' as $$ begin
 if not public._confirmed_actor() or not public.is_company_member(_company) then perform public._fail('FORBIDDEN','عضوية غير متاحة'); end if;
 if _owner then perform public._require_role(_company,array['owner']::public.app_role[]); end if;
 perform 1 from public.companies where id=_company for update;
 if not found then perform public._fail('FORBIDDEN','الشركة غير متاحة'); end if;
 perform 1 from public.company_members where company_id=_company and user_id=auth.uid() and active for share;
 if not found or not public._confirmed_actor() then perform public._fail('FORBIDDEN','عضوية غير متاحة'); end if;
 if _owner then
  perform public._require_role(_company,array['owner']::public.app_role[]);
  if not exists(select 1 from public.companies where id=_company and owner_user_id=auth.uid()) then perform public._fail('FORBIDDEN','المالك فقط'); end if;
 end if;
end $$;
revoke all on function public._team_lock(uuid,boolean) from public,anon,authenticated;

create or replace function public.invite_member(_company uuid, _email text, _role public.app_role)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(_email, ''))); v_id uuid;
begin
  perform public._team_lock(_company);
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
    perform public._fail('INVALID_INPUT', 'البريد الإلكتروني غير صالح');
  end if;
  if _role is null or _role = 'owner' then
    perform public._fail('INVALID_ROLE', 'لا يمكن دعوة عضو بدور المالك');
  end if;
  if exists (select 1 from public.company_members where company_id = _company and email = v_email and active) then
    perform public._fail('ALREADY_MEMBER', 'هذا البريد عضو بالفعل في الشركة');
  end if;
  if exists (select 1 from public.invitations where company_id = _company and email = v_email and status = 'pending') then
    perform public._fail('ALREADY_INVITED', 'توجد دعوة معلّقة لهذا البريد بالفعل');
  end if;
  insert into public.invitations(company_id, email, role, invited_by, created_at) values (_company, v_email, _role, auth.uid(), clock_timestamp()) returning id into v_id;
  perform public._audit(_company, 'invitation.created', 'invitation', v_id::text, jsonb_build_object('email', v_email, 'role', _role));
  return v_id;
end $$;


create or replace function public.revoke_invitation(_invitation uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_inv public.invitations;
begin
  select * into v_inv from public.invitations where id = _invitation;
  if not found then perform public._fail('NOT_FOUND','الدعوة غير موجودة'); end if;
  perform public._team_lock(v_inv.company_id);
  select * into v_inv from public.invitations where id = _invitation for update;
  if not found then perform public._fail('NOT_FOUND', 'الدعوة غير موجودة'); end if;
  
  if v_inv.status <> 'pending' then perform public._fail('INVALID_STATE', 'لا يمكن إلغاء دعوة غير معلّقة'); end if;
  update public.invitations set status = 'revoked' where id = _invitation;
  perform public._audit(v_inv.company_id, 'invitation.revoked', 'invitation', _invitation::text, jsonb_build_object('email', v_inv.email));
end $$;


create or replace function public.update_member_role(_company uuid, _user uuid, _role public.app_role)
returns void language plpgsql security definer set search_path = '' as $$
declare v_member public.company_members;
begin
  perform public._team_lock(_company);
  if _role is null or _role = 'owner' then perform public._fail('INVALID_ROLE', 'لا يمكن منح دور المالك'); end if;
  select * into v_member from public.company_members where company_id = _company and user_id = _user for update;
  if not found then perform public._fail('NOT_FOUND', 'العضو غير موجود'); end if;
  if v_member.role = 'owner' or _user=(select owner_user_id from public.companies where id=_company) then perform public._fail('OWNER_PROTECTED', 'لا يمكن تعديل دور المالك'); end if;
  if not v_member.active then perform public._fail('INVALID_STATE','أعد دعوة العضو غير النشط'); end if;
  update public.company_members set role = _role, updated_at = clock_timestamp() where id = v_member.id;
  perform public._audit(_company, 'member.role_changed', 'member', _user::text,
    jsonb_build_object('email', v_member.email, 'from', v_member.role, 'to', _role));
end $$;


create or replace function public.revoke_member(_company uuid, _user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_member public.company_members;
begin
  perform public._team_lock(_company);
  select * into v_member from public.company_members where company_id = _company and user_id = _user for update;
  if not found then perform public._fail('NOT_FOUND', 'العضو غير موجود'); end if;
  if v_member.role = 'owner' or _user=(select owner_user_id from public.companies where id=_company) then perform public._fail('OWNER_PROTECTED', 'لا يمكن إلغاء عضوية المالك'); end if;
  update public.invitations set status='revoked' where company_id=_company and status='pending'
    and (lower(email)=lower(v_member.email) or lower(email)=(select lower(u.email) from auth.users u where u.id=_user));
  update public.company_members set active = false, updated_at = clock_timestamp() where id = v_member.id;
  perform public._audit(_company, 'member.revoked', 'member', _user::text, jsonb_build_object('email', v_member.email, 'role', v_member.role));
end $$;


-- UI stale-edit wrappers retain and harden legacy entry points; all share the same company lock.
create function public.team_change_member(_company uuid,_user uuid,_role public.app_role,_expected_updated_at timestamptz) returns void
language plpgsql security definer set search_path='' as $$ begin
 perform public._team_lock(_company);
 if not exists(select 1 from public.company_members where company_id=_company and user_id=_user and updated_at=_expected_updated_at) then perform public._fail('CONFLICT','تغير العضو؛ حدّث القائمة'); end if;
 perform public.update_member_role(_company,_user,_role);
end $$;
create function public.team_revoke_member(_company uuid,_user uuid,_expected_updated_at timestamptz) returns void
language plpgsql security definer set search_path='' as $$ begin
 perform public._team_lock(_company);
 if not exists(select 1 from public.company_members where company_id=_company and user_id=_user and updated_at=_expected_updated_at) then perform public._fail('CONFLICT','تغير العضو؛ حدّث القائمة'); end if;
 perform public.revoke_member(_company,_user);
end $$;
create or replace function public.set_role_preview(_company uuid,_role public.app_role) returns void
language plpgsql security definer set search_path='' as $$ begin
 perform public._team_lock(_company,false);
 if not exists(select 1 from public.company_members m join public.companies c on c.id=m.company_id where m.company_id=_company and m.user_id=auth.uid() and m.role='owner' and c.owner_user_id=auth.uid()) then perform public._fail('FORBIDDEN','المالك فقط'); end if;
 update public.company_members set preview_role=case when _role='owner' then null else _role end,updated_at=clock_timestamp() where company_id=_company and user_id=auth.uid();
 perform public._audit(_company,'owner.role_preview','member',auth.uid()::text,jsonb_build_object('preview_role',_role));
end $$;

create or replace function public.bootstrap_session()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmed timestamptz;
  v_owner_email text;
  v_company uuid;
  candidate record;
  inv public.invitations;
begin
  if v_uid is null then
    perform public._fail('NOT_AUTHENTICATED', 'يجب تسجيل الدخول أولاً');
  end if;

  select lower(u.email), u.email_confirmed_at into v_email, v_confirmed from auth.users u where u.id = v_uid;
  if not public._confirmed_actor() then
    return jsonb_build_object('email_verified', false, 'email', v_email, 'memberships', '[]'::jsonb);
  end if;

  select lower(value) into v_owner_email from public.app_config where key = 'owner_email';
  if v_owner_email is not null and v_email = v_owner_email then
    insert into public.companies(name, owner_user_id) values ('ورشة', v_uid)
      on conflict (owner_user_id) where not is_demo do nothing
      returning id into v_company;
    if v_company is not null then
      insert into public.company_members(company_id, user_id, email, role) values (v_company, v_uid, v_email, 'owner');
      perform public._audit(v_company, 'owner.initialized', 'company', v_company::text, jsonb_build_object('email', v_email));
    end if;
  end if;

  -- Never lock invitation before company. Re-read every candidate after serialization.
  for candidate in select id,company_id from public.invitations where email=v_email and status='pending' order by company_id,id loop
    perform 1 from public.companies where id=candidate.company_id for update;
    if not found then continue; end if;
    select * into inv from public.invitations where id=candidate.id and company_id=candidate.company_id for update;
    if not found then continue; end if;
    if inv.status<>'pending' or inv.email<>v_email or inv.role='owner' or not public._confirmed_actor() then continue; end if;
    if not exists(select 1 from public.company_members m join public.companies c on c.id=m.company_id join auth.users u on u.id=m.user_id
       where c.id=inv.company_id and c.owner_user_id=inv.invited_by and m.user_id=inv.invited_by and m.active and m.role='owner' and m.preview_role is null
       and u.email_confirmed_at is not null and u.deleted_at is null and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<=clock_timestamp())) then continue; end if;
    perform 1 from public.company_members where company_id=inv.company_id and user_id=v_uid for update;
    if exists(select 1 from public.company_members where company_id=inv.company_id and user_id=v_uid and (role='owner' or active)) then continue; end if;
    -- An old email alias may become the confirmed address later. Only a deliberate
    -- invitation strictly newer than the inactive membership revision can reactivate it.
    if exists(select 1 from public.company_members where company_id=inv.company_id and user_id=v_uid and not active and inv.created_at<=updated_at) then continue; end if;
    if v_uid=(select owner_user_id from public.companies where id=inv.company_id) then continue; end if;
    insert into public.company_members(company_id,user_id,email,role) values(inv.company_id,v_uid,v_email,inv.role)
    on conflict(company_id,user_id) do update set role=excluded.role,active=true,email=excluded.email,preview_role=null,updated_at=clock_timestamp();
    update public.invitations set status='accepted',accepted_by=v_uid,accepted_at=clock_timestamp() where id=inv.id;
    perform public._audit(inv.company_id,'invitation.accepted','member',v_uid::text,jsonb_build_object('email',v_email,'role',inv.role));
  end loop;

  return jsonb_build_object(
    'email_verified', true,
    'email', v_email,
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'company_id', c.id, 'company_name', c.name, 'is_demo', c.is_demo,
        'role', m.role, 'preview_role', m.preview_role, 'membership_revision', m.updated_at::text,
        'effective_role', case when m.role = 'owner' and m.preview_role is not null then m.preview_role else m.role end
      ) order by c.is_demo, c.created_at)
      from public.company_members m join public.companies c on c.id = m.company_id
      where m.user_id = v_uid and m.active), '[]'::jsonb)
  );
end $$;


create table public.member_presence (
 company_id uuid not null,
 user_id uuid not null,
 last_seen_at timestamptz not null,
 primary key(company_id,user_id),
 foreign key(company_id,user_id) references public.company_members(company_id,user_id) on delete cascade
);
revoke all on public.member_presence from public,anon,authenticated;
grant select on public.member_presence to authenticated;
grant all on public.member_presence to service_role;
alter table public.member_presence enable row level security;
create policy owner_reads_presence on public.member_presence for select to authenticated using(public.has_company_role(company_id,array['owner']::public.app_role[]));
create index member_presence_recent on public.member_presence(company_id,last_seen_at desc);
create index if not exists audit_logs_member_recent on public.audit_logs(company_id,actor_id,created_at desc,id desc);
create function public.membership_heartbeat(_company uuid) returns jsonb
language plpgsql security definer set search_path='' as $$ declare m public.company_members; t timestamptz; begin
 perform public._team_lock(_company,false);
 t:=clock_timestamp();
 select * into m from public.company_members where company_id=_company and user_id=auth.uid();
 insert into public.member_presence values(_company,auth.uid(),t) on conflict(company_id,user_id) do update set last_seen_at=excluded.last_seen_at where public.member_presence.last_seen_at<=t-interval '40 seconds';
 return jsonb_build_object('company_id',_company,'user_id',auth.uid(),'role',m.role,'effective_role',case when m.role='owner' then coalesce(m.preview_role,m.role) else m.role end,'membership_revision',m.updated_at::text,'server_time',t);
end $$;
-- No historical synthesis: all current costing writes already call _audit, including deletion.
create function public.owner_team_activity(_company uuid) returns jsonb
language plpgsql security definer set search_path='' as $$ declare result jsonb; begin
 perform public._team_lock(_company);
 select jsonb_build_object('observed_at',clock_timestamp(),'members',coalesce(jsonb_agg(jsonb_build_object(
 'id',m.id,'user_id',m.user_id,'email',m.email,'role',m.role,'active',m.active,'created_at',m.created_at,'updated_at',m.updated_at::text,
 'protected_owner',m.role='owner' or m.user_id=c.owner_user_id,'last_seen_at',p.last_seen_at,
 'latest_action',case when a.id is null then null else jsonb_build_object('action',a.action,'entity',a.entity,'entity_id',a.entity_id,'created_at',a.created_at,
 'entity_name',coalesce(cm.name,a.details->>'name',a.details->>'email')) end
 ) order by m.created_at),'[]'::jsonb)) into result
 from public.company_members m join public.companies c on c.id=m.company_id
 left join public.member_presence p on p.company_id=m.company_id and p.user_id=m.user_id
 left join lateral(select * from public.audit_logs l where l.company_id=m.company_id and l.actor_id=m.user_id and l.action in
 ('cost_material.saved','cost_material.deleted','piece_cost.saved','price_list.price_updated','invitation.created','invitation.accepted','invitation.revoked','member.role_changed','member.revoked','company.renamed') order by l.created_at desc,l.id desc limit 1) a on true
 left join public.cost_materials cm on cm.company_id=m.company_id and a.entity='cost_material' and cm.id::text=a.entity_id
 where m.company_id=_company;
 return result;
end $$;
do $$ declare signature text; begin
 foreach signature in array array['invite_member(uuid,text,public.app_role)','revoke_invitation(uuid)','update_member_role(uuid,uuid,public.app_role)','revoke_member(uuid,uuid)','bootstrap_session()','set_role_preview(uuid,public.app_role)','team_change_member(uuid,uuid,public.app_role,timestamptz)','team_revoke_member(uuid,uuid,timestamptz)','membership_heartbeat(uuid)','owner_team_activity(uuid)'] loop
 execute 'revoke all on function public.'||signature||' from public,anon,authenticated';
 execute 'grant execute on function public.'||signature||' to authenticated';
 end loop;
end $$;
