-- External reference, after 06. Read/close reconciliation; no historical sales rewrite.
begin;
create function public.erp_reconcile(_company uuid,_order uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; revenue bigint; received bigint; cogs bigint; extras bigint;
begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 if not exists(select 1 from public.erp_orders where company_id=_company and id=_order) then perform public._fail('FORBIDDEN','طلب غير متاح'); end if;
 select q.total_piastres into revenue from public.erp_orders o join public.erp_quotes q on q.id=o.accepted_quote_id where o.company_id=_company and o.id=_order;
 select coalesce(revenue,0)+coalesce(sum(case when kind='amendment' then amount_piastres when kind='credit' then -amount_piastres else 0 end),0) into revenue from public.erp_commercial_changes where company_id=_company and order_id=_order;
 select coalesce(sum(amount_piastres),0) into received from public.erp_payments where company_id=_company and order_id=_order;
 select received-coalesce(sum(amount_piastres),0) into received from public.erp_commercial_changes where company_id=_company and order_id=_order and kind='refund';
 select coalesce(sum(case when action='dispatch' then amount_piastres when action='return' then -amount_piastres else 0 end),0) into cogs from public.erp_value_ledger where company_id=_company and order_id=_order;
 -- Finished inventory COGS already includes work-order material/labor/overhead.
 -- Pick costs are diagnostic consumption, NEVER added again to product dispatch COGS.
 select coalesce(sum(amount_piastres),0) into extras from public.erp_cost_entries where company_id=_company and order_id=_order and basis='actual' and reference like 'EXTRA:%';
 result:=jsonb_build_object('contract_piastres',revenue::text,'net_receipts_piastres',received::text,'balance_piastres',(revenue-received)::text,'net_cogs_piastres',cogs::text,'additional_cost_piastres',extras::text,'gross_profit_piastres',(revenue-cogs-extras)::text);
 return result;
end $$;
revoke all on function public.erp_reconcile(uuid,uuid) from public,anon,authenticated;
grant execute on function public.erp_reconcile(uuid,uuid) to authenticated;
create function public.erp_supplier_due(_company uuid,_supplier uuid) returns bigint
language plpgsql stable security definer set search_path='' as $$
declare due bigint;
begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 if not exists(select 1 from public.erp_suppliers where company_id=_company and id=_supplier) then perform public._fail('FORBIDDEN','مورد غير متاح'); end if;
 select coalesce(sum(l.received_quanta::bigint*p.unit_cost_piastres),0) into due from public.erp_purchase_orders o join public.erp_purchase_lines l on l.purchase_order_id=o.id join public.erp_purchase_prices p on p.line_id=l.id where o.company_id=_company and o.supplier_id=_supplier;
 select due+coalesce(sum(t.received::bigint*p.unit_cost_piastres),0) into due from public.erp_subcontracts t join public.erp_subcontract_prices p on p.task_id=t.id where t.company_id=_company and t.supplier_id=_supplier;
 select due-coalesce(sum(p.amount_piastres),0) into due from public.erp_payments p join public.erp_purchase_orders o on o.id=p.purchase_order_id where p.company_id=_company and o.supplier_id=_supplier;
 select due-coalesce(sum(amount_piastres),0) into due from public.erp_value_ledger where company_id=_company and action='supplier_payment' and reference_id=_supplier;
 return due;
end $$;
revoke all on function public.erp_supplier_due(uuid,uuid) from public,anon,authenticated;
grant execute on function public.erp_supplier_due(uuid,uuid) to authenticated;
create table public.erp_order_closures(company_id uuid not null,order_id uuid not null,closed_at timestamptz not null default clock_timestamp(),snapshot jsonb not null,primary key(company_id,order_id),foreign key(company_id,order_id) references public.erp_orders(company_id,id));
revoke all on public.erp_order_closures from public,anon,authenticated;
grant select on public.erp_order_closures to authenticated; grant all on public.erp_order_closures to service_role;
alter table public.erp_order_closures enable row level security;
create policy finance on public.erp_order_closures for select to authenticated using(public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create trigger immutable before update or delete on public.erp_order_closures for each row execute function public._erp_immutable();
commit;
