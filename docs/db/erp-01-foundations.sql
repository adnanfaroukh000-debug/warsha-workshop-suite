-- EXTERNAL REFERENCE ONLY; user reviews/applies. No production seeds.
-- Requires committed erp-00-roles.sql and the existing applied core + price list.
-- This package deliberately does not replace any existing financial/production RPC.
begin;
-- Fail closed on core incompatibility before adding objects.
do $$ begin
 if to_regprocedure('public.receive_material(uuid,integer,bigint,text)') is null
 or to_regprocedure('public._require_role(uuid,public.app_role[])') is null
 or to_regprocedure('public._check_money(bigint,text)') is null then
 raise exception 'Core signatures differ: obtain live definitions before applying'; end if;
end $$;
-- Verified identity for NEW ERP access. Existing core helpers are not overwritten.
-- A signed JWT claim cannot be fabricated by browser storage; database lookup is authoritative.
create function public.erp_verified_member(_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select auth.uid() is not null
 and exists(select 1 from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null)
 and public.is_company_member(_company)
$$;
revoke all on function public.erp_verified_member(uuid) from public,anon,authenticated;
grant execute on function public.erp_verified_member(uuid) to authenticated;
create function public._erp_lock(_company uuid,_roles public.app_role[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
 perform public._require_role(_company,_roles);
 if not public.erp_verified_member(_company) then perform public._fail('FORBIDDEN','عضوية مؤكدة مطلوبة'); end if;
 perform 1 from public.companies where id=_company for update;
 if not found then perform public._fail('FORBIDDEN','الشركة غير متاحة'); end if;
 perform public._require_role(_company,_roles);
 if not public.erp_verified_member(_company) then perform public._fail('FORBIDDEN','عضوية مؤكدة مطلوبة'); end if;
 -- Membership row lock prevents revocation/preview changes during the write.
 perform 1 from public.company_members where company_id=_company and user_id=auth.uid() and active for share;
 if not found then perform public._fail('FORBIDDEN','عضوية غير نشطة'); end if;
 perform public._require_role(_company,_roles);
 if not public.erp_verified_member(_company) then perform public._fail('FORBIDDEN','عضوية مؤكدة مطلوبة'); end if;
end $$;
revoke all on function public._erp_lock(uuid,public.app_role[]) from public,anon,authenticated;

create table public.erp_customers (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), name text not null check(length(btrim(name)) between 2 and 120), contact text check(length(contact)<=300), notes text check(length(notes)<=1000)
);
revoke all on public.erp_customers from public,anon,authenticated;
grant select on public.erp_customers to authenticated;
grant all on public.erp_customers to service_role;
alter table public.erp_customers enable row level security;
create policy tenant_read on public.erp_customers for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','sales','technical','delivery']::public.app_role[]));
create index on public.erp_customers(company_id);

create table public.erp_suppliers (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), name text not null check(length(btrim(name)) between 2 and 120), contact text check(length(contact)<=300), notes text check(length(notes)<=1000)
);
revoke all on public.erp_suppliers from public,anon,authenticated;
grant select on public.erp_suppliers to authenticated;
grant all on public.erp_suppliers to service_role;
alter table public.erp_suppliers enable row level security;
create policy tenant_read on public.erp_suppliers for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','purchasing']::public.app_role[]));
create index on public.erp_suppliers(company_id);

create table public.erp_orders (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), customer_id uuid not null, due_date date not null, site text check(length(site)<=500), notes text check(length(notes)<=2000), status text not null default 'draft' check(status in ('draft','accepted','working','ready','delivered','cancelled')), accepted_quote_id uuid, version integer not null default 1 check(version>0), foreign key(company_id,customer_id) references public.erp_customers(company_id,id)
);
revoke all on public.erp_orders from public,anon,authenticated;
grant select on public.erp_orders to authenticated;
grant all on public.erp_orders to service_role;
alter table public.erp_orders enable row level security;
create policy tenant_read on public.erp_orders for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','sales','technical','warehouse','factory','purchasing','quality','delivery']::public.app_role[]));
create index on public.erp_orders(company_id);

