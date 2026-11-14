-- REFERENCE ONLY: canonical copy of the additive extension ALREADY APPLIED to the
-- dedicated external database (verified with 26 rollback-only backend assertions).
-- Do NOT apply again. No seed rows: absence of an override means source-code price, version 0.
-- Additive external Supabase extension for editable company-specific list prices.
create table public.price_list_prices (
 company_id uuid not null references public.companies(id) on delete cascade,
 item_key integer not null check (item_key between 1 and 26),
 price_piastres bigint not null check (price_piastres between 0 and 10000000000),
 version integer not null default 1 check (version >= 1),
 updated_at timestamptz not null default now(),
 updated_by uuid not null,
 primary key (company_id,item_key)
);
alter table public.price_list_prices enable row level security;
revoke all on table public.price_list_prices from public, anon, authenticated;
grant select on table public.price_list_prices to authenticated;
create policy price_list_finance_select on public.price_list_prices for select to authenticated
 using (public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));

create function public.set_price_list_price(
  _company uuid, _item_key integer, _price bigint, _expected_version integer
) returns public.price_list_prices
language plpgsql security definer set search_path = '' as $$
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
end $$;
revoke all on function public.set_price_list_price(uuid,integer,bigint,integer) from public,anon,authenticated;
grant execute on function public.set_price_list_price(uuid,integer,bigint,integer) to authenticated;
notify pgrst,'reload schema';
