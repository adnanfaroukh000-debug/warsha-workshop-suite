-- =====================================================================
-- ورشة — core schema: companies, membership, inventory, production, sales, audit
-- All business writes go through SECURITY DEFINER RPCs with explicit role checks.
-- Clients get SELECT only (via RLS); monetary data lives in separate *_finance / *_costs / sales tables.
-- =====================================================================

create type public.app_role as enum ('owner', 'accountant', 'warehouse', 'factory');
create type public.work_order_status as enum ('queued', 'working', 'completed');
create type public.movement_kind as enum ('material_receive', 'material_issue', 'material_consume', 'product_in', 'product_sale');

-- ---------- private config (no client access at all) ----------
create table public.app_config (
  key text primary key,
  value text not null
);
grant all on public.app_config to service_role;
alter table public.app_config enable row level security;
insert into public.app_config(key, value) values ('owner_email', 'adnan.faroukh000@gmail.com');

-- ---------- companies & membership ----------
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  is_demo boolean not null default false,
  owner_user_id uuid not null,
  created_at timestamptz not null default now()
);
create unique index companies_one_real_per_owner on public.companies(owner_user_id) where not is_demo;
create unique index companies_one_demo_per_owner on public.companies(owner_user_id) where is_demo;

create table public.company_members (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null,
  email text not null,
  role public.app_role not null,
  preview_role public.app_role,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, user_id),
  constraint preview_only_for_owner check (preview_role is null or role = 'owner'),
  constraint preview_not_owner check (preview_role is null or preview_role <> 'owner')
);
create unique index company_members_one_owner on public.company_members(company_id) where role = 'owner';
create index company_members_user_idx on public.company_members(user_id);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role public.app_role not null check (role <> 'owner'),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  invited_by uuid not null,
  accepted_by uuid,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index invitations_one_pending on public.invitations(company_id, email) where status = 'pending';
create index invitations_email_idx on public.invitations(email) where status = 'pending';

-- ---------- raw materials ----------
create table public.raw_materials (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  unit text not null check (char_length(btrim(unit)) between 1 and 30),
  stock_qty integer not null default 0 check (stock_qty >= 0),
  min_stock integer not null default 0 check (min_stock >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, name)
);
create index raw_materials_company_idx on public.raw_materials(company_id);