create table public.erp_order_lines (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), order_id uuid not null, source_key integer check(source_key between 1 and 26), product_id uuid, name text not null check(length(btrim(name)) between 1 and 200), quantity_quanta integer not null check(quantity_quanta between 1 and 1000000), quantum numeric(12,6) not null default 1 check(quantum>0), unit text not null check(unit in ('piece','board','linear_m','m2','m3','kg','litre')), kind text not null check(kind in ('supply','internal','external','install')), dimensions jsonb not null default '{}' check(jsonb_typeof(dimensions)='object' and octet_length(dimensions::text)<=4000), specification text check(length(specification)<=2000), drawing_ref text check(length(drawing_ref)<=500), foreign key(company_id,order_id) references public.erp_orders(company_id,id)
);
revoke all on public.erp_order_lines from public,anon,authenticated;
grant select on public.erp_order_lines to authenticated;
grant all on public.erp_order_lines to service_role;
alter table public.erp_order_lines enable row level security;
create policy tenant_read on public.erp_order_lines for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','sales','technical','warehouse','factory','purchasing','quality','delivery']::public.app_role[]));
create index on public.erp_order_lines(company_id);

create table public.erp_quotes (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), order_id uuid not null, revision integer not null check(revision>0), total_piastres bigint not null check(total_piastres between 0 and 10000000000), accepted_at timestamptz, unique(company_id,order_id,revision), foreign key(company_id,order_id) references public.erp_orders(company_id,id)
);
revoke all on public.erp_quotes from public,anon,authenticated;
grant select on public.erp_quotes to authenticated;
grant all on public.erp_quotes to service_role;
alter table public.erp_quotes enable row level security;
create policy tenant_read on public.erp_quotes for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','sales']::public.app_role[]));
create index on public.erp_quotes(company_id);

create table public.erp_quote_lines (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), quote_id uuid not null, line_id uuid not null, source_version integer not null check(source_version>=0), quantity_quanta integer not null check(quantity_quanta>0), unit_price_piastres bigint not null check(unit_price_piastres between 0 and 10000000000), total_piastres bigint not null check(total_piastres between 0 and 10000000000), specification_snapshot jsonb not null, foreign key(company_id,quote_id) references public.erp_quotes(company_id,id), foreign key(company_id,line_id) references public.erp_order_lines(company_id,id), unique(company_id,quote_id,line_id)
);
revoke all on public.erp_quote_lines from public,anon,authenticated;
grant select on public.erp_quote_lines to authenticated;
grant all on public.erp_quote_lines to service_role;
alter table public.erp_quote_lines enable row level security;
create policy tenant_read on public.erp_quote_lines for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','sales']::public.app_role[]));
create index on public.erp_quote_lines(company_id);

create table public.erp_purchase_orders (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), supplier_id uuid not null, order_id uuid, due_date date not null, notes text check(length(notes)<=1000), status text not null default 'open' check(status in ('open','closed','cancelled')), foreign key(company_id,supplier_id) references public.erp_suppliers(company_id,id), foreign key(company_id,order_id) references public.erp_orders(company_id,id)
);
revoke all on public.erp_purchase_orders from public,anon,authenticated;
grant select on public.erp_purchase_orders to authenticated;
grant all on public.erp_purchase_orders to service_role;
alter table public.erp_purchase_orders enable row level security;
create policy tenant_read on public.erp_purchase_orders for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','purchasing','warehouse']::public.app_role[]));
create index on public.erp_purchase_orders(company_id);

create table public.erp_purchase_lines (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), purchase_order_id uuid not null, material_id uuid not null references public.raw_materials(id), quantity_quanta integer not null check(quantity_quanta between 1 and 1000000), received_quanta integer not null default 0 check(received_quanta between 0 and quantity_quanta), foreign key(company_id,purchase_order_id) references public.erp_purchase_orders(company_id,id)
);
revoke all on public.erp_purchase_lines from public,anon,authenticated;
grant select on public.erp_purchase_lines to authenticated;
grant all on public.erp_purchase_lines to service_role;
alter table public.erp_purchase_lines enable row level security;
create policy tenant_read on public.erp_purchase_lines for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','purchasing','warehouse']::public.app_role[]));
create index on public.erp_purchase_lines(company_id);

