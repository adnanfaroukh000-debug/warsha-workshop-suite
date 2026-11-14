-- Add restrictive confirmed-actor read policy without replacing existing tenant policies.
-- Own-membership policy previously bypassed confirmed checks; every core read now gated.
begin;
create function public.confirmed_actor() returns boolean language sql stable security definer set search_path='' as $$ select public._confirmed_actor() $$;
revoke all on function public.confirmed_actor() from public,anon,authenticated;
grant execute on function public.confirmed_actor() to authenticated;
do $$ declare t text; begin
 foreach t in array array['companies','company_members','invitations','raw_materials','raw_material_finance','products','product_recipe_items','product_finance','work_orders','work_order_costs','sales','stock_movements','stock_movement_costs','audit_logs','price_list_prices'] loop
 execute format('create policy confirmed_actor_required on public.%I as restrictive for select to authenticated using(public.confirmed_actor())',t);
 end loop;
end $$;
commit;
