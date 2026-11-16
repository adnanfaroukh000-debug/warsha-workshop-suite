-- POST-PATCH verification, privileged postgres session only.
-- May be reviewed/run by root externally AFTER the narrow patch.
-- Real sequences: catalog/privilege inspection ONLY; never nextval/setval.
-- All advancing calls use new disposable objects created in this rollback.
-- Auth identity below is synthetic; this is not actual app RPC/E2E testing.
begin;

create function pg_temp.sequence_assert(ok boolean, label text)
returns void language plpgsql as $$ begin
  if ok is distinct from true then raise exception 'FAIL: %', label; end if;
end $$;
create function pg_temp.sequence_denied(statement text)
returns void language plpgsql as $$ begin
  begin execute statement;
  exception when insufficient_privilege then return;
  end;
  raise exception 'FAIL: expected SQLSTATE 42501: %', statement;
end $$;

do $acl$
declare sequence_name text; actor text; privilege_name text; sequence_id regclass;
begin
  perform pg_temp.sequence_assert((
    select array_agg(c.relname::text order by c.relname)=array[
      'audit_logs_id_seq','cost_price_events_id_seq',
      'sales_sale_no_seq','work_orders_order_no_seq']
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    join pg_catalog.pg_roles r on r.oid=c.relowner
    where n.nspname='public' and c.relkind='S' and r.rolname='postgres'
      and exists (select 1 from pg_catalog.pg_depend d
        where d.classid='pg_catalog.pg_class'::regclass and d.objid=c.oid and d.deptype='i')
  ), 'exact four audited public postgres-owned identity sequences');
  foreach sequence_name in array array[
    'audit_logs_id_seq','cost_price_events_id_seq',
    'sales_sale_no_seq','work_orders_order_no_seq'
  ] loop
    sequence_id:=('public.'||sequence_name)::regclass;
    perform pg_temp.sequence_assert(not exists (
      select 1 from pg_catalog.pg_class c,
        lateral pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('S',c.relowner))) a
      where c.oid=sequence_id and a.grantee=0
    ), sequence_name||': no PUBLIC grant');
    foreach privilege_name in array array['USAGE','SELECT','UPDATE'] loop
      foreach actor in array array['anon','authenticated'] loop
        perform pg_temp.sequence_assert(
          not pg_catalog.has_sequence_privilege(actor,sequence_id,privilege_name),
          sequence_name||': effective '||actor||' '||privilege_name||' false');
      end loop;
      foreach actor in array array['postgres','service_role'] loop
        perform pg_temp.sequence_assert(
          pg_catalog.has_sequence_privilege(actor,sequence_id,privilege_name),
          sequence_name||': retained '||actor||' '||privilege_name);
      end loop;
    end loop;
  end loop;
end
$acl$;

-- Fail on name collision; never drop/replace any pre-existing object.
create schema sequence_acl_disposable authorization postgres;
grant usage on schema sequence_acl_disposable to anon, authenticated, service_role;
create table sequence_acl_disposable.writer_rows (
  id bigint generated always as identity primary key,
  written_by name not null
);
create table sequence_acl_disposable.audit_rows (
  id bigint generated always as identity primary key,
  writer_id bigint not null
);
grant select on sequence_acl_disposable.writer_rows, sequence_acl_disposable.audit_rows to authenticated;
grant all on sequence sequence_acl_disposable.writer_rows_id_seq,
  sequence_acl_disposable.audit_rows_id_seq to service_role;
revoke all on sequence sequence_acl_disposable.writer_rows_id_seq,
  sequence_acl_disposable.audit_rows_id_seq from public, anon, authenticated;

create function sequence_acl_disposable.audit_writer()
returns trigger language plpgsql security definer set search_path='' as $$ begin
  insert into sequence_acl_disposable.audit_rows(writer_id) values(new.id);
  return new;
end $$;
revoke all on function sequence_acl_disposable.audit_writer() from public, anon, authenticated;
create trigger audit_writer after insert on sequence_acl_disposable.writer_rows
for each row execute function sequence_acl_disposable.audit_writer();

create function sequence_acl_disposable.protected_writer()
returns bigint language plpgsql security definer set search_path='' as $$
declare result bigint;
begin
  if coalesce(current_setting('request.jwt.claim.sub',true),'')
    <> '00000000-0000-4000-8000-000000000001'
    or current_setting('role',true)<>'authenticated' then
    raise exception 'Synthetic verified actor required' using errcode='42501';
  end if;
  insert into sequence_acl_disposable.writer_rows(written_by)
    values(current_user) returning id into result;
  return result;
end $$;
revoke all on function sequence_acl_disposable.protected_writer() from public;
-- anon EXECUTE here deliberately exercises the guard, unlike production ACLs.
grant execute on function sequence_acl_disposable.protected_writer() to anon, authenticated;

select pg_temp.sequence_assert((select count(*)=2 from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid=p.pronamespace
  join pg_catalog.pg_roles r on r.oid=p.proowner
  where n.nspname='sequence_acl_disposable' and p.prosecdef and r.rolname='postgres'),
  'both disposable writer/trigger are postgres-owned SECURITY DEFINER');

select set_config('request.jwt.claim.sub','',true);
set local role anon;
select pg_temp.sequence_denied('select sequence_acl_disposable.protected_writer()');
reset role;
set local role authenticated;
select pg_temp.sequence_denied('select sequence_acl_disposable.protected_writer()');
reset role;

do $direct$
declare actor text; sequence_name text;
begin
  foreach actor in array array['anon','authenticated'] loop
    execute format('set local role %I',actor);
    foreach sequence_name in array array['writer_rows_id_seq','audit_rows_id_seq'] loop
      perform pg_temp.sequence_denied(format('select nextval(%L)', 'sequence_acl_disposable.'||sequence_name));
      perform pg_temp.sequence_denied(format('select currval(%L)', 'sequence_acl_disposable.'||sequence_name));
      perform pg_temp.sequence_denied(format('select setval(%L,99)', 'sequence_acl_disposable.'||sequence_name));
      perform pg_temp.sequence_denied(format('select last_value from sequence_acl_disposable.%I',sequence_name));
    end loop;
    perform pg_temp.sequence_denied('insert into sequence_acl_disposable.writer_rows(written_by) values(current_user)');
    execute 'reset role';
  end loop;
end
$direct$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
set local role authenticated;
select pg_temp.sequence_assert(sequence_acl_disposable.protected_writer()=1,
  'authorized definer writer allocates identity despite caller sequence denial');
select pg_temp.sequence_assert((select count(*)=1 and min(id)=1 and min(written_by::text)='postgres'
  from sequence_acl_disposable.writer_rows), 'writer executes as postgres; exactly one row');
select pg_temp.sequence_assert((select count(*)=1 and min(id)=1 and min(writer_id)=1
  from sequence_acl_disposable.audit_rows), 'protected definer trigger allocates audit identity');
reset role;
set local role service_role;
select pg_temp.sequence_assert(nextval('sequence_acl_disposable.writer_rows_id_seq')=2,
  'retained service_role disposable writer sequence access');
select pg_temp.sequence_assert(nextval('sequence_acl_disposable.audit_rows_id_seq')=2,
  'retained service_role disposable audit sequence access');
reset role;

rollback;