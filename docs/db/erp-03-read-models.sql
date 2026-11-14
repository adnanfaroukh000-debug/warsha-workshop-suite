-- EXTERNAL REFERENCE ONLY. Permission-specific dashboard, no global finance payload.
begin;
create function public.erp_dashboard(_company uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare role public.app_role; result jsonb;
begin
 perform public._require_role(_company,array['owner','accountant','warehouse','factory','sales','technical','purchasing','quality','delivery']::public.app_role[]);
 if not public.erp_verified_member(_company) then perform public._fail('FORBIDDEN','عضوية مؤكدة مطلوبة'); end if;
 role:=public.current_company_role(_company);
 result:=jsonb_build_object(
 'overdue_orders',(select count(*) from public.erp_orders where company_id=_company and due_date<(current_timestamp at time zone 'Africa/Cairo')::date and status not in ('delivered','cancelled')),
 'shortages',(select count(*) from public.raw_materials where company_id=_company and stock_qty<min_stock));
 if role in ('owner','accountant','technical','factory','quality','warehouse','delivery') then
 result:=result||jsonb_build_object('blocked_stages',(select count(*) from public.erp_stages where company_id=_company and nullif(btrim(block_reason),'') is not null),
 'stage_load',(select coalesce(jsonb_object_agg(stage,remaining),'{}') from (select stage,sum(planned-completed-scrap) as remaining from public.erp_stages where company_id=_company group by stage) x));
 end if;
 if role in ('owner','accountant') then
 result:=result||jsonb_build_object(
 'collections_due_piastres',(select coalesce(sum(greatest(q.total_piastres-coalesce(p.paid,0),0)),0)::text from public.erp_orders o join public.erp_quotes q on q.id=o.accepted_quote_id left join (select order_id,sum(amount_piastres) paid from public.erp_payments where company_id=_company and direction='customer_receipt' group by order_id) p on p.order_id=o.id where o.company_id=_company),
 'supplier_due_piastres',(select coalesce(sum(greatest(v.total-coalesce(p.paid,0),0)),0)::text from public.erp_purchase_orders o join (select l.purchase_order_id,sum(l.received_quanta::bigint*f.unit_cost_piastres) total from public.erp_purchase_lines l join public.erp_purchase_prices f on f.line_id=l.id where l.company_id=_company group by l.purchase_order_id) v on v.purchase_order_id=o.id left join (select purchase_order_id,sum(amount_piastres) paid from public.erp_payments where company_id=_company and direction='supplier_payment' group by purchase_order_id) p on p.purchase_order_id=o.id where o.company_id=_company));
 end if;
 return result;
end $$;
revoke all on function public.erp_dashboard(uuid) from public,anon,authenticated;
grant execute on function public.erp_dashboard(uuid) to authenticated;
-- Estimated/actual immutable entries; customer quotes are revenue contracts,
-- NOT realized sales. Never label quote minus estimate as realized/net profit.
create function public.erp_order_financials(_company uuid,_order uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 if not public.erp_verified_member(_company) then perform public._fail('FORBIDDEN','عضوية مؤكدة مطلوبة'); end if;
 if not exists(select 1 from public.erp_orders where company_id=_company and id=_order) then perform public._fail('FORBIDDEN','طلب غير متاح'); end if;
 select jsonb_build_object('accepted_total_piastres',coalesce(q.total_piastres,0)::text,
 'received_piastres',(select coalesce(sum(amount_piastres),0)::text from public.erp_payments where company_id=_company and order_id=_order),
 'costs',(select coalesce(jsonb_agg(jsonb_build_object('category',category,'basis',basis,'amount_piastres',amount::text)),'[]') from (select category,basis,sum(amount_piastres) amount from public.erp_cost_entries where company_id=_company and order_id=_order group by category,basis) x))
 into result from public.erp_orders o left join public.erp_quotes q on q.id=o.accepted_quote_id where o.id=_order and o.company_id=_company;
 return result;
end $$;
revoke all on function public.erp_order_financials(uuid,uuid) from public,anon,authenticated;
grant execute on function public.erp_order_financials(uuid,uuid) to authenticated;
commit;
