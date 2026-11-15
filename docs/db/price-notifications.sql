-- ALREADY APPLIED externally by user via MCP, 2026-11-15 Cairo. DO NOT REAPPLY.
-- Migration: owner_accountant_price_notification_reads; exact c45aa403 SQL body.
-- User verified actual notification and standalone rollback suites PASS; reference only.
-- Dependencies: core + applied price-list + standalone costing + fictional baseline.
-- No ERP, event copies, business seeds, existing-data changes or outbound delivery.
create table public.price_notification_reads (
 company_id uuid not null references public.companies(id), user_id uuid not null,
 last_read_event_id bigint not null check(last_read_event_id between 0 and 9007199254740991),
 primary key(company_id,user_id),
 foreign key(company_id,user_id) references public.company_members(company_id,user_id)
);
revoke all on public.price_notification_reads from public,anon,authenticated;
grant select on public.price_notification_reads to authenticated;
grant all on public.price_notification_reads to service_role;
alter table public.price_notification_reads enable row level security;
create policy price_notification_read_self on public.price_notification_reads for select to authenticated
 using(user_id=auth.uid() and public.has_company_role(company_id,array['owner','accountant']::public.app_role[]));
create index cost_price_events_company_notification_order on public.cost_price_events(company_id,id desc);

create function public.list_price_notifications(_company uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare cursor_id bigint; latest bigint; unread bigint; items jsonb; begin
 perform public._require_role(_company,array['owner','accountant']::public.app_role[]);
 select coalesce(max(last_read_event_id),0) into cursor_id from public.price_notification_reads where company_id=_company and user_id=auth.uid();
 select coalesce(max(id),0),count(*) filter(where id>cursor_id) into latest,unread from public.cost_price_events where company_id=_company;
 if latest>9007199254740991 or unread>9007199254740991 then perform public._fail('INVALID_INPUT','بلغ سجل الإشعارات الحد المدعوم'); end if;
 select coalesce(jsonb_agg(to_jsonb(e)||jsonb_build_object('id',e.id::text,'material_name',m.name) order by e.id desc),'[]') into items
 from (select * from public.cost_price_events where company_id=_company order by id desc limit 20) e
 left join public.cost_materials m on m.company_id=e.company_id and e.kind='material' and m.id::text=e.entity_key;
 return jsonb_build_object('company_id',_company,'user_id',auth.uid(),'cursor',cursor_id::text,'latest_observed_id',latest::text,'unread_count',unread::text,'items',items);
end $$;
revoke all on function public.list_price_notifications(uuid) from public,anon,authenticated;
grant execute on function public.list_price_notifications(uuid) to authenticated;

create function public.mark_price_notifications_read(_company uuid,_latest_observed_id bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare saved bigint; begin
 perform public._costing_lock(_company);
 if _latest_observed_id is null or _latest_observed_id<0 or _latest_observed_id>9007199254740991 then perform public._fail('INVALID_INPUT','رقم الإشعار غير صالح'); end if;
 if _latest_observed_id<>0 and not exists(select 1 from public.cost_price_events where company_id=_company and id=_latest_observed_id) then perform public._fail('INVALID_INPUT','الإشعار لا ينتمي لهذه الشركة'); end if;
 insert into public.price_notification_reads(company_id,user_id,last_read_event_id) values(_company,auth.uid(),_latest_observed_id)
 on conflict(company_id,user_id) do update set last_read_event_id=greatest(public.price_notification_reads.last_read_event_id,excluded.last_read_event_id)
 returning last_read_event_id into saved;
 return jsonb_build_object('company_id',_company,'user_id',auth.uid(),'cursor',saved::text);
end $$;
revoke all on function public.mark_price_notifications_read(uuid,bigint) from public,anon,authenticated;
grant execute on function public.mark_price_notifications_read(uuid,bigint) to authenticated;
notify pgrst,'reload schema';