-- monetary projection (finance roles only)
create table public.raw_material_finance (
  material_id uuid primary key references public.raw_materials(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  stock_value_piastres bigint not null default 0 check (stock_value_piastres >= 0),
  last_unit_cost_piastres bigint not null default 0 check (last_unit_cost_piastres >= 0),
  updated_at timestamptz not null default now()
);
create index raw_material_finance_company_idx on public.raw_material_finance(company_id);

-- ---------- products ----------
create table public.products (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  finished_qty integer not null default 0 check (finished_qty >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, name)
);
create index products_company_idx on public.products(company_id);

create table public.product_recipe_items (
  product_id uuid not null references public.products(id) on delete cascade,
  material_id uuid not null references public.raw_materials(id) on delete restrict,
  company_id uuid not null references public.companies(id) on delete cascade,
  qty_per_piece integer not null check (qty_per_piece > 0 and qty_per_piece <= 100000),
  primary key (product_id, material_id)
);
create index product_recipe_company_idx on public.product_recipe_items(company_id);

create table public.product_finance (
  product_id uuid primary key references public.products(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  labor_piastres bigint not null default 0 check (labor_piastres >= 0),
  packaging_piastres bigint not null default 0 check (packaging_piastres >= 0),
  transport_piastres bigint not null default 0 check (transport_piastres >= 0),
  other_overhead_piastres bigint not null default 0 check (other_overhead_piastres >= 0),
  suggested_price_piastres bigint not null default 0 check (suggested_price_piastres >= 0),
  finished_value_piastres bigint not null default 0 check (finished_value_piastres >= 0),
  updated_at timestamptz not null default now()
);
create index product_finance_company_idx on public.product_finance(company_id);

-- ---------- production ----------
create table public.work_orders (
  id uuid primary key default gen_random_uuid(),
  order_no bigint generated always as identity,
  company_id uuid not null references public.companies(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  product_name text not null,
  quantity integer not null check (quantity > 0 and quantity <= 100000),
  due_date date,
  note text check (note is null or char_length(note) <= 500),
  status public.work_order_status not null default 'queued',
  idempotency_key uuid not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  started_by uuid,
  completed_at timestamptz,
  completed_by uuid,
  unique (company_id, idempotency_key)
);
create index work_orders_company_idx on public.work_orders(company_id, created_at desc);

create table public.work_order_costs (
  work_order_id uuid primary key references public.work_orders(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  materials_cost_piastres bigint not null check (materials_cost_piastres >= 0),
  labor_piastres bigint not null check (labor_piastres >= 0),
  overhead_piastres bigint not null check (overhead_piastres >= 0),
  total_cost_piastres bigint not null check (total_cost_piastres >= 0),
  unit_cost_piastres numeric(20,4) not null check (unit_cost_piastres >= 0),
  created_at timestamptz not null default now()
);
create index work_order_costs_company_idx on public.work_order_costs(company_id);

-- ---------- sales (finance only, immutable) ----------
create table public.sales (
  id uuid primary key default gen_random_uuid(),
  sale_no bigint generated always as identity,
  company_id uuid not null references public.companies(id),
  product_id uuid not null references public.products(id),
  product_name text not null,
  customer_name text not null check (char_length(btrim(customer_name)) between 2 and 120),
  quantity integer not null check (quantity > 0),
  unit_price_piastres bigint not null check (unit_price_piastres >= 0),
  revenue_piastres bigint not null,
  unit_cost_piastres numeric(20,4) not null,
  cogs_piastres bigint not null,
  gross_profit_piastres bigint not null,
  sale_date date not null,
  idempotency_key uuid not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (company_id, idempotency_key)
);
create index sales_company_date_idx on public.sales(company_id, sale_date desc);

-- ---------- stock movements (quantities) + costs (finance) ----------
create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  kind public.movement_kind not null,
  material_id uuid references public.raw_materials(id),
  product_id uuid references public.products(id),
  item_name text not null,
  quantity integer not null check (quantity > 0),
  balance_after integer not null check (balance_after >= 0),
  reason text,
  work_order_id uuid references public.work_orders(id),
  sale_id uuid references public.sales(id),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint movement_one_item check ((material_id is null) <> (product_id is null))
);
create index stock_movements_company_idx on public.stock_movements(company_id, created_at desc);

create table public.stock_movement_costs (
  movement_id uuid primary key references public.stock_movements(id),
  company_id uuid not null references public.companies(id),
  unit_cost_piastres numeric(20,4) not null,
  total_cost_piastres bigint not null
);
create index stock_movement_costs_company_idx on public.stock_movement_costs(company_id);

-- ---------- audit (append-only) ----------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  actor_id uuid,
  actor_email text,
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_company_idx on public.audit_logs(company_id, created_at desc);

-- ---------- immutability guard ----------
create or replace function public.prevent_mutation()
returns trigger language plpgsql set search_path = public as $$
begin
  raise exception using message = 'هذا السجل غير قابل للتعديل أو الحذف', hint = 'IMMUTABLE', errcode = 'P0001';
end $$;

create trigger sales_immutable before update or delete on public.sales for each row execute function public.prevent_mutation();
create trigger audit_immutable before update or delete on public.audit_logs for each row execute function public.prevent_mutation();
create trigger movements_immutable before update or delete on public.stock_movements for each row execute function public.prevent_mutation();
create trigger movement_costs_immutable before update or delete on public.stock_movement_costs for each row execute function public.prevent_mutation();
create trigger wo_costs_immutable before update or delete on public.work_order_costs for each row execute function public.prevent_mutation();

-- ---------- grants: SELECT only for authenticated; no anon ----------
grant select on public.companies, public.company_members, public.invitations,
  public.raw_materials, public.raw_material_finance, public.products, public.product_recipe_items,
  public.product_finance, public.work_orders, public.work_order_costs, public.sales,
  public.stock_movements, public.stock_movement_costs, public.audit_logs to authenticated;
grant all on public.companies, public.company_members, public.invitations,
  public.raw_materials, public.raw_material_finance, public.products, public.product_recipe_items,
  public.product_finance, public.work_orders, public.work_order_costs, public.sales,
  public.stock_movements, public.stock_movement_costs, public.audit_logs to service_role;

alter table public.companies enable row level security;
alter table public.company_members enable row level security;
alter table public.invitations enable row level security;
alter table public.raw_materials enable row level security;
alter table public.raw_material_finance enable row level security;
alter table public.products enable row level security;
alter table public.product_recipe_items enable row level security;
alter table public.product_finance enable row level security;
alter table public.work_orders enable row level security;
alter table public.work_order_costs enable row level security;
alter table public.sales enable row level security;
alter table public.stock_movements enable row level security;
alter table public.stock_movement_costs enable row level security;
alter table public.audit_logs enable row level security;

-- ---------- role helpers ----------
-- Effective role: an owner using "تجربة الصلاحيات" gets the previewed role everywhere (server-enforced).
create or replace function public.current_company_role(_company uuid)
returns public.app_role language sql stable security definer set search_path = public as $$
  select case when m.role = 'owner' and m.preview_role is not null then m.preview_role else m.role end
  from public.company_members m
  where m.company_id = _company and m.user_id = auth.uid() and m.active
$$;

create or replace function public.has_company_role(_company uuid, _roles public.app_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_company_role(_company) = any(_roles), false)
$$;

create or replace function public.is_company_member(_company uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.company_members m
                 where m.company_id = _company and m.user_id = auth.uid() and m.active)
$$;

-- ---------- RLS policies (read-only) ----------
create policy "members read company" on public.companies for select to authenticated
  using (public.is_company_member(id));
create policy "read own membership or owner reads all" on public.company_members for select to authenticated
  using (user_id = auth.uid() or public.has_company_role(company_id, array['owner']::public.app_role[]));
create policy "owner reads invitations" on public.invitations for select to authenticated
  using (public.has_company_role(company_id, array['owner']::public.app_role[]));
create policy "members read materials" on public.raw_materials for select to authenticated
  using (public.is_company_member(company_id));
create policy "finance reads material costs" on public.raw_material_finance for select to authenticated
  using (public.has_company_role(company_id, array['owner','accountant']::public.app_role[]));
create policy "members read products" on public.products for select to authenticated
  using (public.is_company_member(company_id));
create policy "members read recipes" on public.product_recipe_items for select to authenticated
  using (public.is_company_member(company_id));
create policy "finance reads product costs" on public.product_finance for select to authenticated
  using (public.has_company_role(company_id, array['owner','accountant']::public.app_role[]));
create policy "members read work orders" on public.work_orders for select to authenticated
  using (public.is_company_member(company_id));
create policy "finance reads work order costs" on public.work_order_costs for select to authenticated
  using (public.has_company_role(company_id, array['owner','accountant']::public.app_role[]));
create policy "finance reads sales" on public.sales for select to authenticated
  using (public.has_company_role(company_id, array['owner','accountant']::public.app_role[]));
create policy "stock roles read movements" on public.stock_movements for select to authenticated
  using (public.has_company_role(company_id, array['owner','accountant','warehouse']::public.app_role[]));
create policy "finance reads movement costs" on public.stock_movement_costs for select to authenticated
  using (public.has_company_role(company_id, array['owner','accountant']::public.app_role[]));
create policy "owner reads audit" on public.audit_logs for select to authenticated
  using (public.has_company_role(company_id, array['owner']::public.app_role[]));

-- ---------- internal helpers (not executable by clients) ----------
create or replace function public._fail(_code text, _msg text)
returns void language plpgsql set search_path = public as $$
begin
  raise exception using message = _msg, hint = _code, errcode = 'P0001';
end $$;

create or replace function public._require_role(_company uuid, _roles public.app_role[])
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    perform public._fail('NOT_AUTHENTICATED', 'يجب تسجيل الدخول أولاً');
  end if;
  if _company is null or not public.has_company_role(_company, _roles) then
    perform public._fail('FORBIDDEN', 'ليست لديك صلاحية لتنفيذ هذا الإجراء');
  end if;
end $$;

create or replace function public._audit(_company uuid, _action text, _entity text, _entity_id text, _details jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_logs(company_id, actor_id, actor_email, action, entity, entity_id, details)
  values (_company, auth.uid(),
          (select email from public.company_members where company_id = _company and user_id = auth.uid()),
          _action, _entity, _entity_id, coalesce(_details, '{}'::jsonb));
end $$;

-- share of a value pool for a quantity (exact for the last unit; no drift)
create or replace function public._pool_share(_value bigint, _qty integer, _stock integer)
returns bigint language sql immutable set search_path = public as $$
  select case when _stock <= 0 or _qty <= 0 then 0
              when _qty >= _stock then _value
              else round(_value::numeric * _qty / _stock)::bigint end
$$;

-- =====================================================================
-- Session bootstrap: owner initialization (verified owner email only) + invitation acceptance
-- =====================================================================
create or replace function public.bootstrap_session()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmed timestamptz;
  v_owner_email text;
  v_company uuid;
  inv record;
begin
  if v_uid is null then
    perform public._fail('NOT_AUTHENTICATED', 'يجب تسجيل الدخول أولاً');
  end if;

  select lower(u.email), u.email_confirmed_at into v_email, v_confirmed from auth.users u where u.id = v_uid;
  if v_email is null or v_confirmed is null then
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

  for inv in select * from public.invitations where email = v_email and status = 'pending' for update loop
    if exists (select 1 from public.company_members where company_id = inv.company_id and user_id = v_uid) then
      update public.company_members set role = inv.role, active = true, email = v_email, updated_at = now()
        where company_id = inv.company_id and user_id = v_uid and role <> 'owner';
    else
      insert into public.company_members(company_id, user_id, email, role) values (inv.company_id, v_uid, v_email, inv.role);
    end if;
    update public.invitations set status = 'accepted', accepted_by = v_uid, accepted_at = now() where id = inv.id;
    perform public._audit(inv.company_id, 'invitation.accepted', 'member', v_uid::text,
      jsonb_build_object('email', v_email, 'role', inv.role));
  end loop;

  return jsonb_build_object(
    'email_verified', true,
    'email', v_email,
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'company_id', c.id, 'company_name', c.name, 'is_demo', c.is_demo,
        'role', m.role, 'preview_role', m.preview_role,
        'effective_role', case when m.role = 'owner' and m.preview_role is not null then m.preview_role else m.role end
      ) order by c.is_demo, c.created_at)
      from public.company_members m join public.companies c on c.id = m.company_id
      where m.user_id = v_uid and m.active), '[]'::jsonb)
  );
