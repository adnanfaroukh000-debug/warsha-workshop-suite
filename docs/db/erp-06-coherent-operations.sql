-- External reference ONLY; additive completion after 05. No real seed rows.
begin;
create table public.erp_lots(
 id uuid primary key default gen_random_uuid(),company_id uuid not null references public.companies(id),
 line_id uuid not null,product_id uuid references public.products(id),quantity integer not null check(quantity>0),
 cycle integer not null default 1 check(cycle>0),status text not null check(status in ('pending','ready','rework','rejected','dispatched','returned')),
 source_kind text not null check(source_kind in ('production','purchase','custom','return')),
 source_id uuid, evidence text not null check(length(evidence) between 3 and 500),
 unique(company_id,id),foreign key(company_id,line_id) references public.erp_order_lines(company_id,id));
revoke all on public.erp_lots from public,anon,authenticated;
grant select on public.erp_lots to authenticated; grant all on public.erp_lots to service_role;
alter table public.erp_lots enable row level security;
create policy member on public.erp_lots for select to authenticated using(public.is_company_member(company_id));
create table public.erp_lot_events(
 id uuid primary key default gen_random_uuid(),company_id uuid not null,lot_id uuid not null,cycle integer not null,
 action text not null,quantity integer not null,reference text not null,created_at timestamptz not null default clock_timestamp(),
 foreign key(company_id,lot_id) references public.erp_lots(company_id,id),unique(company_id,id));
revoke all on public.erp_lot_events from public,anon,authenticated;
grant select on public.erp_lot_events to authenticated; grant all on public.erp_lot_events to service_role;
alter table public.erp_lot_events enable row level security;
create policy member on public.erp_lot_events for select to authenticated using(public.is_company_member(company_id));
create trigger immutable before update or delete on public.erp_lot_events for each row execute function public._erp_immutable();
create table public.erp_value_ledger(
 id uuid primary key default gen_random_uuid(),company_id uuid not null references public.companies(id),order_id uuid,lot_id uuid,
 action text not null check(action in ('dispatch','return','offcut','count','pick','credit','refund','amendment','supplier_payment')),
 quantity integer not null default 0,amount_piastres bigint not null check(amount_piastres between 0 and 10000000000),
 reference_id uuid,category text,created_at timestamptz not null default clock_timestamp(),
 foreign key(company_id,order_id) references public.erp_orders(company_id,id),foreign key(company_id,lot_id) references public.erp_lots(company_id,id));
