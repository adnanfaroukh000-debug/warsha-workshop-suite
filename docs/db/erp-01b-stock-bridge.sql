-- EXTERNAL REFERENCE ONLY; after 01 before 02. NO quantity rescaling.
begin;
-- A quantum is the immutable DISPLAY size of ONE existing stock integer.
-- Existing materials MUST enroll with quantum=1. Fractional stock requires a NEW
-- empty material denominated in an explicit quantum, with recipe quantities in quanta.
-- Existing quantities/value/recipes/sales are never converted.
create function public._erp_enroll(_company uuid,p jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare item uuid; m uuid:=(p->>'material_id')::uuid; prod uuid:=(p->>'product_id')::uuid;
 qty integer; location uuid:=(p->>'location_id')::uuid; quantum numeric:=(p->>'quantum')::numeric;
begin
 if (m is null)=(prod is null) then perform public._fail('INVALID_INPUT','عنصر واحد مطلوب'); end if;
 if not exists(select 1 from public.erp_locations where company_id=_company and id=location and kind=case when m is null then 'finished' else 'raw' end) then perform public._fail('INVALID_INPUT','موقع ابتدائي غير صالح'); end if;
 if m is not null then
 select stock_qty into qty from public.raw_materials where id=m and company_id=_company for update;
 else
 select finished_qty into qty from public.products where id=prod and company_id=_company for update;
 end if;
 if qty is null then perform public._fail('FORBIDDEN','عنصر غير متاح'); end if;
 if quantum is null or quantum<=0 or (quantum<>1 and (qty<>0 or exists(select 1 from public.product_recipe_items where material_id=m) or exists(select 1 from public.stock_movements where material_id=m))) then
 perform public._fail('INVALID_INPUT','المخزون القديم لا يقبل تغيير المقياس'); end if;
 if prod is not null and quantum<>1 then perform public._fail('INVALID_INPUT','المنتج بالقطعة'); end if;
 insert into public.erp_stock_items(company_id,material_id,product_id,quantum,unit,dimensions)
 values(_company,m,prod,quantum,p->>'unit',coalesce(p->'dimensions','{}')) returning id into item;
 insert into public.erp_location_balances(company_id,item_id,location_id,on_hand) values(_company,item,location,qty);
 return item;
end $$;
revoke all on function public._erp_enroll(uuid,jsonb) from public,anon,authenticated;
-- Every OLD and NEW quantity mutation synchronizes the SAME balances transactionally.
-- Total stock remains authoritative in raw_materials/products, never added to balances.
create function public._erp_sync_stock() returns trigger
language plpgsql security definer set search_path='' as $$
declare item public.erp_stock_items; delta integer; remaining integer; r record; loc uuid;
begin
 if tg_table_name='raw_materials' then
 select * into item from public.erp_stock_items where material_id=new.id;
 delta:=new.stock_qty-old.stock_qty;
 else
 select * into item from public.erp_stock_items where product_id=new.id;
 delta:=new.finished_qty-old.finished_qty;
 end if;
 if item.id is null or delta=0 then return new; end if;
 -- Locks allocation rows in UUID order; legacy RPCs already hold the base stock row.
 perform 1 from public.erp_location_balances where item_id=item.id order by id for update;
 if delta>0 then
 select b.location_id into loc from public.erp_location_balances b join public.erp_locations l on l.id=b.location_id
 where b.item_id=item.id and l.kind=case when item.material_id is null then 'finished' else 'raw' end order by b.id limit 1;
 if loc is null then perform public._fail('INVALID_STATE','موقع الاستلام غير موجود'); end if;
 update public.erp_location_balances set on_hand=on_hand+delta where item_id=item.id and location_id=loc;
 else
 remaining:=-delta;
 for r in select b.* from public.erp_location_balances b join public.erp_locations l on l.id=b.location_id
 where b.item_id=item.id and l.kind not in ('quarantine','offcut') order by b.id loop
 delta:=least(remaining,r.on_hand-r.reserved);
 update public.erp_location_balances set on_hand=on_hand-delta where id=r.id;
 remaining:=remaining-delta; exit when remaining=0;
 end loop;
 if remaining>0 then perform public._fail('INSUFFICIENT_STOCK','الكميات محجوزة أو معزولة؛ حرر الحجز قبل الصرف'); end if;
 end if;
 return new;
end $$;
revoke all on function public._erp_sync_stock() from public,anon,authenticated;
create trigger erp_raw_bridge after update of stock_qty on public.raw_materials for each row execute function public._erp_sync_stock();
create trigger erp_finished_bridge after update of finished_qty on public.products for each row execute function public._erp_sync_stock();
create function public._erp_transfer(_company uuid,p jsonb,k uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare item public.erp_stock_items; src public.erp_location_balances; qty integer:=(p->>'quantity_quanta')::integer; dest uuid:=(p->>'to_location')::uuid; result uuid;
begin
 select * into item from public.erp_stock_items where company_id=_company and id=(p->>'item_id')::uuid;
 if not found then perform public._fail('FORBIDDEN','عنصر غير متاح'); end if;
 if item.material_id is not null then perform 1 from public.raw_materials where id=item.material_id for update; else perform 1 from public.products where id=item.product_id for update; end if;
 perform 1 from public.erp_location_balances where item_id=item.id order by id for update;
 select * into src from public.erp_location_balances where company_id=_company and item_id=item.id and location_id=(p->>'from_location')::uuid;
 if src.id is null or qty is null or qty<=0 or qty>src.on_hand-src.reserved or dest=src.location_id then perform public._fail('INSUFFICIENT_STOCK','كمية النقل غير صالحة'); end if;
 if not exists(select 1 from public.erp_locations where id=dest and company_id=_company) then perform public._fail('FORBIDDEN','موقع غير متاح'); end if;
 update public.erp_location_balances set on_hand=on_hand-qty where id=src.id;
 insert into public.erp_location_balances(company_id,item_id,location_id,on_hand) values(_company,item.id,dest,qty)
 on conflict(company_id,item_id,location_id) do update set on_hand=public.erp_location_balances.on_hand+excluded.on_hand;
 insert into public.erp_stock_events(company_id,item_id,from_location,to_location,delta,reason,idempotency_key)
 values(_company,item.id,src.location_id,dest,qty,p->>'reason',k) returning id into result;
 return result;
end $$;
revoke all on function public._erp_transfer(uuid,jsonb,uuid) from public,anon,authenticated;
-- Accepted header/line immutability independent of client grants.
create function public._erp_freeze_quote() returns trigger language plpgsql set search_path='' as $$
begin
 if old.accepted_at is not null then perform public._fail('IMMUTABLE','عرض مقبول لا يتغير'); end if;
 if tg_op='DELETE' then perform public._fail('IMMUTABLE','لا تحذف مراجعات العرض'); end if;
 return new;
end $$;
revoke all on function public._erp_freeze_quote() from public,anon,authenticated;
create trigger freeze_quote before update or delete on public.erp_quotes for each row execute function public._erp_freeze_quote();
create function public._erp_freeze_line() returns trigger language plpgsql set search_path='' as $$
begin
 if exists(select 1 from public.erp_orders where id=old.order_id and accepted_quote_id is not null) then perform public._fail('IMMUTABLE','بند مقبول لا يتغير'); end if;
 if tg_op='DELETE' then return old; end if; return new;
end $$;
revoke all on function public._erp_freeze_line() from public,anon,authenticated;
create trigger freeze_line before update or delete on public.erp_order_lines for each row execute function public._erp_freeze_line();
commit;