end $$;

-- =====================================================================
-- Owner: company & team
-- =====================================================================
create or replace function public.update_company(_company uuid, _name text)
returns void language plpgsql security definer set search_path = public as $$
declare v_old text;
begin
  perform public._require_role(_company, array['owner']::public.app_role[]);
  if _name is null or char_length(btrim(_name)) < 2 or char_length(btrim(_name)) > 120 then
    perform public._fail('INVALID_INPUT', 'اسم الشركة يجب أن يكون بين 2 و120 حرفاً');
  end if;
  select name into v_old from public.companies where id = _company for update;
  update public.companies set name = btrim(_name) where id = _company;
  perform public._audit(_company, 'company.renamed', 'company', _company::text, jsonb_build_object('from', v_old, 'to', btrim(_name)));
end $$;

create or replace function public.invite_member(_company uuid, _email text, _role public.app_role)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_email text := lower(btrim(coalesce(_email, ''))); v_id uuid;
begin
  perform public._require_role(_company, array['owner']::public.app_role[]);
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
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
  insert into public.invitations(company_id, email, role, invited_by) values (_company, v_email, _role, auth.uid()) returning id into v_id;
  perform public._audit(_company, 'invitation.created', 'invitation', v_id::text, jsonb_build_object('email', v_email, 'role', _role));
  return v_id;
end $$;

