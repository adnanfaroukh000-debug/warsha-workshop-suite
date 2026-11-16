-- LOCAL ONLY: run in a fresh disposable PostgreSQL database as postgres.
-- NEVER run this fixture setup on the actual external or inherited backend.
-- psql -X -v ON_ERROR_STOP=1 -f docs/architecture/sequence-acl-hardening.local.test.sql
-- Supply an explicit local socket/port; never rely on managed PG* defaults.
\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create role service_role;
create table public.audit_logs(id bigint generated always as identity);
create table public.cost_price_events(id bigint generated always as identity);
create table public.sales(sale_no bigint generated always as identity);
create table public.work_orders(order_no bigint generated always as identity);
grant all on sequence public.audit_logs_id_seq, public.cost_price_events_id_seq,
  public.sales_sale_no_seq, public.work_orders_order_no_seq to anon, authenticated, service_role;

create sequence public.unrelated_sequence;
grant all on sequence public.unrelated_sequence to anon, authenticated, service_role;
grant select on public.audit_logs to authenticated;
create function public.unrelated_function() returns integer language sql as 'select 7';
create temp table before_objects as select oid,relacl,relowner from pg_class where relnamespace='public'::regnamespace;
create temp table before_functions as select oid,proacl,proowner from pg_proc where pronamespace='public'::regnamespace;
create temp table before_defaults as select * from pg_default_acl;
create temp table before_sequences as select * from pg_sequences where schemaname='public';
create temp table before_grants as select c.oid,a.* from pg_class c, lateral aclexplode(c.relacl) a
  where c.relkind='S' and c.relname<>'unrelated_sequence' and c.relnamespace='public'::regnamespace;

\ir sequence-acl-hardening.sql
-- Repeated narrow revocation is idempotent; no historical migration applied.
\ir sequence-acl-hardening.sql
\ir sequence-acl-hardening.test.sql

do $$ begin
  if exists(select oid,relacl,relowner from pg_class where oid in(select oid from before_objects)
    and (relkind<>'S' or relname='unrelated_sequence') except select oid,relacl,relowner from before_objects)
    then raise exception 'Unrelated/table object changed'; end if;
  if exists(select oid,proacl,proowner from pg_proc where pronamespace='public'::regnamespace
    except select * from before_functions) then raise exception 'Function ACL changed'; end if;
  if exists(select * from pg_default_acl except select * from before_defaults)
    then raise exception 'Default ACL changed'; end if;
  if exists(select * from pg_sequences where schemaname='public' except select * from before_sequences)
    then raise exception 'Sequence attributes/current state changed'; end if;
  if exists(select c.oid,a.* from pg_class c, lateral aclexplode(c.relacl) a
    where c.relkind='S' and c.relname<>'unrelated_sequence' and c.relnamespace='public'::regnamespace
    except select * from before_grants where grantee not in(0,
      (select oid from pg_roles where rolname='anon'),(select oid from pg_roles where rolname='authenticated')))
    or exists(select * from before_grants where grantee not in(0,
      (select oid from pg_roles where rolname='anon'),(select oid from pg_roles where rolname='authenticated'))
    except select c.oid,a.* from pg_class c, lateral aclexplode(c.relacl) a
      where c.relkind='S' and c.relname<>'unrelated_sequence' and c.relnamespace='public'::regnamespace)
    then raise exception 'ACL delta differs from requested revocations'; end if;
  if to_regnamespace('sequence_acl_disposable') is not null
    then raise exception 'Disposable objects survived rollback'; end if;
  raise notice 'PASS: exact ACL delta; unrelated objects/defaults/functions/tables/sequence states preserved; rollback cleanup';
end $$;