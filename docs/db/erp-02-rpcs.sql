-- EXTERNAL REFERENCE ONLY. Run after erp-01 commits. No existing RPC replaced.
begin;
-- Central dispatcher: bounded typed payload, operation-specific roles, tenant lock,
-- exact replay detection. Result is an ID, never a finance-bearing record.
create function public.erp_command(_company uuid,_operation text,_payload jsonb,_key uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 roles public.app_role[]; prior public.erp_commands; result uuid; x jsonb;
 o public.erp_orders; l public.erp_order_lines; q public.erp_quotes;
 b public.erp_location_balances; target public.erp_location_balances;
 po public.erp_purchase_lines; price bigint; total bigint:=0; qty integer;
 rev integer; sv integer; line_total bigint; movement uuid; material uuid;
 r record; stage_row public.erp_stages; task public.erp_subcontracts;
begin
 roles:=case
 when _operation in ('customer','order','line','quote','accept_quote') then array['owner','accountant','sales']::public.app_role[]
 when _operation in ('supplier','purchase_order','purchase_line','subcontract') then array['owner','accountant','purchasing']::public.app_role[]
 when _operation in ('purchase_receipt','payment','cost') then array['owner','accountant']::public.app_role[]
 when _operation in ('location','stock_enroll','reserve','release','transfer','stock_issue','stock_count') then array['owner','warehouse']::public.app_role[]
 when _operation in ('stage','stage_progress') then array['owner','technical','factory']::public.app_role[]
 when _operation in ('qc') then array['owner','quality']::public.app_role[]
 when _operation in ('delivery','confirm_delivery') then array['owner','delivery']::public.app_role[]
 when _operation='subcontract_receipt' then array['owner','accountant','purchasing']::public.app_role[]
 else null end;
 if roles is null then perform public._fail('INVALID_INPUT','عملية غير معروفة'); end if;
 perform public._erp_lock(_company,roles);
 if _key is null or _payload is null or jsonb_typeof(_payload)<>'object' or octet_length(_payload::text)>65536 then
 perform public._fail('INVALID_INPUT','طلب غير صالح'); end if;
 select * into prior from public.erp_commands where company_id=_company and idempotency_key=_key;
 if found then
 if prior.operation<>_operation or prior.payload<>_payload then perform public._fail('CONFLICT','مفتاح مستخدم لطلب مختلف'); end if;
 return prior.result; end if;
 case _operation
 when 'customer' then
 insert into public.erp_customers(company_id,name,contact,notes) values(_company,_payload->>'name',_payload->>'contact',_payload->>'notes') returning id into result;
 when 'supplier' then
 insert into public.erp_suppliers(company_id,name,contact,notes) values(_company,_payload->>'name',_payload->>'contact',_payload->>'notes') returning id into result;
 when 'order' then
 insert into public.erp_orders(company_id,customer_id,due_date,site,notes)
 values(_company,(_payload->>'customer_id')::uuid,(_payload->>'due_date')::date,_payload->>'site',_payload->>'notes') returning id into result;
 when 'line' then
 select * into o from public.erp_orders where company_id=_company and id=(_payload->>'order_id')::uuid for update;
 if not found or o.status<>'draft' then perform public._fail('INVALID_STATE','الطلب ليس مسودة'); end if;
 material:=nullif(_payload->>'product_id','')::uuid;
 if material is not null and not exists(select 1 from public.products where id=material and company_id=_company) then perform public._fail('FORBIDDEN','منتج غير متاح'); end if;
 insert into public.erp_order_lines(company_id,order_id,source_key,product_id,name,quantity_quanta,quantum,unit,kind,dimensions,specification,drawing_ref)
 values(_company,o.id,(_payload->>'source_key')::integer,material,_payload->>'name',(_payload->>'quantity_quanta')::integer,(_payload->>'quantum')::numeric,_payload->>'unit',_payload->>'kind',coalesce(_payload->'dimensions','{}'),_payload->>'specification',_payload->>'drawing_ref') returning id into result;
 when 'quote' then
 select * into o from public.erp_orders where company_id=_company and id=(_payload->>'order_id')::uuid for update;
 if not found or o.status<>'draft' then perform public._fail('INVALID_STATE','الطلب ليس مسودة'); end if;
 if jsonb_typeof(_payload->'lines') is distinct from 'array' or jsonb_array_length(_payload->'lines') not between 1 and 500 then perform public._fail('INVALID_INPUT','بنود العرض مطلوبة'); end if;
 select coalesce(max(revision),0)+1 into rev from public.erp_quotes where company_id=_company and order_id=o.id;
 insert into public.erp_quotes(company_id,order_id,revision,total_piastres) values(_company,o.id,rev,0) returning id into result;
 for x in select value from jsonb_array_elements(_payload->'lines') loop
 select * into l from public.erp_order_lines where company_id=_company and order_id=o.id and id=(x->>'line_id')::uuid;
 if not found then perform public._fail('FORBIDDEN','بند غير متاح'); end if;
 sv:=0;
 if l.source_key is not null then
 select price_piastres,version into price,sv from public.price_list_prices where company_id=_company and item_key=l.source_key;
 if not found then
 -- Canonical source defaults: same 26 rows; no overrides seeded.
 price:=(array[22000,4500,55000,43000,37000,18000,28000,25500,2750,52000,55000,20000,12000,12000,17000,25000,8500,16000,7100,100000,0,0,4500,5500,20000,37000]::bigint[])[l.source_key]*100; sv:=0;
 end if;
 if (x->>'expected_source_version')::integer is distinct from sv then perform public._fail('CONFLICT','إصدار قائمة الأسعار تغير'); end if;
 else price:=(x->>'unit_price_piastres')::bigint; end if;
 perform public._check_money(price,'سعر العرض');
 -- unit_price is per display unit; quanta are never treated as whole metres.
 line_total:=round(price::numeric*l.quantity_quanta*l.quantum)::bigint;
 perform public._check_money(line_total,'إجمالي البند'); total:=total+line_total; perform public._check_money(total,'إجمالي العرض');
 insert into public.erp_quote_lines(company_id,quote_id,line_id,source_version,quantity_quanta,unit_price_piastres,total_piastres,specification_snapshot)
 values(_company,result,l.id,sv,l.quantity_quanta,price,line_total,to_jsonb(l));
 end loop;
 if (select count(*) from public.erp_order_lines where company_id=_company and order_id=o.id)<>jsonb_array_length(_payload->'lines') then perform public._fail('INVALID_INPUT','العرض يجب أن يشمل كل البنود'); end if;
 update public.erp_quotes set total_piastres=total where id=result;
 when 'accept_quote' then
 select * into q from public.erp_quotes where company_id=_company and id=(_payload->>'quote_id')::uuid for update;
 if not found then perform public._fail('FORBIDDEN','عرض غير متاح'); end if;
 select * into o from public.erp_orders where company_id=_company and id=q.order_id for update;
 if o.status<>'draft' or o.version is distinct from (_payload->>'expected_order_version')::integer then perform public._fail('CONFLICT','إصدار الطلب تغير'); end if;
 update public.erp_quotes set accepted_at=clock_timestamp() where id=q.id;
 update public.erp_orders set accepted_quote_id=q.id,status='accepted',version=version+1 where id=o.id; result:=q.id;
 when 'purchase_order' then
 insert into public.erp_purchase_orders(company_id,supplier_id,order_id,due_date,notes)
 values(_company,(_payload->>'supplier_id')::uuid,(_payload->>'order_id')::uuid,(_payload->>'due_date')::date,_payload->>'notes') returning id into result;
 when 'purchase_line' then
 if not exists(select 1 from public.erp_purchase_orders where company_id=_company and id=(_payload->>'purchase_order_id')::uuid and status='open') then perform public._fail('FORBIDDEN','أمر شراء غير متاح'); end if;
 material:=(_payload->>'material_id')::uuid;
 if not exists(select 1 from public.raw_materials where id=material and company_id=_company) then perform public._fail('FORBIDDEN','خامة غير متاحة'); end if;
 price:=(_payload->>'unit_cost_piastres')::bigint; perform public._check_money(price,'تكلفة وحدة المخزون');
 qty:=(_payload->>'quantity_quanta')::integer; perform public._check_money(qty::bigint*price,'إجمالي الشراء');
 insert into public.erp_purchase_lines(company_id,purchase_order_id,material_id,quantity_quanta) values(_company,(_payload->>'purchase_order_id')::uuid,material,qty) returning id into result;
 insert into public.erp_purchase_prices(company_id,line_id,unit_cost_piastres) values(_company,result,price);
 when 'purchase_receipt' then
 select * into po from public.erp_purchase_lines where company_id=_company and id=(_payload->>'line_id')::uuid for update;
 qty:=(_payload->>'quantity_quanta')::integer;
 if po.id is null or qty is null or qty<=0 or po.received_quanta+qty>po.quantity_quanta then perform public._fail('INVALID_INPUT','كمية الاستلام غير صالحة'); end if;
 select unit_cost_piastres into price from public.erp_purchase_prices where company_id=_company and line_id=po.id;
 -- Runs the existing weighted-average costing function in THIS transaction.
 movement:=public.receive_material(po.material_id,qty,price,'ERP purchase receipt');
 insert into public.erp_purchase_receipts(company_id,line_id,quantity_quanta,movement_id,idempotency_key) values(_company,po.id,qty,movement,_key) returning id into result;
 update public.erp_purchase_lines set received_quanta=received_quanta+qty where id=po.id;
 when 'location' then
 insert into public.erp_locations(company_id,name,kind) values(_company,_payload->>'name',_payload->>'kind') returning id into result;
 when 'stock_enroll' then
 result:=public._erp_enroll(_company,_payload);
 when 'reserve' then
 select * into b from public.erp_location_balances where company_id=_company and id=(_payload->>'balance_id')::uuid for update;
 qty:=(_payload->>'quantity_quanta')::integer;
 if b.id is null or qty is null or qty<=0 or qty>b.on_hand-b.reserved then perform public._fail('INSUFFICIENT_STOCK','المتاح لا يكفي للحجز'); end if;
 if exists(select 1 from public.erp_locations where id=b.location_id and kind in ('offcut','quarantine')) then perform public._fail('INVALID_STATE','مخزون غير قابل للحجز'); end if;
 insert into public.erp_reservations(company_id,order_id,balance_id,quantity_quanta,remaining_quanta) values(_company,(_payload->>'order_id')::uuid,b.id,qty,qty) returning id into result;
 update public.erp_location_balances set reserved=reserved+qty where id=b.id;
 when 'release' then
 select * into r from public.erp_reservations where company_id=_company and id=(_payload->>'reservation_id')::uuid for update;
 qty:=(_payload->>'quantity_quanta')::integer;
 if not found or qty is null or qty<=0 or qty>r.remaining_quanta then perform public._fail('INVALID_INPUT','كمية تحرير غير صالحة'); end if;
 update public.erp_reservations set remaining_quanta=remaining_quanta-qty where id=r.id;
 update public.erp_location_balances set reserved=reserved-qty where id=r.balance_id; result:=r.id;
 when 'transfer' then
 result:=public._erp_transfer(_company,_payload,_key);
 when 'stock_issue' then
 select * into r from public.erp_stock_items where company_id=_company and id=(_payload->>'item_id')::uuid;
 if not found or r.material_id is null then perform public._fail('INVALID_INPUT','صرف الخامات فقط'); end if;
 result:=public.issue_material(r.material_id,(_payload->>'quantity_quanta')::integer,_payload->>'reason');
 when 'stock_count' then
 -- Negative adjustment only: positive valued stock must go through weighted receipt.
 select * into r from public.erp_stock_items where company_id=_company and id=(_payload->>'item_id')::uuid;
 if not found or r.material_id is null then perform public._fail('INVALID_INPUT','خامة غير متاحة'); end if;
 select stock_qty into qty from public.raw_materials where id=r.material_id for update;
 rev:=(_payload->>'counted_quanta')::integer;
 if rev is null or rev<0 or rev>=qty then perform public._fail('INVALID_INPUT','زيادة الجرد تتطلب استلامًا معتمدًا بتكلفة'); end if;
 result:=public.issue_material(r.material_id,qty-rev,_payload->>'reason');
 when 'stage' then
 select * into l from public.erp_order_lines where company_id=_company and id=(_payload->>'line_id')::uuid;
 if not found then perform public._fail('FORBIDDEN','بند غير متاح'); end if;
 if exists(select 1 from public.erp_stages where company_id=_company and line_id=l.id and stage=_payload->>'stage') or (_payload->>'planned')::integer>l.quantity_quanta then perform public._fail('INVALID_INPUT','مرحلة مكررة أو كمية تتجاوز البند'); end if;
 if (_payload->>'work_order_id') is not null and not exists(select 1 from public.work_orders where id=(_payload->>'work_order_id')::uuid and company_id=_company and product_id=l.product_id) then perform public._fail('FORBIDDEN','أمر تشغيل غير متاح'); end if;
 if (_payload->>'assignee') is not null and not exists(select 1 from public.company_members where company_id=_company and user_id=(_payload->>'assignee')::uuid and active) then perform public._fail('FORBIDDEN','عضو غير متاح'); end if;
 insert into public.erp_stages(company_id,order_id,line_id,work_order_id,stage,assignee,planned)
 values(_company,l.order_id,l.id,(_payload->>'work_order_id')::uuid,_payload->>'stage',(_payload->>'assignee')::uuid,(_payload->>'planned')::integer) returning id into result;
 when 'stage_progress' then
 select * into stage_row from public.erp_stages where company_id=_company and id=(_payload->>'stage_id')::uuid for update;
 if not found then perform public._fail('FORBIDDEN','مرحلة غير متاحة'); end if;
 qty:=(_payload->>'completed_delta')::integer; rev:=(_payload->>'scrap_delta')::integer;
 if qty is null or rev is null or qty<0 or rev<0 or stage_row.completed+stage_row.scrap+qty+rev>stage_row.planned then perform public._fail('INVALID_INPUT','تقدم غير صالح'); end if;
 update public.erp_stages set completed=completed+qty,scrap=scrap+rev,block_reason=_payload->>'block_reason' where id=stage_row.id; result:=stage_row.id;
 when 'subcontract' then
 price:=(_payload->>'unit_cost_piastres')::bigint; perform public._check_money(price,'التكلفة');
 qty:=(_payload->>'planned')::integer; perform public._check_money(price*qty,'إجمالي المقاولة');
 insert into public.erp_subcontracts(company_id,order_id,supplier_id,stage_id,planned,due_date)
 values(_company,(_payload->>'order_id')::uuid,(_payload->>'supplier_id')::uuid,(_payload->>'stage_id')::uuid,qty,(_payload->>'due_date')::date) returning id into result;
 insert into public.erp_subcontract_prices(company_id,task_id,unit_cost_piastres) values(_company,result,price);
 when 'subcontract_receipt' then
 select * into task from public.erp_subcontracts where company_id=_company and id=(_payload->>'task_id')::uuid for update;
 qty:=(_payload->>'quantity_quanta')::integer;
 if not found or qty is null or qty<=0 or task.received+qty>task.planned then perform public._fail('INVALID_INPUT','استلام غير صالح'); end if;
 select unit_cost_piastres into price from public.erp_subcontract_prices where company_id=_company and task_id=task.id;
 update public.erp_subcontracts set received=received+qty where id=task.id; result:=task.id;
 insert into public.erp_cost_entries(company_id,order_id,category,basis,amount_piastres,reference,idempotency_key)
 values(_company,task.order_id,'external','actual',price*qty,'Subcontract receipt '||task.id,_key);
 when 'qc' then
 perform public._fail('INVALID_STATE','استخدم دورة دفعة الجودة');
 when 'delivery' then
 perform public._fail('INVALID_STATE','استخدم تسليم الدفعات');
 when 'confirm_delivery' then
 if nullif(btrim(_payload->>'confirmation_ref'),'') is null then perform public._fail('INVALID_INPUT','مرجع الاستلام مطلوب'); end if;
 update public.erp_deliveries set confirmed_at=clock_timestamp(),confirmation_ref=_payload->>'confirmation_ref'
 where company_id=_company and id=(_payload->>'delivery_id')::uuid and confirmed_at is null returning id into result;
 if result is null then perform public._fail('INVALID_STATE','التسليم غير متاح للتأكيد'); end if;
 when 'cost' then
 if _payload->>'basis'='actual' and _payload->>'reference' not like 'EXTRA:%' then perform public._fail('INVALID_INPUT','التكاليف الإضافية تبدأ بمرجع EXTRA: لتجنب تكرار تكلفة المخزون'); end if;
 price:=(_payload->>'amount_piastres')::bigint; perform public._check_money(price,'التكلفة');
 insert into public.erp_cost_entries(company_id,order_id,category,basis,amount_piastres,reference,idempotency_key)
 values(_company,(_payload->>'order_id')::uuid,_payload->>'category',_payload->>'basis',price,_payload->>'reference',_key) returning id into result;
 when 'payment' then
 price:=(_payload->>'amount_piastres')::bigint; perform public._check_money(price,'المبلغ');
 if (_payload->>'paid_date')::date>current_date+1 or (_payload->>'paid_date')::date<date '2000-01-01' then perform public._fail('INVALID_INPUT','تاريخ غير صالح'); end if;
 insert into public.erp_payments(company_id,order_id,purchase_order_id,direction,amount_piastres,paid_date,reference,idempotency_key)
 values(_company,(_payload->>'order_id')::uuid,(_payload->>'purchase_order_id')::uuid,_payload->>'direction',price,(_payload->>'paid_date')::date,_payload->>'reference',_key) returning id into result;
 end case;
 insert into public.erp_commands(company_id,idempotency_key,operation,payload,result) values(_company,_key,_operation,_payload,result);
 perform public._audit(_company,'erp.'||_operation,'erp',result::text,jsonb_build_object('idempotency_key',_key));
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or check_violation or not_null_violation or foreign_key_violation or unique_violation then
 perform public._fail('INVALID_INPUT','المدخلات أو الروابط غير صالحة'); return null;
end $$;
revoke all on function public.erp_command(uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.erp_command(uuid,text,jsonb,uuid) to authenticated;
commit;