create or replace function public.revoke_invitation(_invitation uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_inv public.invitations;
begin
  select * into v_inv from public.invitations where id = _invitation for update;
  if not found then perform public._fail('NOT_FOUND', 'الدعوة غير موجودة'); end if;
  perform public._require_role(v_inv.company_id, array['owner']::public.app_role[]);
  if v_inv.status <> 'pending' then perform public._fail('INVALID_STATE', 'لا يمكن إلغاء دعوة غير معلّقة'); end if;
  update public.invitations set status = 'revoked' where id = _invitation;
  perform public._audit(v_inv.company_id, 'invitation.revoked', 'invitation', _invitation::text, jsonb_build_object('email', v_inv.email));
end $$;

create or replace function public.update_member_role(_company uuid, _user uuid, _role public.app_role)
returns void language plpgsql security definer set search_path = public as $$
declare v_member public.company_members;
begin
  perform public._require_role(_company, array['owner']::public.app_role[]);
  if _role is null or _role = 'owner' then perform public._fail('INVALID_ROLE', 'لا يمكن منح دور المالك'); end if;
  select * into v_member from public.company_members where company_id = _company and user_id = _user for update;
  if not found then perform public._fail('NOT_FOUND', 'العضو غير موجود'); end if;
  if v_member.role = 'owner' then perform public._fail('OWNER_PROTECTED', 'لا يمكن تعديل دور المالك'); end if;
  update public.company_members set role = _role, updated_at = now() where id = v_member.id;
  perform public._audit(_company, 'member.role_changed', 'member', _user::text,
    jsonb_build_object('email', v_member.email, 'from', v_member.role, 'to', _role));
end $$;

create or replace function public.revoke_member(_company uuid, _user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_member public.company_members;
begin
  perform public._require_role(_company, array['owner']::public.app_role[]);
  select * into v_member from public.company_members where company_id = _company and user_id = _user for update;
  if not found then perform public._fail('NOT_FOUND', 'العضو غير موجود'); end if;
  if v_member.role = 'owner' then perform public._fail('OWNER_PROTECTED', 'لا يمكن إلغاء عضوية المالك'); end if;
  update public.company_members set active = false, updated_at = now() where id = v_member.id;
  perform public._audit(_company, 'member.revoked', 'member', _user::text, jsonb_build_object('email', v_member.email, 'role', v_member.role));
end $$;

-- owner-only role preview; checks the REAL role so the owner can always exit
create or replace function public.set_role_preview(_company uuid, _role public.app_role)
returns void language plpgsql security definer set search_path = public as $$
declare v_member public.company_members;
begin
  if auth.uid() is null then perform public._fail('NOT_AUTHENTICATED', 'يجب تسجيل الدخول أولاً'); end if;
  select * into v_member from public.company_members where company_id = _company and user_id = auth.uid() and active for update;
  if not found or v_member.role <> 'owner' then
    perform public._fail('FORBIDDEN', 'تجربة الصلاحيات متاحة للمالك فقط');
  end if;
  if _role = 'owner' then _role := null; end if;
  update public.company_members set preview_role = _role, updated_at = now() where id = v_member.id;
  perform public._audit(_company, 'owner.role_preview', 'member', auth.uid()::text, jsonb_build_object('preview_role', _role));
end $$;

-- =====================================================================
-- Raw materials
-- =====================================================================
create or replace function public.create_raw_material(_company uuid, _name text, _unit text, _min_stock integer)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public._require_role(_company, array['owner','accountant','warehouse']::public.app_role[]);
  if _name is null or char_length(btrim(_name)) < 1 or char_length(btrim(_name)) > 120 then
    perform public._fail('INVALID_INPUT', 'اسم الخامة مطلوب (حتى 120 حرفاً)');
  end if;
  if _unit is null or char_length(btrim(_unit)) < 1 or char_length(btrim(_unit)) > 30 then
    perform public._fail('INVALID_INPUT', 'وحدة القياس مطلوبة');
  end if;
  if _min_stock is null or _min_stock < 0 or _min_stock > 1000000 then
    perform public._fail('INVALID_INPUT', 'حد التنبيه يجب أن يكون رقماً صحيحاً موجباً');
  end if;
  if exists (select 1 from public.raw_materials where company_id = _company and name = btrim(_name)) then
    perform public._fail('DUPLICATE', 'توجد خامة بنفس الاسم');
  end if;
  insert into public.raw_materials(company_id, name, unit, min_stock) values (_company, btrim(_name), btrim(_unit), _min_stock) returning id into v_id;
  insert into public.raw_material_finance(material_id, company_id) values (v_id, _company);
  perform public._audit(_company, 'material.created', 'raw_material', v_id::text, jsonb_build_object('name', btrim(_name), 'unit', btrim(_unit), 'min_stock', _min_stock));
  return v_id;
end $$;

create or replace function public.update_raw_material(_material uuid, _name text, _unit text, _min_stock integer)
returns void language plpgsql security definer set search_path = public as $$
declare v_m public.raw_materials;
begin
  select * into v_m from public.raw_materials where id = _material for update;
  if not found then perform public._fail('NOT_FOUND', 'الخامة غير موجودة'); end if;
  perform public._require_role(v_m.company_id, array['owner','accountant','warehouse']::public.app_role[]);
  if _name is null or char_length(btrim(_name)) < 1 or char_length(btrim(_name)) > 120 then
    perform public._fail('INVALID_INPUT', 'اسم الخامة مطلوب (حتى 120 حرفاً)');
  end if;
  if _unit is null or char_length(btrim(_unit)) < 1 or char_length(btrim(_unit)) > 30 then
    perform public._fail('INVALID_INPUT', 'وحدة القياس مطلوبة');
  end if;
  if _min_stock is null or _min_stock < 0 or _min_stock > 1000000 then
    perform public._fail('INVALID_INPUT', 'حد التنبيه يجب أن يكون رقماً صحيحاً موجباً');
  end if;
  if exists (select 1 from public.raw_materials where company_id = v_m.company_id and name = btrim(_name) and id <> _material) then
    perform public._fail('DUPLICATE', 'توجد خامة بنفس الاسم');
  end if;
  update public.raw_materials set name = btrim(_name), unit = btrim(_unit), min_stock = _min_stock, updated_at = now() where id = _material;
  perform public._audit(v_m.company_id, 'material.updated', 'raw_material', _material::text,
    jsonb_build_object('from', jsonb_build_object('name', v_m.name, 'unit', v_m.unit, 'min_stock', v_m.min_stock),
                       'to', jsonb_build_object('name', btrim(_name), 'unit', btrim(_unit), 'min_stock', _min_stock)));
end $$;

-- purchase receipt: finance roles only; weighted average via value pool
create or replace function public.receive_material(_material uuid, _qty integer, _unit_cost_piastres bigint, _note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_m public.raw_materials; v_f public.raw_material_finance; v_total bigint; v_mov uuid;
begin
  select * into v_m from public.raw_materials where id = _material for update;
  if not found then perform public._fail('NOT_FOUND', 'الخامة غير موجودة'); end if;
  perform public._require_role(v_m.company_id, array['owner','accountant']::public.app_role[]);
  if _qty is null or _qty <= 0 or _qty > 1000000 then
    perform public._fail('INVALID_INPUT', 'الكمية يجب أن تكون عدداً صحيحاً أكبر من صفر');
  end if;
  if _unit_cost_piastres is null or _unit_cost_piastres < 0 or _unit_cost_piastres > 10000000000 then
    perform public._fail('INVALID_INPUT', 'تكلفة الوحدة غير صالحة');
  end if;
  select * into v_f from public.raw_material_finance where material_id = _material for update;
  v_total := _qty::bigint * _unit_cost_piastres;
  update public.raw_materials set stock_qty = stock_qty + _qty, updated_at = now() where id = _material;
  update public.raw_material_finance set stock_value_piastres = stock_value_piastres + v_total,
    last_unit_cost_piastres = _unit_cost_piastres, updated_at = now() where material_id = _material;
  insert into public.stock_movements(company_id, kind, material_id, item_name, quantity, balance_after, reason, created_by)
    values (v_m.company_id, 'material_receive', _material, v_m.name, _qty, v_m.stock_qty + _qty, nullif(btrim(coalesce(_note, '')), ''), auth.uid())
    returning id into v_mov;
  insert into public.stock_movement_costs(movement_id, company_id, unit_cost_piastres, total_cost_piastres)
    values (v_mov, v_m.company_id, _unit_cost_piastres, v_total);
  perform public._audit(v_m.company_id, 'material.received', 'raw_material', _material::text,
    jsonb_build_object('name', v_m.name, 'qty', _qty, 'unit_cost_piastres', _unit_cost_piastres, 'total_piastres', v_total,
                       'stock_before', v_m.stock_qty, 'value_before', v_f.stock_value_piastres));
  return v_mov;
end $$;

-- issue for a reason (waste, sample...): warehouse/owner; cost leaves the pool proportionally
create or replace function public.issue_material(_material uuid, _qty integer, _reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_m public.raw_materials; v_f public.raw_material_finance; v_cost bigint; v_mov uuid;
begin
  select * into v_m from public.raw_materials where id = _material for update;
  if not found then perform public._fail('NOT_FOUND', 'الخامة غير موجودة'); end if;
  perform public._require_role(v_m.company_id, array['owner','warehouse']::public.app_role[]);
  if _qty is null or _qty <= 0 or _qty > 1000000 then
    perform public._fail('INVALID_INPUT', 'الكمية يجب أن تكون عدداً صحيحاً أكبر من صفر');
  end if;
  if _reason is null or char_length(btrim(_reason)) < 3 or char_length(btrim(_reason)) > 300 then
    perform public._fail('REASON_REQUIRED', 'سبب الصرف مطلوب (3 أحرف على الأقل)');
  end if;
  if v_m.stock_qty < _qty then
    perform public._fail('INSUFFICIENT_STOCK', format('المخزون غير كافٍ: المتاح %s %s فقط', v_m.stock_qty, v_m.unit));
  end if;
  select * into v_f from public.raw_material_finance where material_id = _material for update;
  v_cost := public._pool_share(v_f.stock_value_piastres, _qty, v_m.stock_qty);
  update public.raw_materials set stock_qty = stock_qty - _qty, updated_at = now() where id = _material;
  update public.raw_material_finance set stock_value_piastres = stock_value_piastres - v_cost, updated_at = now() where material_id = _material;
  insert into public.stock_movements(company_id, kind, material_id, item_name, quantity, balance_after, reason, created_by)
    values (v_m.company_id, 'material_issue', _material, v_m.name, _qty, v_m.stock_qty - _qty, btrim(_reason), auth.uid())
    returning id into v_mov;
  insert into public.stock_movement_costs(movement_id, company_id, unit_cost_piastres, total_cost_piastres)
    values (v_mov, v_m.company_id, round(v_cost::numeric / _qty, 4), v_cost);
  perform public._audit(v_m.company_id, 'material.issued', 'raw_material', _material::text,
    jsonb_build_object('name', v_m.name, 'qty', _qty, 'reason', btrim(_reason), 'cost_piastres', v_cost));
  return v_mov;
end $$;

-- =====================================================================
-- Products (recipe + cost setup) — owner/accountant
-- =====================================================================
create or replace function public._save_recipe(_company uuid, _product uuid, _recipe jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare item jsonb; v_mat uuid; v_qty integer; v_count integer := 0;
begin
  if _recipe is null or jsonb_typeof(_recipe) <> 'array' or jsonb_array_length(_recipe) = 0 then
    perform public._fail('RECIPE_REQUIRED', 'أضف خامة واحدة على الأقل لمكونات المنتج');
  end if;
  delete from public.product_recipe_items where product_id = _product;
  for item in select * from jsonb_array_elements(_recipe) loop
    begin
      v_mat := (item->>'material_id')::uuid;
      v_qty := (item->>'qty')::integer;
    exception when others then
      perform public._fail('INVALID_INPUT', 'بيانات المكونات غير صالحة');
    end;
    if v_qty is null or v_qty <= 0 or v_qty > 100000 then
      perform public._fail('INVALID_INPUT', 'كمية الخامة في المكونات يجب أن تكون عدداً صحيحاً أكبر من صفر');
    end if;
    if not exists (select 1 from public.raw_materials where id = v_mat and company_id = _company) then
      perform public._fail('INVALID_INPUT', 'إحدى الخامات غير موجودة في هذه الشركة');
    end if;
    if exists (select 1 from public.product_recipe_items where product_id = _product and material_id = v_mat) then
      perform public._fail('INVALID_INPUT', 'لا تكرر نفس الخامة في المكونات');
    end if;
    insert into public.product_recipe_items(product_id, material_id, company_id, qty_per_piece) values (_product, v_mat, _company, v_qty);
    v_count := v_count + 1;
  end loop;
end $$;

create or replace function public._check_money(_v bigint, _label text)
returns void language plpgsql immutable set search_path = public as $$
begin
  if _v is null or _v < 0 or _v > 10000000000 then
    perform public._fail('INVALID_INPUT', format('قيمة %s غير صالحة', _label));
  end if;
end $$;

create or replace function public.create_product(_company uuid, _name text, _labor bigint, _packaging bigint,
  _transport bigint, _other bigint, _price bigint, _recipe jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public._require_role(_company, array['owner','accountant']::public.app_role[]);
  if _name is null or char_length(btrim(_name)) < 1 or char_length(btrim(_name)) > 120 then
    perform public._fail('INVALID_INPUT', 'اسم المنتج مطلوب (حتى 120 حرفاً)');
  end if;
  perform public._check_money(_labor, 'المصنعية');
  perform public._check_money(_packaging, 'التغليف');
  perform public._check_money(_transport, 'النقل');
  perform public._check_money(_other, 'المصاريف الأخرى');
  perform public._check_money(_price, 'سعر البيع');
  if exists (select 1 from public.products where company_id = _company and name = btrim(_name)) then
    perform public._fail('DUPLICATE', 'يوجد منتج بنفس الاسم');
  end if;
  insert into public.products(company_id, name) values (_company, btrim(_name)) returning id into v_id;
  insert into public.product_finance(product_id, company_id, labor_piastres, packaging_piastres, transport_piastres, other_overhead_piastres, suggested_price_piastres)
    values (v_id, _company, _labor, _packaging, _transport, _other, _price);
  perform public._save_recipe(_company, v_id, _recipe);
  perform public._audit(_company, 'product.created', 'product', v_id::text,
    jsonb_build_object('name', btrim(_name), 'labor', _labor, 'packaging', _packaging, 'transport', _transport, 'other', _other, 'price', _price, 'recipe', _recipe));
  return v_id;
end $$;

create or replace function public.update_product(_product uuid, _name text, _labor bigint, _packaging bigint,
  _transport bigint, _other bigint, _price bigint, _recipe jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_p public.products; v_f public.product_finance;
begin
  select * into v_p from public.products where id = _product for update;
  if not found then perform public._fail('NOT_FOUND', 'المنتج غير موجود'); end if;
  perform public._require_role(v_p.company_id, array['owner','accountant']::public.app_role[]);
  if _name is null or char_length(btrim(_name)) < 1 or char_length(btrim(_name)) > 120 then
    perform public._fail('INVALID_INPUT', 'اسم المنتج مطلوب (حتى 120 حرفاً)');
  end if;
  perform public._check_money(_labor, 'المصنعية');
  perform public._check_money(_packaging, 'التغليف');
  perform public._check_money(_transport, 'النقل');
  perform public._check_money(_other, 'المصاريف الأخرى');
  perform public._check_money(_price, 'سعر البيع');
  if exists (select 1 from public.products where company_id = v_p.company_id and name = btrim(_name) and id <> _product) then
    perform public._fail('DUPLICATE', 'يوجد منتج بنفس الاسم');
  end if;
  select * into v_f from public.product_finance where product_id = _product for update;
  update public.products set name = btrim(_name), updated_at = now() where id = _product;
  update public.product_finance set labor_piastres = _labor, packaging_piastres = _packaging, transport_piastres = _transport,
    other_overhead_piastres = _other, suggested_price_piastres = _price, updated_at = now() where product_id = _product;
  perform public._save_recipe(v_p.company_id, _product, _recipe);
  perform public._audit(v_p.company_id, 'product.updated', 'product', _product::text,
    jsonb_build_object('name', btrim(_name),
      'from', jsonb_build_object('labor', v_f.labor_piastres, 'packaging', v_f.packaging_piastres, 'transport', v_f.transport_piastres, 'other', v_f.other_overhead_piastres, 'price', v_f.suggested_price_piastres),
      'to', jsonb_build_object('labor', _labor, 'packaging', _packaging, 'transport', _transport, 'other', _other, 'price', _price),
      'recipe', _recipe));
end $$;

-- =====================================================================
-- Work orders — owner/factory. Materials consumed atomically at creation; cost frozen then.
-- =====================================================================
create or replace function public.create_work_order(_company uuid, _product uuid, _qty integer, _due date, _note text, _idempotency_key uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_existing uuid; v_p public.products; v_pf public.product_finance; v_id uuid;
  r record; v_need integer; v_cost bigint; v_materials bigint := 0; v_labor bigint; v_overhead bigint; v_total bigint;
  v_short text := ''; v_mov uuid;
begin
  perform public._require_role(_company, array['owner','factory']::public.app_role[]);
  if _idempotency_key is null then perform public._fail('INVALID_INPUT', 'مفتاح منع التكرار مفقود'); end if;
  if _qty is null or _qty <= 0 or _qty > 100000 then
    perform public._fail('INVALID_INPUT', 'الكمية يجب أن تكون عدداً صحيحاً أكبر من صفر');
  end if;
  if _note is not null and char_length(_note) > 500 then perform public._fail('INVALID_INPUT', 'الملاحظة طويلة جداً'); end if;

  select * into v_p from public.products where id = _product and company_id = _company for update;
  if not found then perform public._fail('NOT_FOUND', 'المنتج غير موجود'); end if;

  select id into v_existing from public.work_orders where company_id = _company and idempotency_key = _idempotency_key;
  if v_existing is not null then return v_existing; end if;

  if not exists (select 1 from public.product_recipe_items where product_id = _product) then
    perform public._fail('RECIPE_REQUIRED', 'لا توجد مكونات محددة لهذا المنتج');
  end if;

  -- lock all needed materials in a stable order, then validate availability
  for r in
    select m.id, m.name, m.unit, m.stock_qty, ri.qty_per_piece
    from public.product_recipe_items ri join public.raw_materials m on m.id = ri.material_id
    where ri.product_id = _product order by m.id for update of m
  loop
    v_need := r.qty_per_piece * _qty;
    if r.stock_qty < v_need then
      v_short := v_short || format('%s%s (المطلوب %s، المتاح %s %s)', case when v_short = '' then '' else '، ' end, r.name, v_need, r.stock_qty, r.unit);
    end if;
  end loop;
  if v_short <> '' then
    perform public._fail('INSUFFICIENT_STOCK', 'الخامات غير كافية: ' || v_short);
  end if;

  select * into v_pf from public.product_finance where product_id = _product for update;

  insert into public.work_orders(company_id, product_id, product_name, quantity, due_date, note, idempotency_key, created_by)
    values (_company, _product, v_p.name, _qty, _due, nullif(btrim(coalesce(_note, '')), ''), _idempotency_key, auth.uid())
    returning id into v_id;

  for r in
    select m.id, m.name, m.stock_qty, ri.qty_per_piece, f.stock_value_piastres
    from public.product_recipe_items ri
    join public.raw_materials m on m.id = ri.material_id
    join public.raw_material_finance f on f.material_id = m.id
    where ri.product_id = _product order by m.id for update of f
  loop
    v_need := r.qty_per_piece * _qty;
    v_cost := public._pool_share(r.stock_value_piastres, v_need, r.stock_qty);
    v_materials := v_materials + v_cost;
    update public.raw_materials set stock_qty = stock_qty - v_need, updated_at = now() where id = r.id;
    update public.raw_material_finance set stock_value_piastres = stock_value_piastres - v_cost, updated_at = now() where material_id = r.id;
    insert into public.stock_movements(company_id, kind, material_id, item_name, quantity, balance_after, reason, work_order_id, created_by)
      values (_company, 'material_consume', r.id, r.name, v_need, r.stock_qty - v_need, 'استهلاك أمر تشغيل', v_id, auth.uid())
      returning id into v_mov;
    insert into public.stock_movement_costs(movement_id, company_id, unit_cost_piastres, total_cost_piastres)
      values (v_mov, _company, round(v_cost::numeric / v_need, 4), v_cost);
  end loop;

  v_labor := v_pf.labor_piastres * _qty;
  v_overhead := (v_pf.packaging_piastres + v_pf.transport_piastres + v_pf.other_overhead_piastres) * _qty;
  v_total := v_materials + v_labor + v_overhead;
  insert into public.work_order_costs(work_order_id, company_id, materials_cost_piastres, labor_piastres, overhead_piastres, total_cost_piastres, unit_cost_piastres)
    values (v_id, _company, v_materials, v_labor, v_overhead, v_total, round(v_total::numeric / _qty, 4));

  perform public._audit(_company, 'work_order.created', 'work_order', v_id::text,
    jsonb_build_object('product', v_p.name, 'qty', _qty, 'due', _due, 'materials_cost', v_materials, 'total_cost', v_total));
  return v_id;
end $$;

create or replace function public.start_work_order(_work_order uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_wo public.work_orders;
begin
  select * into v_wo from public.work_orders where id = _work_order for update;
  if not found then perform public._fail('NOT_FOUND', 'أمر التشغيل غير موجود'); end if;
  perform public._require_role(v_wo.company_id, array['owner','factory']::public.app_role[]);
  if v_wo.status <> 'queued' then
    perform public._fail('INVALID_TRANSITION', 'لا يمكن بدء أمر تشغيل ليس في الانتظار');
  end if;
  update public.work_orders set status = 'working', started_at = now(), started_by = auth.uid() where id = _work_order;
  perform public._audit(v_wo.company_id, 'work_order.started', 'work_order', _work_order::text, jsonb_build_object('order_no', v_wo.order_no));
end $$;

create or replace function public.complete_work_order(_work_order uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_wo public.work_orders; v_c public.work_order_costs; v_p public.products; v_mov uuid;
begin
  select * into v_wo from public.work_orders where id = _work_order for update;
  if not found then perform public._fail('NOT_FOUND', 'أمر التشغيل غير موجود'); end if;
  perform public._require_role(v_wo.company_id, array['owner','factory']::public.app_role[]);
  if v_wo.status <> 'working' then
    perform public._fail('INVALID_TRANSITION', case when v_wo.status = 'completed' then 'أمر التشغيل مكتمل بالفعل' else 'يجب بدء أمر التشغيل قبل إكماله' end);
  end if;
  select * into v_p from public.products where id = v_wo.product_id for update;
  select * into v_c from public.work_order_costs where work_order_id = _work_order;
  perform 1 from public.product_finance where product_id = v_wo.product_id for update;
  update public.products set finished_qty = finished_qty + v_wo.quantity, updated_at = now() where id = v_wo.product_id;
  update public.product_finance set finished_value_piastres = finished_value_piastres + v_c.total_cost_piastres, updated_at = now() where product_id = v_wo.product_id;
  update public.work_orders set status = 'completed', completed_at = now(), completed_by = auth.uid() where id = _work_order;
  insert into public.stock_movements(company_id, kind, product_id, item_name, quantity, balance_after, reason, work_order_id, created_by)
    values (v_wo.company_id, 'product_in', v_wo.product_id, v_p.name, v_wo.quantity, v_p.finished_qty + v_wo.quantity, 'إنتاج مكتمل', _work_order, auth.uid())
    returning id into v_mov;
  insert into public.stock_movement_costs(movement_id, company_id, unit_cost_piastres, total_cost_piastres)
    values (v_mov, v_wo.company_id, v_c.unit_cost_piastres, v_c.total_cost_piastres);
  perform public._audit(v_wo.company_id, 'work_order.completed', 'work_order', _work_order::text,
    jsonb_build_object('order_no', v_wo.order_no, 'product', v_p.name, 'qty', v_wo.quantity, 'value_added', v_c.total_cost_piastres));
end $$;

-- =====================================================================
-- Sales — owner/accountant. Snapshot of weighted average finished-goods cost; idempotent.
-- =====================================================================
create or replace function public.record_sale(_company uuid, _product uuid, _qty integer, _unit_price_piastres bigint,
  _customer text, _sale_date date, _idempotency_key uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_existing uuid; v_p public.products; v_pf public.product_finance; v_cogs bigint; v_rev bigint; v_id uuid; v_mov uuid; v_unit numeric;
begin
  perform public._require_role(_company, array['owner','accountant']::public.app_role[]);
  if _idempotency_key is null then perform public._fail('INVALID_INPUT', 'مفتاح منع التكرار مفقود'); end if;
  if _qty is null or _qty <= 0 or _qty > 100000 then
    perform public._fail('INVALID_INPUT', 'الكمية يجب أن تكون عدداً صحيحاً أكبر من صفر');
  end if;
  perform public._check_money(_unit_price_piastres, 'سعر البيع');
  if _customer is null or char_length(btrim(_customer)) < 2 or char_length(btrim(_customer)) > 120 then
    perform public._fail('INVALID_INPUT', 'اسم العميل مطلوب (حرفان على الأقل)');
  end if;
  if _sale_date is null or _sale_date > current_date + 1 or _sale_date < date '2000-01-01' then
    perform public._fail('INVALID_INPUT', 'تاريخ البيع غير صالح');
  end if;

  select * into v_p from public.products where id = _product and company_id = _company for update;
  if not found then perform public._fail('NOT_FOUND', 'المنتج غير موجود'); end if;

  -- checked after the lock so concurrent duplicates serialize and return the first sale
  select id into v_existing from public.sales where company_id = _company and idempotency_key = _idempotency_key;
  if v_existing is not null then return v_existing; end if;

  if v_p.finished_qty < _qty then
    perform public._fail('INSUFFICIENT_STOCK', format('المخزون الجاهز غير كافٍ: المتاح %s قطعة فقط', v_p.finished_qty));
  end if;

  select * into v_pf from public.product_finance where product_id = _product for update;
  v_cogs := public._pool_share(v_pf.finished_value_piastres, _qty, v_p.finished_qty);
  v_unit := round(v_pf.finished_value_piastres::numeric / v_p.finished_qty, 4);
  v_rev := _qty::bigint * _unit_price_piastres;

  insert into public.sales(company_id, product_id, product_name, customer_name, quantity, unit_price_piastres, revenue_piastres,
    unit_cost_piastres, cogs_piastres, gross_profit_piastres, sale_date, idempotency_key, created_by)
  values (_company, _product, v_p.name, btrim(_customer), _qty, _unit_price_piastres, v_rev, v_unit, v_cogs, v_rev - v_cogs,
    _sale_date, _idempotency_key, auth.uid())
  returning id into v_id;

  update public.products set finished_qty = finished_qty - _qty, updated_at = now() where id = _product;
  update public.product_finance set finished_value_piastres = finished_value_piastres - v_cogs, updated_at = now() where product_id = _product;
  insert into public.stock_movements(company_id, kind, product_id, item_name, quantity, balance_after, reason, sale_id, created_by)
    values (_company, 'product_sale', _product, v_p.name, _qty, v_p.finished_qty - _qty, 'بيع', v_id, auth.uid())
    returning id into v_mov;
  insert into public.stock_movement_costs(movement_id, company_id, unit_cost_piastres, total_cost_piastres)
    values (v_mov, _company, v_unit, v_cogs);
  perform public._audit(_company, 'sale.recorded', 'sale', v_id::text,
    jsonb_build_object('product', v_p.name, 'customer', btrim(_customer), 'qty', _qty, 'unit_price', _unit_price_piastres,
                       'revenue', v_rev, 'cogs', v_cogs, 'gross_profit', v_rev - v_cogs));
  return v_id;
end $$;

-- =====================================================================
-- Demo seed: owner only, once, in a SEPARATE demo company (never touches the real company)
-- =====================================================================
create or replace function public.seed_demo_data()
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_email text; v_c uuid;
  m_zan uuid; m_mdf uuid; m_linen uuid; m_paint uuid; m_box uuid; m_gold uuid;
  p_mirror uuid; p_console uuid; p_pouf uuid; v_wo uuid;
begin
  if v_uid is null then perform public._fail('NOT_AUTHENTICATED', 'يجب تسجيل الدخول أولاً'); end if;
  select m.email into v_email
    from public.company_members m join public.companies c on c.id = m.company_id
    where m.user_id = v_uid and m.role = 'owner' and m.active and m.preview_role is null and not c.is_demo;
  if v_email is null then
    perform public._fail('FORBIDDEN', 'إضافة البيانات التجريبية متاحة للمالك فقط (خارج وضع تجربة الصلاحيات)');
  end if;
  if exists (select 1 from public.companies where owner_user_id = v_uid and is_demo) then
    perform public._fail('ALREADY_SEEDED', 'تمت إضافة البيانات التجريبية مسبقاً');
  end if;

  insert into public.companies(name, is_demo, owner_user_id) values ('ورشة النموذج — بيانات تجريبية', true, v_uid) returning id into v_c;
  insert into public.company_members(company_id, user_id, email, role) values (v_c, v_uid, v_email, 'owner');
  perform public._audit(v_c, 'demo.seeded', 'company', v_c::text, jsonb_build_object('label', 'بيانات تجريبية'));

  m_zan   := public.create_raw_material(v_c, 'خشب زان', 'متر', 20);
  m_mdf   := public.create_raw_material(v_c, 'لوح MDF ‏18 مم', 'لوح', 5);
  m_linen := public.create_raw_material(v_c, 'قماش كتان', 'متر', 15);
  m_paint := public.create_raw_material(v_c, 'دهان لاكيه', 'لتر', 10);
  m_box   := public.create_raw_material(v_c, 'مفصلات ومسامير', 'علبة', 5);
  m_gold  := public.create_raw_material(v_c, 'ورق ذهب', 'دفتر', 10);

  perform public.receive_material(m_zan, 120, 9500, 'بيانات تجريبية — فاتورة مورد الأخشاب');
  perform public.receive_material(m_mdf, 30, 78000, 'بيانات تجريبية');
  perform public.receive_material(m_linen, 80, 12000, 'بيانات تجريبية');
  perform public.receive_material(m_paint, 40, 21000, 'بيانات تجريبية');
  perform public.receive_material(m_box, 25, 6000, 'بيانات تجريبية');
  perform public.receive_material(m_gold, 8, 15000, 'بيانات تجريبية');

  p_mirror := public.create_product(v_c, 'برواز مرآة زان مذهّب', 15000, 3000, 2000, 1000, 110000,
    jsonb_build_array(jsonb_build_object('material_id', m_zan, 'qty', 3), jsonb_build_object('material_id', m_paint, 'qty', 1), jsonb_build_object('material_id', m_gold, 'qty', 1)));
  p_console := public.create_product(v_c, 'كونسول مدخل MDF', 35000, 6000, 8000, 3000, 260000,
    jsonb_build_array(jsonb_build_object('material_id', m_mdf, 'qty', 1), jsonb_build_object('material_id', m_paint, 'qty', 2), jsonb_build_object('material_id', m_box, 'qty', 1)));
  p_pouf := public.create_product(v_c, 'بوف كتان مبطّن', 20000, 4000, 3000, 1000, 135000,
    jsonb_build_array(jsonb_build_object('material_id', m_zan, 'qty', 2), jsonb_build_object('material_id', m_linen, 'qty', 3), jsonb_build_object('material_id', m_box, 'qty', 1)));

  v_wo := public.create_work_order(v_c, p_mirror, 4, current_date - 30, 'بيانات تجريبية', gen_random_uuid());
  perform public.start_work_order(v_wo); perform public.complete_work_order(v_wo);
  v_wo := public.create_work_order(v_c, p_console, 3, current_date - 10, 'بيانات تجريبية', gen_random_uuid());
  perform public.start_work_order(v_wo); perform public.complete_work_order(v_wo);
  v_wo := public.create_work_order(v_c, p_pouf, 5, current_date + 5, 'بيانات تجريبية — قيد التنفيذ', gen_random_uuid());
  perform public.start_work_order(v_wo);
  perform public.create_work_order(v_c, p_mirror, 2, current_date + 12, 'بيانات تجريبية — في الانتظار', gen_random_uuid());

  perform public.record_sale(v_c, p_mirror, 2, 115000, 'معرض بيت الفن (تجريبي)', current_date - 35, gen_random_uuid());
  perform public.record_sale(v_c, p_mirror, 1, 110000, 'عميل أفراد (تجريبي)', current_date - 12, gen_random_uuid());
  perform public.record_sale(v_c, p_console, 2, 250000, 'فندق النيل (تجريبي)', current_date - 5, gen_random_uuid());

  -- later supplier price increase: changes current average cost, never rewrites the sales above
  perform public.receive_material(m_zan, 50, 11000, 'بيانات تجريبية — زيادة سعر المورد');
  perform public.issue_material(m_linen, 2, 'بيانات تجريبية — عينة قماش لعميل');
  return v_c;
end $$;

-- =====================================================================
-- Execution grants: nothing for anon; only the public RPC surface for authenticated
-- =====================================================================
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function public.current_company_role(uuid) to authenticated;
grant execute on function public.has_company_role(uuid, public.app_role[]) to authenticated;
grant execute on function public.is_company_member(uuid) to authenticated;
grant execute on function public.bootstrap_session() to authenticated;
grant execute on function public.update_company(uuid, text) to authenticated;
grant execute on function public.invite_member(uuid, text, public.app_role) to authenticated;
grant execute on function public.revoke_invitation(uuid) to authenticated;
grant execute on function public.update_member_role(uuid, uuid, public.app_role) to authenticated;
grant execute on function public.revoke_member(uuid, uuid) to authenticated;
grant execute on function public.set_role_preview(uuid, public.app_role) to authenticated;
grant execute on function public.create_raw_material(uuid, text, text, integer) to authenticated;
grant execute on function public.update_raw_material(uuid, text, text, integer) to authenticated;
grant execute on function public.receive_material(uuid, integer, bigint, text) to authenticated;
grant execute on function public.issue_material(uuid, integer, text) to authenticated;
grant execute on function public.create_product(uuid, text, bigint, bigint, bigint, bigint, bigint, jsonb) to authenticated;
grant execute on function public.update_product(uuid, text, bigint, bigint, bigint, bigint, bigint, jsonb) to authenticated;
grant execute on function public.create_work_order(uuid, uuid, integer, date, text, uuid) to authenticated;
grant execute on function public.start_work_order(uuid) to authenticated;
grant execute on function public.complete_work_order(uuid) to authenticated;
grant execute on function public.record_sale(uuid, uuid, integer, bigint, text, date, uuid) to authenticated;
grant execute on function public.seed_demo_data() to authenticated;