create table public.erp_purchase_prices (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), line_id uuid not null, unit_cost_piastres bigint not null check(unit_cost_piastres between 0 and 10000000000), foreign key(company_id,line_id) references public.erp_purchase_lines(company_id,id), unique(company_id,line_id)
);
revoke all on public.erp_purchase_prices from public,anon,authenticated;
grant select on public.erp_purchase_prices to authenticated;
grant all on public.erp_purchase_prices to service_role;
alter table public.erp_purchase_prices enable row level security;
create policy tenant_read on public.erp_purchase_prices for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','purchasing']::public.app_role[]));
create index on public.erp_purchase_prices(company_id);

create table public.erp_purchase_receipts (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), line_id uuid not null, quantity_quanta integer not null check(quantity_quanta>0), movement_id uuid not null references public.stock_movements(id), idempotency_key uuid not null, unique(company_id,idempotency_key), foreign key(company_id,line_id) references public.erp_purchase_lines(company_id,id)
);
revoke all on public.erp_purchase_receipts from public,anon,authenticated;
grant select on public.erp_purchase_receipts to authenticated;
grant all on public.erp_purchase_receipts to service_role;
alter table public.erp_purchase_receipts enable row level security;
create policy tenant_read on public.erp_purchase_receipts for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','purchasing','warehouse']::public.app_role[]));
create index on public.erp_purchase_receipts(company_id);

create table public.erp_locations (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), name text not null check(length(btrim(name)) between 1 and 120), kind text not null check(kind in ('raw','wip','finished','offcut','quarantine')), unique(company_id,name)
);
revoke all on public.erp_locations from public,anon,authenticated;
grant select on public.erp_locations to authenticated;
grant all on public.erp_locations to service_role;
alter table public.erp_locations enable row level security;
create policy tenant_read on public.erp_locations for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','sales','technical','purchasing','warehouse','factory','quality','delivery']::public.app_role[]));
create index on public.erp_locations(company_id);

create table public.erp_stock_items (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), material_id uuid references public.raw_materials(id), product_id uuid references public.products(id), quantum numeric(12,6) not null check(quantum>0), unit text not null check(unit in ('piece','board','linear_m','m2','m3','kg','litre')), dimensions jsonb not null default '{}' check(jsonb_typeof(dimensions)='object' and octet_length(dimensions::text)<=4000), check((material_id is null)<>(product_id is null)), unique(material_id), unique(product_id)
);
revoke all on public.erp_stock_items from public,anon,authenticated;
grant select on public.erp_stock_items to authenticated;
grant all on public.erp_stock_items to service_role;
alter table public.erp_stock_items enable row level security;
create policy tenant_read on public.erp_stock_items for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','sales','technical','purchasing','warehouse','factory','quality','delivery']::public.app_role[]));
create index on public.erp_stock_items(company_id);

create table public.erp_location_balances (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), item_id uuid not null, location_id uuid not null, on_hand integer not null check(on_hand>=0), reserved integer not null default 0 check(reserved between 0 and on_hand), foreign key(company_id,item_id) references public.erp_stock_items(company_id,id), foreign key(company_id,location_id) references public.erp_locations(company_id,id), unique(company_id,item_id,location_id)
);
revoke all on public.erp_location_balances from public,anon,authenticated;
grant select on public.erp_location_balances to authenticated;
grant all on public.erp_location_balances to service_role;
alter table public.erp_location_balances enable row level security;
create policy tenant_read on public.erp_location_balances for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','sales','technical','purchasing','warehouse','factory','quality','delivery']::public.app_role[]));
create index on public.erp_location_balances(company_id);

create table public.erp_reservations (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), order_id uuid not null, balance_id uuid not null, quantity_quanta integer not null check(quantity_quanta>0), remaining_quanta integer not null check(remaining_quanta between 0 and quantity_quanta), foreign key(company_id,order_id) references public.erp_orders(company_id,id), foreign key(company_id,balance_id) references public.erp_location_balances(company_id,id)
);
revoke all on public.erp_reservations from public,anon,authenticated;
grant select on public.erp_reservations to authenticated;
grant all on public.erp_reservations to service_role;
alter table public.erp_reservations enable row level security;
create policy tenant_read on public.erp_reservations for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','warehouse','factory','technical']::public.app_role[]));
create index on public.erp_reservations(company_id);