revoke all on public.erp_value_ledger from public,anon,authenticated;
grant select on public.erp_value_ledger to authenticated; grant all on public.erp_value_ledger to service_role;
alter table public.erp_value_ledger enable row level security;
create policy finance on public.erp_value_ledger for select to authenticated using(public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create trigger immutable before update or delete on public.erp_value_ledger for each row execute function public._erp_immutable();
create table public.erp_commercial_changes(
 id uuid primary key default gen_random_uuid(),company_id uuid not null,order_id uuid not null,
 kind text not null check(kind in ('amendment','credit','refund')),amount_piastres bigint not null check(amount_piastres>0 and amount_piastres<=10000000000),
 reason text not null check(length(reason) between 3 and 1000),accepted_by uuid not null,accepted_at timestamptz not null default clock_timestamp(),
 foreign key(company_id,order_id) references public.erp_orders(company_id,id));
revoke all on public.erp_commercial_changes from public,anon,authenticated;
grant select on public.erp_commercial_changes to authenticated; grant all on public.erp_commercial_changes to service_role;
alter table public.erp_commercial_changes enable row level security;
create policy finance on public.erp_commercial_changes for select to authenticated using(public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create trigger immutable before update or delete on public.erp_commercial_changes for each row execute function public._erp_immutable();
-- Operations exposed through one typed command surface. Legacy unsafe fulfilment
-- operations are disabled after this package: consumers use the lot lifecycle instead.
create function public.erp_execute(_company uuid,_operation text,p jsonb,k uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare roles public.app_role[]; previous public.erp_commands; result uuid; lot public.erp_lots;
 line public.erp_order_lines; ord public.erp_orders; item public.erp_stock_items; reservation public.erp_reservations;
 balance public.erp_location_balances; product public.products; finance public.product_finance;
 qty integer:=(p->>'quantity')::integer; amount bigint; cost bigint; target uuid; location uuid;
 r record; stock integer; pool bigint; ready integer; next_status text; sum_value bigint;
begin
 roles:=case
 when _operation in ('lot_create','positive_count','commercial_change','supplier_settle','close_order') then array['owner','accountant']::public.app_role[]
 when _operation in ('lot_qc') then array['owner','quality']::public.app_role[]
 when _operation in ('rework_done') then array['owner','factory','technical']::public.app_role[]
 when _operation in ('lot_dispatch','lot_return','lot_install','lot_confirm') then array['owner','delivery']::public.app_role[]
 when _operation='offcut' then array['owner']::public.app_role[]
 when _operation='pick' then array['owner','warehouse']::public.app_role[]
 when _operation='transition' then array['owner','technical']::public.app_role[] else null end;
 if roles is null then perform public._fail('INVALID_INPUT','عملية غير معروفة'); end if;
 perform public._erp_lock(_company,roles);
 if p is null or jsonb_typeof(p)<>'object' or octet_length(p::text)>65536 or k is null then perform public._fail('INVALID_INPUT','طلب غير صالح'); end if;
 select * into previous from public.erp_commands where company_id=_company and idempotency_key=k;
 if found then
 if previous.operation<>_operation or previous.payload<>p then perform public._fail('CONFLICT','طلب مختلف بنفس المفتاح'); end if; return previous.result; end if;
 if exists(select 1 from public.erp_order_closures where company_id=_company and order_id=(p->>'order_id')::uuid) then perform public._fail('IMMUTABLE','الطلب مقفل'); end if;
 if _operation in ('lot_qc','rework_done','lot_dispatch','lot_return','lot_install','lot_confirm') then
 select * into lot from public.erp_lots where company_id=_company and id=(p->>'lot_id')::uuid for update;
 if not found or lot.cycle is distinct from (p->>'expected_cycle')::integer then perform public._fail('CONFLICT','إصدار الدفعة تغير'); end if;
 end if;
 case _operation
 when 'lot_install','lot_confirm' then
 if lot.status<>'dispatched' or nullif(btrim(p->>'reference'),'') is null then perform public._fail('INVALID_STATE','دفعة مسلمة ومرجع تأكيد مطلوبان'); end if;
 if exists(select 1 from public.erp_lot_events where lot_id=lot.id and cycle=lot.cycle and action=_operation) then perform public._fail('CONFLICT','تم التسجيل بالفعل'); end if;
 result:=lot.id;
 when 'lot_create' then
 select * into line from public.erp_order_lines where company_id=_company and id=(p->>'line_id')::uuid for update;
 if not found or qty is null or qty<=0 then perform public._fail('INVALID_INPUT','بند أو كمية غير صالحة'); end if;
 select coalesce(sum(quantity),0) into ready from public.erp_lots where company_id=_company and line_id=line.id and source_kind<>'return';
 if ready+qty>line.quantity_quanta then perform public._fail('INVALID_INPUT','دفعات تتجاوز الطلب'); end if;
 if p->>'source_kind'='production' then
 if not exists(select 1 from public.work_orders where id=(p->>'source_id')::uuid and company_id=_company and product_id=line.product_id and status='completed' and quantity>=qty) then perform public._fail('INVALID_STATE','إنتاج مكتمل مطلوب'); end if;
 if (select coalesce(sum(quantity),0) from public.erp_lots where company_id=_company and source_id=(p->>'source_id')::uuid)+qty>(select quantity from public.work_orders where id=(p->>'source_id')::uuid) then perform public._fail('INVALID_INPUT','الإنتاج مستخدم بالفعل'); end if;
 elsif p->>'source_kind' not in ('purchase','custom') then perform public._fail('INVALID_INPUT','مصدر غير صالح');
 else
 -- Finance approved evidence + immutable valuation for supplied/custom finished lots.
 amount:=(p->>'value_piastres')::bigint; perform public._check_money(amount,'قيمة الاستلام');
 if line.product_id is not null then
 perform 1 from public.products where id=line.product_id and company_id=_company for update;
 update public.products set finished_qty=finished_qty+qty where id=line.product_id;
 update public.product_finance set finished_value_piastres=finished_value_piastres+amount where product_id=line.product_id;
 end if;
 end if;
 insert into public.erp_lots(company_id,line_id,product_id,quantity,status,source_kind,source_id,evidence)
 values(_company,line.id,line.product_id,qty,'pending',p->>'source_kind',(p->>'source_id')::uuid,p->>'evidence') returning id into result;
 if p->>'source_kind' in ('purchase','custom') then
 insert into public.erp_value_ledger(company_id,order_id,lot_id,action,quantity,amount_piastres,category) values(_company,line.order_id,result,'count',qty,amount,'supplied_lot'); end if;
 when 'lot_qc' then
 if lot.status<>'pending' then perform public._fail('INVALID_STATE','الدفعة ليست بانتظار الجودة'); end if;
 next_status:=case p->>'result' when 'pass' then 'ready' when 'rework' then 'rework' when 'reject' then 'rejected' else null end;
 if next_status is null then perform public._fail('INVALID_INPUT','نتيجة غير صالحة'); end if;
 if next_status='ready' and lot.cycle>1 and lot.product_id is not null then
 select * into item from public.erp_stock_items where product_id=lot.product_id and company_id=_company;
 select id into location from public.erp_locations where company_id=_company and kind='quarantine' order by id limit 1;
 select id into target from public.erp_locations where company_id=_company and kind='finished' order by id limit 1;
 if exists(select 1 from public.erp_location_balances where item_id=item.id and location_id=location and on_hand>=lot.quantity) then
 perform public._erp_transfer(_company,jsonb_build_object('item_id',item.id,'from_location',location,'to_location',target,'quantity_quanta',lot.quantity,'reason','Reworked returned lot approved'),k); end if;
 end if;
 update public.erp_lots set status=next_status where id=lot.id; result:=lot.id;
 when 'rework_done' then
 if lot.status not in ('rework','returned') then perform public._fail('INVALID_STATE','لا توجد إعادة عمل'); end if;
 update public.erp_lots set cycle=cycle+1,status='pending' where id=lot.id; result:=lot.id;
 when 'lot_dispatch' then
 if lot.status<>'ready' then perform public._fail('INVALID_STATE','دفعة جاهزة مطلوبة'); end if;
 select * into line from public.erp_order_lines where company_id=_company and id=lot.line_id;
 if not exists(select 1 from public.erp_orders where id=line.order_id and accepted_quote_id is not null and status not in ('cancelled','delivered')) then perform public._fail('INVALID_STATE','طلب نشط مقبول مطلوب'); end if;
 cost:=0;
 if lot.product_id is not null then
 select * into product from public.products where id=lot.product_id and company_id=_company for update;
 if product.finished_qty<lot.quantity then perform public._fail('INSUFFICIENT_STOCK','الرصيد لا يكفي'); end if;
 select * into finance from public.product_finance where product_id=product.id for update;
 cost:=public._pool_share(finance.finished_value_piastres,lot.quantity,product.finished_qty);
 update public.products set finished_qty=finished_qty-lot.quantity where id=product.id;
 update public.product_finance set finished_value_piastres=finished_value_piastres-cost where product_id=product.id;
 else
 select amount_piastres into cost from public.erp_value_ledger where company_id=_company and lot_id=lot.id and action='count'; cost:=coalesce(cost,0);
 end if;
 insert into public.erp_value_ledger(company_id,order_id,lot_id,action,quantity,amount_piastres,reference_id) values(_company,line.order_id,lot.id,'dispatch',lot.quantity,cost,k);
 update public.erp_lots set status='dispatched' where id=lot.id; result:=lot.id;
 when 'lot_return' then
 if lot.status<>'dispatched' then perform public._fail('INVALID_STATE','دفعة مسلمة مطلوبة'); end if;
 select * into line from public.erp_order_lines where id=lot.line_id and company_id=_company;
 select amount_piastres into cost from public.erp_value_ledger where company_id=_company and lot_id=lot.id and action='dispatch' order by created_at desc limit 1;
 if cost is null then perform public._fail('INVALID_STATE','تكلفة التسليم غير موجودة'); end if;
 if lot.product_id is not null then
 perform 1 from public.products where id=lot.product_id for update;
 update public.products set finished_qty=finished_qty+lot.quantity where id=lot.product_id;
 update public.product_finance set finished_value_piastres=finished_value_piastres+cost where product_id=lot.product_id;
 -- Physically quarantine newly returned units, not saleable legacy stock.
 select * into item from public.erp_stock_items where product_id=lot.product_id and company_id=_company;
 if item.id is null then perform public._fail('INVALID_STATE','تسجيل مواقع المنتج مطلوب قبل المرتجع'); end if;
 select id into location from public.erp_locations where company_id=_company and kind='quarantine' order by id limit 1;
 if location is null then perform public._fail('INVALID_STATE','موقع العزل مطلوب'); end if;
 select location_id into target from public.erp_location_balances b join public.erp_locations l on l.id=b.location_id where b.item_id=item.id and l.kind='finished' order by b.id limit 1;
 perform public._erp_transfer(_company,jsonb_build_object('item_id',item.id,'from_location',target,'to_location',location,'quantity_quanta',lot.quantity,'reason','Returned lot quarantine'),k);
 end if;
 insert into public.erp_value_ledger(company_id,order_id,lot_id,action,quantity,amount_piastres,reference_id) values(_company,line.order_id,lot.id,'return',lot.quantity,cost,k);
 update public.erp_lots set status='returned' where id=lot.id; result:=lot.id;
 when 'positive_count' then
 select * into item from public.erp_stock_items where company_id=_company and id=(p->>'item_id')::uuid;
 if item.material_id is null then perform public._fail('INVALID_INPUT','جرد خامة مطلوب'); end if;
 select stock_qty into stock from public.raw_materials where id=item.material_id for update;
 if stock is distinct from (p->>'expected_on_hand')::integer or qty is null or qty<=stock then perform public._fail('CONFLICT','تغير رصيد الجرد'); end if;
 amount:=(p->>'unit_cost_piastres')::bigint; perform public._check_money(amount,'تكلفة اعتماد الجرد');
 result:=public.receive_material(item.material_id,qty-stock,amount,p->>'reason');
 insert into public.erp_value_ledger(company_id,action,quantity,amount_piastres,reference_id) values(_company,'count',qty-stock,(qty-stock)::bigint*amount,result);
 when 'pick' then
 select * into reservation from public.erp_reservations where company_id=_company and id=(p->>'reservation_id')::uuid for update;
 if reservation.id is null or qty is null or qty<=0 or qty>reservation.remaining_quanta then perform public._fail('INVALID_INPUT','كمية حجز غير صالحة'); end if;
 select * into balance from public.erp_location_balances where company_id=_company and id=reservation.balance_id;
 select * into item from public.erp_stock_items where id=balance.item_id and company_id=_company;
 if item.material_id is null then perform public._fail('INVALID_INPUT','صرف خامات فقط'); end if;
 select stock_qty into stock from public.raw_materials where id=item.material_id for update;
 select stock_value_piastres into pool from public.raw_material_finance where material_id=item.material_id for update;
 perform 1 from public.erp_location_balances where item_id=item.id order by id for update;
 cost:=public._pool_share(pool,qty,stock);
 update public.erp_reservations set remaining_quanta=remaining_quanta-qty where id=reservation.id;
 update public.erp_location_balances set reserved=reserved-qty where id=balance.id;
 -- Force legacy bridge to pick ONLY this location by temporarily reserving other available rows.
 for r in select * from public.erp_location_balances where item_id=item.id and id<>balance.id order by id for update loop
 update public.erp_location_balances set reserved=on_hand where id=r.id;
 end loop;
 result:=public.issue_material(item.material_id,qty,p->>'reason');
 -- Restore reservation aggregates from authoritative reservation rows, no phantom locks.
 update public.erp_location_balances b set reserved=(select coalesce(sum(remaining_quanta),0) from public.erp_reservations where balance_id=b.id) where b.item_id=item.id;
 insert into public.erp_value_ledger(company_id,order_id,action,quantity,amount_piastres,reference_id,category) values(_company,reservation.order_id,'pick',qty,cost,result,'material');
 when 'offcut' then
 select * into item from public.erp_stock_items where company_id=_company and id=(p->>'item_id')::uuid;
 if item.material_id is null or qty is null or qty<=0 then perform public._fail('INVALID_INPUT','خامة وكمية مطلوبة'); end if;
 select stock_qty into stock from public.raw_materials where id=item.material_id for update;
 select stock_value_piastres into pool from public.raw_material_finance where material_id=item.material_id for update;
 cost:=public._pool_share(pool,qty,stock);
 if p->'dimensions' is null or jsonb_typeof(p->'dimensions')<>'object' or p->'dimensions'='{}'::jsonb then perform public._fail('INVALID_INPUT','أبعاد البواقي مطلوبة'); end if;
 -- No value created: debit parent pool, credit child pool with exact removed value.
 perform public.issue_material(item.material_id,qty,p->>'reason');
 target:=public.create_raw_material(_company,p->>'name','Reusable offcut quantum',0);
 update public.raw_materials set stock_qty=qty where id=target;
 update public.raw_material_finance set stock_value_piastres=cost,last_unit_cost_piastres=cost/qty where material_id=target;
 select id into location from public.erp_locations where company_id=_company and kind='offcut' order by id limit 1;
 if location is null then perform public._fail('INVALID_STATE','موقع بواقي مطلوب'); end if;
 insert into public.erp_stock_items(company_id,material_id,quantum,unit,dimensions) values(_company,target,item.quantum,item.unit,p->'dimensions') returning id into result;
 insert into public.erp_location_balances(company_id,item_id,location_id,on_hand) values(_company,result,location,qty);
 insert into public.erp_value_ledger(company_id,action,quantity,amount_piastres,reference_id) values(_company,'offcut',qty,cost,target);
 when 'commercial_change' then
 select * into ord from public.erp_orders where company_id=_company and id=(p->>'order_id')::uuid for update;
 if ord.accepted_quote_id is null or ord.version is distinct from (p->>'expected_version')::integer then perform public._fail('CONFLICT','طلب مقبول بإصدار صحيح مطلوب'); end if;
 amount:=(p->>'amount_piastres')::bigint; perform public._check_money(amount,'المبلغ');
 select q.total_piastres+coalesce((select sum(case when kind='amendment' then amount_piastres when kind='credit' then -amount_piastres else 0 end) from public.erp_commercial_changes where company_id=_company and order_id=ord.id),0) into sum_value from public.erp_quotes q where q.id=ord.accepted_quote_id;
 if p->>'kind'='credit' and amount>sum_value then perform public._fail('INVALID_INPUT','الرصيد الدائن يتجاوز العقد'); end if;
 if p->>'kind'='refund' and amount>(select coalesce(sum(amount_piastres),0) from public.erp_payments where company_id=_company and order_id=ord.id)-(select coalesce(sum(amount_piastres),0) from public.erp_commercial_changes where company_id=_company and order_id=ord.id and kind='refund') then perform public._fail('INVALID_INPUT','الاسترداد يتجاوز المقبوض'); end if;
 insert into public.erp_commercial_changes(company_id,order_id,kind,amount_piastres,reason,accepted_by) values(_company,ord.id,p->>'kind',amount,p->>'reason',auth.uid()) returning id into result;
 update public.erp_orders set version=version+1 where id=ord.id;
 when 'supplier_settle' then
 if not exists(select 1 from public.erp_suppliers where company_id=_company and id=(p->>'supplier_id')::uuid) then perform public._fail('FORBIDDEN','مورد غير متاح'); end if;
 amount:=(p->>'amount_piastres')::bigint; perform public._check_money(amount,'المبلغ');
 insert into public.erp_value_ledger(company_id,action,amount_piastres,reference_id) values(_company,'supplier_payment',amount,(p->>'supplier_id')::uuid) returning id into result;
 when 'transition' then
 select * into ord from public.erp_orders where company_id=_company and id=(p->>'order_id')::uuid for update;
 next_status:=p->>'status';
 if ord.id is null or ord.version is distinct from (p->>'expected_version')::integer then perform public._fail('CONFLICT','الإصدار تغير'); end if;
 if not ((ord.status='accepted' and next_status='working') or (ord.status='working' and next_status='ready') or (ord.status='ready' and next_status='delivered') or (ord.status in ('draft','accepted') and next_status='cancelled')) then perform public._fail('INVALID_STATE','انتقال غير مسموح'); end if;
 if next_status in ('ready','delivered') and exists(select 1 from public.erp_order_lines l where l.order_id=ord.id and (select coalesce(sum(quantity),0) from public.erp_lots where line_id=l.id and status=case when next_status='ready' then 'ready' else 'dispatched' end)<l.quantity_quanta) then perform public._fail('INVALID_STATE','بنود غير مكتملة'); end if;
 update public.erp_orders set status=next_status,version=version+1 where id=ord.id; result:=ord.id;
 when 'close_order' then
 select * into ord from public.erp_orders where company_id=_company and id=(p->>'order_id')::uuid;
 if ord.status<>'delivered' then perform public._fail('INVALID_STATE','طلب مسلم مطلوب للإقفال'); end if;
 insert into public.erp_order_closures(company_id,order_id,snapshot) values(_company,ord.id,public.erp_reconcile(_company,ord.id));
 result:=ord.id;
 end case;
 if _operation in ('lot_create','lot_qc','rework_done','lot_dispatch','lot_return','lot_install','lot_confirm') then
 insert into public.erp_lot_events(company_id,lot_id,cycle,action,quantity,reference) select _company,id,cycle,_operation,quantity,coalesce(p->>'reference',p->>'evidence',p->>'reason','Approved operation') from public.erp_lots where id=result;
 end if;
 insert into public.erp_commands(company_id,idempotency_key,operation,payload,result) values(_company,k,_operation,p,result);
 perform public._audit(_company,'erp.'||_operation,'erp',result::text,jsonb_build_object('key',k)); return result;
exception when invalid_text_representation or check_violation or not_null_violation or foreign_key_violation or numeric_value_out_of_range or unique_violation then perform public._fail('INVALID_INPUT','مدخلات غير صالحة'); return null;
end $$;
revoke all on function public.erp_execute(uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.erp_execute(uuid,text,jsonb,uuid) to authenticated;
commit;
