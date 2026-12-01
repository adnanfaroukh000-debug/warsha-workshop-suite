-- External database only. Apply after the existing team-management-activity SQL,
-- a committed team-admin-role.sql, and team-admin-roster.sql. If the scoped
-- project SQL is pending, apply project-hierarchy.sql after these role changes.
-- After applying, enable public.require_signup_invitation as the Before User Created
-- Auth Hook, with email confirmation enabled. Apply and enable the hook before
-- exposing the activation UI. The hook assumes the owner's Auth account exists.
begin;

alter table public.invitations
  add column role_change_user_id uuid,
  add column role_change_expected_at timestamptz,
  add constraint invitation_role_change_target check (
    (role_change_user_id is null) = (role_change_expected_at is null)
  );

-- Retain the original operational roles' access. New review and administration
-- roles only see the data granted by their dedicated policies and RPCs.
alter policy "members read materials" on public.raw_materials using (
  public.has_company_role(company_id, array['owner','accountant','warehouse','factory']::public.app_role[])
);
alter policy "members read products" on public.products using (
  public.has_company_role(company_id, array['owner','accountant','warehouse','factory']::public.app_role[])
);
alter policy "members read recipes" on public.product_recipe_items using (
  public.has_company_role(company_id, array['owner','accountant','warehouse','factory']::public.app_role[])
);
alter policy "members read work orders" on public.work_orders using (
  public.has_company_role(company_id, array['owner','accountant','warehouse','factory']::public.app_role[])
);

create function public._invite_issuer_can_grant(_company uuid, _issuer uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.company_members m
    join public.companies c on c.id = m.company_id
    join auth.users u on u.id = m.user_id
    where m.company_id = _company and m.user_id = _issuer and m.active and m.preview_role is null
      and u.email_confirmed_at is not null and u.deleted_at is null and not coalesce(u.is_anonymous, false)
      and (u.banned_until is null or u.banned_until <= now())
      and _role <> 'owner'
      and ((m.role = 'owner' and c.owner_user_id = m.user_id)
        or (m.role = 'admin' and _role in ('auditor', 'viewer', 'warehouse', 'factory')))
  )
$$;

revoke all on function public._invite_issuer_can_grant(uuid, uuid, public.app_role)
  from public, anon, authenticated;

create function public.require_signup_invitation(event jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  email_address text := lower(btrim(event #>> '{user,email}'));
begin
  if email_address is not null and email_address <> ''
    and coalesce(event #>> '{user,is_anonymous}', 'false') = 'false'
    and exists (
      select 1 from public.invitations i
      where i.email = email_address and i.status = 'pending' and i.role_change_user_id is null
        and public._invite_issuer_can_grant(i.company_id, i.invited_by, i.role)
    )
  then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Invitation required'));
end $$;

-- Both existing role-change entry points go through this function. Record a
-- pending assignment for the verified member and apply it at their next bootstrap.
create or replace function public.update_member_role(_company uuid, _user uuid, _role public.app_role)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_member public.company_members;
  v_email text;
  v_invitation uuid;
begin
  perform public._team_lock(_company);
  if not public._invite_issuer_can_grant(_company, auth.uid(), _role) then
    perform public._fail('INVALID_ROLE', 'هذا الدور خارج صلاحيات الدعوة');
  end if;
  select * into v_member from public.company_members
    where company_id = _company and user_id = _user for update;
  if not found then perform public._fail('NOT_FOUND', 'العضو غير موجود'); end if;
  if v_member.role = 'owner' or _user = (select owner_user_id from public.companies where id = _company) then
    perform public._fail('OWNER_PROTECTED', 'لا يمكن تعديل دور المالك');
  end if;
  if not v_member.active then perform public._fail('INVALID_STATE', 'أعد دعوة العضو غير النشط'); end if;
  if v_member.role = _role then return; end if;
  select lower(u.email) into v_email from auth.users u where u.id = _user and u.email_confirmed_at is not null;
  if v_email is null then perform public._fail('INVALID_STATE', 'البريد الإلكتروني غير مؤكد'); end if;
  if exists (select 1 from public.invitations where company_id = _company and email = v_email and status = 'pending') then
    perform public._fail('ALREADY_INVITED', 'توجد دعوة معلّقة لهذا البريد بالفعل');
  end if;
  insert into public.invitations(company_id, email, role, invited_by, created_at, role_change_user_id, role_change_expected_at)
    values (_company, v_email, _role, auth.uid(), clock_timestamp(), _user, v_member.updated_at)
    returning id into v_invitation;
  perform public._audit(_company, 'invitation.created', 'invitation', v_invitation::text,
    jsonb_build_object('email', v_email, 'role', _role, 'role_change', true));
end $$;

revoke all on function public.require_signup_invitation(jsonb) from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.require_signup_invitation(jsonb) to supabase_auth_admin;

create or replace function public.invite_member(_company uuid, _email text, _role public.app_role)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(_email, ''))); v_id uuid;
begin
  perform public._team_lock(_company, false);
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
    perform public._fail('INVALID_INPUT', 'البريد الإلكتروني غير صالح');
  end if;
  if _role is null or _role = 'owner' then
    perform public._fail('INVALID_ROLE', 'لا يمكن دعوة عضو بدور المالك');
  end if;
  if not public._invite_issuer_can_grant(_company, auth.uid(), _role) then
    perform public._fail('FORBIDDEN', 'هذا الدور خارج صلاحيات الدعوة');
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
  existing_member public.company_members;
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
    if not public._invite_issuer_can_grant(inv.company_id, inv.invited_by, inv.role) then continue; end if;
    perform 1 from public.company_members where company_id=inv.company_id and user_id=v_uid for update;
    if inv.role_change_user_id is not null then
      if inv.role_change_user_id <> v_uid then continue; end if;
      select * into existing_member from public.company_members where company_id = inv.company_id and user_id = v_uid;
      if not found or not existing_member.active or existing_member.role = 'owner'
        or existing_member.updated_at <> inv.role_change_expected_at then
        update public.invitations set status = 'revoked' where id = inv.id;
        continue;
      end if;
      update public.company_members set role = inv.role, email = v_email, updated_at = clock_timestamp()
        where id = existing_member.id;
      update public.invitations set status = 'accepted', accepted_by = v_uid, accepted_at = clock_timestamp() where id = inv.id;
      perform public._audit(inv.company_id, 'member.role_changed', 'member', v_uid::text,
        jsonb_build_object('email', v_email, 'from', existing_member.role, 'to', inv.role, 'invitation_id', inv.id));
      continue;
    end if;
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



-- Auditors see event metadata only, including no payload, balances or prices.
create function public.auditor_activity(_company uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_role(_company, array['auditor']::public.app_role[]);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id, 'company_id', a.company_id, 'actor_email', a.actor_email,
      'action', a.action, 'entity', a.entity, 'created_at', a.created_at
    ) order by a.created_at desc, a.id desc)
    from (
      select id, company_id, actor_email, action, entity, created_at from public.audit_logs
      where company_id = _company order by created_at desc, id desc limit 500
    ) a
  ), '[]'::jsonb);
end $$;

revoke all on function public.auditor_activity(uuid) from public, anon, authenticated;
grant execute on function public.auditor_activity(uuid) to authenticated;

commit;
