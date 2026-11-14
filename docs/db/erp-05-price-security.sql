-- External reference; AFTER 00a and 01..04. Original data preserved in server function.
begin;
create function public._list_baseline(k integer) returns bigint language sql immutable set search_path='' as $$
 select (array[22000,4500,55000,43000,37000,18000,28000,25500,2750,52000,55000,20000,12000,12000,17000,25000,8500,16000,7100,100000,0,0,4500,5500,20000,37000]::bigint[])[k]*100
$$;
revoke all on function public._list_baseline(integer) from public,anon,authenticated;
create function public.list_price_list_prices(_company uuid)
returns table(company_id uuid,item_key integer,price_piastres bigint,version integer,updated_at timestamptz,updated_by uuid)
language plpgsql stable security definer set search_path='' as $$
begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 return query select _company,k,coalesce(p.price_piastres,public._list_baseline(k)),coalesce(p.version,0),coalesce(p.updated_at,now()),coalesce(p.updated_by,auth.uid())
 from generate_series(1,26) k left join public.price_list_prices p on p.company_id=_company and p.item_key=k;
end $$;
revoke all on function public.list_price_list_prices(uuid) from public,anon,authenticated;
grant execute on function public.list_price_list_prices(uuid) to authenticated;
create table public.price_change_events(
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 item_key integer not null check(item_key between 1 and 26), item_name text not null,
 old_piastres bigint not null,new_piastres bigint not null, direction text not null check(direction in ('increase','decrease')),
 price_version integer not null, created_at timestamptz not null default clock_timestamp(),
 unique(company_id,item_key,price_version), unique(company_id,id));
revoke all on public.price_change_events from public,anon,authenticated;
grant select on public.price_change_events to authenticated;
alter table public.price_change_events enable row level security;
create policy finance on public.price_change_events for select to authenticated using(public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create table public.price_change_reads(company_id uuid not null,event_id uuid not null,user_id uuid not null,read_at timestamptz not null default clock_timestamp(), primary key(event_id,user_id),foreign key(company_id,event_id) references public.price_change_events(company_id,id));
revoke all on public.price_change_reads from public,anon,authenticated;
grant select on public.price_change_reads to authenticated;
alter table public.price_change_reads enable row level security;
create policy own_finance on public.price_change_reads for select to authenticated using(user_id=auth.uid() and public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create function public._price_event() returns trigger language plpgsql security definer set search_path='' as $$
declare previous bigint; names text[]:=array['Concertina Wall','Pendant Lamp','Exterior Gallery 3Pyramids 5Flat Boards','Exterior Gallery 2 Pyramids 3 Flat Boards','Exterior Gallery 1 Pyramids 2 Flat Boards','Product Wall','Interior Wall Enviroment (120 cm)','Interior Wall Enviroment (90 cm)','Navigation Bar','Brand Wall w/Paint and logo (2,500)','Reception Desk','New Product Activation Unit','Interior Poster HIGH 120*218','Exterior Poster HIGH 180','Interactive Screen','Round Table','Chair','Rectangle Table','IKEA Chair','Sofa','Arm Chair','Coffee Table','JCCE color bar installation','JCCI color bar Installation','cairoTransportation','not cairo'];
begin
 previous:=case when tg_op='INSERT' then public._list_baseline(new.item_key) else old.price_piastres end;
 if previous<>new.price_piastres then
 insert into public.price_change_events(company_id,item_key,item_name,old_piastres,new_piastres,direction,price_version)
 values(new.company_id,new.item_key,names[new.item_key],previous,new.price_piastres,case when new.price_piastres>previous then 'increase' else 'decrease' end,new.version);
 end if; return new;
end $$;
revoke all on function public._price_event() from public,anon,authenticated;
create trigger price_event after insert or update on public.price_list_prices for each row execute function public._price_event();
create trigger immutable before update or delete on public.price_change_events for each row execute function public._erp_immutable();
create function public.mark_price_change_read(_company uuid,_event uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 perform public._erp_lock(_company,array['owner','accountant']::public.app_role[]);
 if not exists(select 1 from public.price_change_events where company_id=_company and id=_event) then perform public._fail('FORBIDDEN','تنبيه غير متاح'); end if;
 insert into public.price_change_reads(company_id,event_id,user_id) values(_company,_event,auth.uid()) on conflict do nothing;
end $$;
revoke all on function public.mark_price_change_read(uuid,uuid) from public,anon,authenticated;
grant execute on function public.mark_price_change_read(uuid,uuid) to authenticated;
-- A finance-only shared event feed with per-user read state, not a recipient mailing list.
-- Recipient/channel preference pending; no external sends, services or historical events seeded.
commit;
