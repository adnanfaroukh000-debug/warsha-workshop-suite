-- EXTERNAL REFERENCE ONLY. Run before 02.
begin;
create function public._erp_qc(_company uuid,p jsonb,k uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare l public.erp_order_lines; finished integer; tested integer; qty integer:=(p->>'quantity_quanta')::integer; result uuid;
begin
 select * into l from public.erp_order_lines where company_id=_company and id=(p->>'line_id')::uuid for update;
 if not found then perform public._fail('FORBIDDEN','بند غير متاح'); end if;
 select coalesce(sum(completed),0) into finished from public.erp_stages where company_id=_company and line_id=l.id and stage='packing';
 select coalesce(sum(case when e.result='rework' then 0 else e.quantity_quanta end),0) into tested from public.erp_quality_events e where company_id=_company and line_id=l.id;
 if qty is null or qty<=0 or tested+qty>least(finished,l.quantity_quanta) then perform public._fail('INVALID_INPUT','لا تفحص أكثر من الكمية المكتملة'); end if;
 insert into public.erp_quality_events(company_id,line_id,result,quantity_quanta,reason,idempotency_key)
 values(_company,l.id,p->>'result',qty,p->>'reason',k) returning id into result;
 return result;
end $$;
revoke all on function public._erp_qc(uuid,jsonb,uuid) from public,anon,authenticated;
create function public._erp_delivery(_company uuid,p jsonb,k uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare l public.erp_order_lines; ready integer; dispatched integer; installed integer; returned integer;
 qty integer:=(p->>'quantity_quanta')::integer; kind text:=p->>'kind'; result uuid;
 product public.products; finance public.product_finance; cost bigint;
begin
 select * into l from public.erp_order_lines where company_id=_company and id=(p->>'line_id')::uuid for update;
 if not found or not exists(select 1 from public.erp_orders where company_id=_company and id=l.order_id and accepted_quote_id is not null) then perform public._fail('INVALID_STATE','طلب مقبول مطلوب'); end if;
 select coalesce(sum(e.quantity_quanta),0) into ready from public.erp_quality_events e where e.company_id=_company and e.line_id=l.id and e.result='pass';
 select coalesce(sum(quantity_quanta) filter(where d.kind='dispatch'),0),coalesce(sum(quantity_quanta) filter(where d.kind='install'),0),coalesce(sum(quantity_quanta) filter(where d.kind='return'),0)
 into dispatched,installed,returned from public.erp_deliveries d where company_id=_company and line_id=l.id;
 if qty is null or qty<=0 or kind not in ('dispatch','install','return') then perform public._fail('INVALID_INPUT','كمية غير صالحة'); end if;
 if kind='dispatch' and dispatched+qty>ready then perform public._fail('INSUFFICIENT_STOCK','الجاهز لا يكفي'); end if;
 if kind='install' and installed+qty>dispatched-returned then perform public._fail('INVALID_INPUT','التركيب يتجاوز المسلم'); end if;
 if kind='return' and returned+qty>dispatched then perform public._fail('INVALID_INPUT','المرتجع يتجاوز المسلم'); end if;
 -- Returns do not automatically become ready or restock valued goods. They remain
 -- quarantined operationally until explicit inspected recovery (see contract gaps).
 if kind='dispatch' and l.product_id is not null then
 select * into product from public.products where id=l.product_id and company_id=_company for update;
 if product.finished_qty<qty then perform public._fail('INSUFFICIENT_STOCK','المنتج النهائي غير كاف'); end if;
 select * into finance from public.product_finance where product_id=product.id for update;
 cost:=public._pool_share(finance.finished_value_piastres,qty,product.finished_qty);
 update public.products set finished_qty=finished_qty-qty where id=product.id;
 update public.product_finance set finished_value_piastres=finished_value_piastres-cost where product_id=product.id;
 -- Immutable realized consumption cost, NOT a new historical sales record.
 insert into public.erp_cost_entries(company_id,order_id,category,basis,amount_piastres,reference,idempotency_key)
 values(_company,l.order_id,'material','actual',cost,'Dispatch frozen inventory cost '||k,k);
 end if;
 insert into public.erp_deliveries(company_id,order_id,line_id,quantity_quanta,kind,idempotency_key)
 values(_company,l.order_id,l.id,qty,kind,k) returning id into result;
 return result;
end $$;
revoke all on function public._erp_delivery(uuid,jsonb,uuid) from public,anon,authenticated;
commit;