create table public.erp_stock_events (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), item_id uuid not null, from_location uuid, to_location uuid, delta integer not null, reason text not null check(length(btrim(reason)) between 3 and 500), idempotency_key uuid not null, unique(company_id,idempotency_key), foreign key(company_id,item_id) references public.erp_stock_items(company_id,id), foreign key(company_id,from_location) references public.erp_locations(company_id,id), foreign key(company_id,to_location) references public.erp_locations(company_id,id)
);
revoke all on public.erp_stock_events from public,anon,authenticated;
grant select on public.erp_stock_events to authenticated;
grant all on public.erp_stock_events to service_role;
alter table public.erp_stock_events enable row level security;
create policy tenant_read on public.erp_stock_events for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','warehouse','factory','technical','quality']::public.app_role[]));
create index on public.erp_stock_events(company_id);

create table public.erp_stages (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), order_id uuid not null, work_order_id uuid references public.work_orders(id), line_id uuid not null, stage text not null check(stage in ('cutting','assembly','sanding','finishing','accessories','qc','packing')), assignee uuid, planned integer not null check(planned>0), completed integer not null default 0 check(completed>=0), scrap integer not null default 0 check(scrap>=0), block_reason text check(length(block_reason)<=1000), check(completed+scrap<=planned), foreign key(company_id,order_id) references public.erp_orders(company_id,id), foreign key(company_id,line_id) references public.erp_order_lines(company_id,id)
);
revoke all on public.erp_stages from public,anon,authenticated;
grant select on public.erp_stages to authenticated;
grant all on public.erp_stages to service_role;
alter table public.erp_stages enable row level security;
create policy tenant_read on public.erp_stages for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','technical','factory','quality','warehouse','delivery']::public.app_role[]));
create index on public.erp_stages(company_id);

create table public.erp_subcontracts (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), order_id uuid not null, supplier_id uuid not null, stage_id uuid, planned integer not null check(planned>0), received integer not null default 0 check(received between 0 and planned), due_date date not null, foreign key(company_id,order_id) references public.erp_orders(company_id,id), foreign key(company_id,supplier_id) references public.erp_suppliers(company_id,id), foreign key(company_id,stage_id) references public.erp_stages(company_id,id)
);
revoke all on public.erp_subcontracts from public,anon,authenticated;
grant select on public.erp_subcontracts to authenticated;
grant all on public.erp_subcontracts to service_role;
alter table public.erp_subcontracts enable row level security;
create policy tenant_read on public.erp_subcontracts for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','purchasing','technical','factory','quality']::public.app_role[]));
create index on public.erp_subcontracts(company_id);

create table public.erp_subcontract_prices (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), task_id uuid not null, unit_cost_piastres bigint not null check(unit_cost_piastres between 0 and 10000000000), foreign key(company_id,task_id) references public.erp_subcontracts(company_id,id), unique(company_id,task_id)
);
revoke all on public.erp_subcontract_prices from public,anon,authenticated;
grant select on public.erp_subcontract_prices to authenticated;
grant all on public.erp_subcontract_prices to service_role;
alter table public.erp_subcontract_prices enable row level security;
create policy tenant_read on public.erp_subcontract_prices for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','purchasing']::public.app_role[]));
create index on public.erp_subcontract_prices(company_id);

create table public.erp_quality_events (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), line_id uuid not null, result text not null check(result in ('pass','rework','reject')), quantity_quanta integer not null check(quantity_quanta>0), reason text not null check(length(reason) between 3 and 1000), idempotency_key uuid not null, unique(company_id,idempotency_key), foreign key(company_id,line_id) references public.erp_order_lines(company_id,id)
);
revoke all on public.erp_quality_events from public,anon,authenticated;
grant select on public.erp_quality_events to authenticated;
grant all on public.erp_quality_events to service_role;
alter table public.erp_quality_events enable row level security;
create policy tenant_read on public.erp_quality_events for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','technical','factory','quality','delivery']::public.app_role[]));
create index on public.erp_quality_events(company_id);

