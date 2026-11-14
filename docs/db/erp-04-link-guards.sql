-- EXTERNAL REFERENCE ONLY. Additional integrity guards for links to OLD tables.
begin;
create function public._erp_link_guard() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_table_name='erp_stock_items' then
 if new.material_id is not null and not exists(select 1 from public.raw_materials where id=new.material_id and company_id=new.company_id) then perform public._fail('FORBIDDEN','خامة غير متاحة'); end if;
 if new.product_id is not null and not exists(select 1 from public.products where id=new.product_id and company_id=new.company_id) then perform public._fail('FORBIDDEN','منتج غير متاح'); end if;
 elsif tg_table_name='erp_order_lines' then
 if new.product_id is not null and not exists(select 1 from public.products where id=new.product_id and company_id=new.company_id) then perform public._fail('FORBIDDEN','منتج غير متاح'); end if;
 elsif tg_table_name='erp_purchase_lines' then
 if not exists(select 1 from public.raw_materials where id=new.material_id and company_id=new.company_id) then perform public._fail('FORBIDDEN','خامة غير متاحة'); end if;
 elsif tg_table_name='erp_stages' then
 if new.work_order_id is not null and not exists(select 1 from public.work_orders where id=new.work_order_id and company_id=new.company_id) then perform public._fail('FORBIDDEN','تشغيل غير متاح'); end if;
 if not exists(select 1 from public.erp_order_lines where id=new.line_id and company_id=new.company_id and order_id=new.order_id) then perform public._fail('FORBIDDEN','بند طلب غير متاح'); end if;
 elsif tg_table_name='erp_deliveries' then
 if not exists(select 1 from public.erp_order_lines where id=new.line_id and company_id=new.company_id and order_id=new.order_id) then perform public._fail('FORBIDDEN','بند طلب غير متاح'); end if;
 end if;
 return new;
end $$;
revoke all on function public._erp_link_guard() from public,anon,authenticated;
create trigger links before insert or update on public.erp_stock_items for each row execute function public._erp_link_guard();
create trigger links before insert or update on public.erp_order_lines for each row execute function public._erp_link_guard();
create trigger links before insert or update on public.erp_purchase_lines for each row execute function public._erp_link_guard();
create trigger links before insert or update on public.erp_stages for each row execute function public._erp_link_guard();
create trigger links before insert or update on public.erp_deliveries for each row execute function public._erp_link_guard();
commit;
