-- ALREADY APPLIED / DO NOT REAPPLY. Root applied to the actual dedicated external backend.
-- Audit/application date: 2026-11-17 (Cairo); recorded version 20261116225949 (UTC).
-- Root used apply_migration: restrict_public_identity_sequence_privileges.
-- Exact reviewed executable body from 7ba749c8c88a27dcbbc207733052472cf12835c3 preserved.
-- Never apply to the inherited Lovable database or reapply historical migrations.
-- Only four named identity-sequence ACLs change; no default privileges change.
-- No nextval/setval, identity restart, table/function grants or data writes.
-- Applied as the audited owner; retained below for history, not execution.
begin;

do $preflight$
declare sequence_name text;
begin
  foreach sequence_name in array array[
    'audit_logs_id_seq', 'cost_price_events_id_seq',
    'sales_sale_no_seq', 'work_orders_order_no_seq'
  ] loop
    if not exists (
      select 1 from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid=c.relnamespace
      join pg_catalog.pg_roles r on r.oid=c.relowner
      where n.nspname='public' and c.relname=sequence_name
        and c.relkind='S' and r.rolname='postgres'
        and exists (select 1 from pg_catalog.pg_depend d
          where d.classid='pg_catalog.pg_class'::regclass and d.objid=c.oid
            and d.deptype='i')
    ) then
      raise exception 'Expected postgres-owned public identity sequence: %', sequence_name;
    end if;
  end loop;
end
$preflight$;

revoke all privileges on sequence
  public.audit_logs_id_seq,
  public.cost_price_events_id_seq,
  public.sales_sale_no_seq,
  public.work_orders_order_no_seq
from public, anon, authenticated;

commit;