create table public.erp_deliveries (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), order_id uuid not null, line_id uuid not null, quantity_quanta integer not null check(quantity_quanta>0), kind text not null check(kind in ('dispatch','install','return')), confirmed_at timestamptz, confirmation_ref text check(length(confirmation_ref)<=500), idempotency_key uuid not null, unique(company_id,idempotency_key), foreign key(company_id,order_id) references public.erp_orders(company_id,id), foreign key(company_id,line_id) references public.erp_order_lines(company_id,id)
);
revoke all on public.erp_deliveries from public,anon,authenticated;
grant select on public.erp_deliveries to authenticated;
grant all on public.erp_deliveries to service_role;
alter table public.erp_deliveries enable row level security;
create policy tenant_read on public.erp_deliveries for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant','sales','delivery','quality','warehouse']::public.app_role[]));
create index on public.erp_deliveries(company_id);

create table public.erp_cost_entries (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), order_id uuid not null, category text not null check(category in ('material','labor','machine','external','pack','transport','install','overhead')), basis text not null check(basis in ('estimate','actual')), amount_piastres bigint not null check(amount_piastres between 0 and 10000000000), reference text not null check(length(reference) between 3 and 500), idempotency_key uuid not null, unique(company_id,idempotency_key), foreign key(company_id,order_id) references public.erp_orders(company_id,id)
);
revoke all on public.erp_cost_entries from public,anon,authenticated;
grant select on public.erp_cost_entries to authenticated;
grant all on public.erp_cost_entries to service_role;
alter table public.erp_cost_entries enable row level security;
create policy tenant_read on public.erp_cost_entries for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create index on public.erp_cost_entries(company_id);

create table public.erp_payments (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), order_id uuid, purchase_order_id uuid, direction text not null check(direction in ('customer_receipt','supplier_payment')), amount_piastres bigint not null check(amount_piastres between 1 and 10000000000), paid_date date not null, reference text not null check(length(reference) between 3 and 500), idempotency_key uuid not null, check((direction='customer_receipt' and order_id is not null and purchase_order_id is null) or (direction='supplier_payment' and order_id is null and purchase_order_id is not null)), unique(company_id,idempotency_key), foreign key(company_id,order_id) references public.erp_orders(company_id,id), foreign key(company_id,purchase_order_id) references public.erp_purchase_orders(company_id,id)
);
revoke all on public.erp_payments from public,anon,authenticated;
grant select on public.erp_payments to authenticated;
grant all on public.erp_payments to service_role;
alter table public.erp_payments enable row level security;
create policy tenant_read on public.erp_payments for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create index on public.erp_payments(company_id);

create table public.erp_commands (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null default auth.uid(),
 unique(company_id,id), idempotency_key uuid not null, operation text not null, payload jsonb not null, result uuid not null, unique(company_id,idempotency_key)
);
revoke all on public.erp_commands from public,anon,authenticated;
grant select on public.erp_commands to authenticated;
grant all on public.erp_commands to service_role;
alter table public.erp_commands enable row level security;
create policy tenant_read on public.erp_commands for select to authenticated using
 (public.erp_verified_member(company_id) and public.has_company_role(company_id,array['owner']::public.app_role[]));
create index on public.erp_commands(company_id);

alter table public.erp_orders add foreign key(company_id,accepted_quote_id) references public.erp_quotes(company_id,id);
-- Snapshots and ledgers never mutate; quote acceptance is the sole quote header update.
create function public._erp_immutable() returns trigger language plpgsql set search_path='' as $$
begin perform public._fail('IMMUTABLE','السجل غير قابل للتعديل'); return null; end $$;
revoke all on function public._erp_immutable() from public,anon,authenticated;
create trigger immutable before update or delete on public.erp_quote_lines for each row execute function public._erp_immutable();
create trigger immutable before update or delete on public.erp_stock_events for each row execute function public._erp_immutable();
create trigger immutable before update or delete on public.erp_quality_events for each row execute function public._erp_immutable();
create trigger immutable before update or delete on public.erp_cost_entries for each row execute function public._erp_immutable();
create trigger immutable before update or delete on public.erp_payments for each row execute function public._erp_immutable();
create trigger immutable before update or delete on public.erp_purchase_receipts for each row execute function public._erp_immutable();
create trigger immutable before update or delete on public.erp_commands for each row execute function public._erp_immutable();
commit;
