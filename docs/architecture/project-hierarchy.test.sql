-- Disposable local test. Run after project-hierarchy.sql.
begin;

create function pg_temp.assert_true(ok boolean, label text) returns void language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'FAIL: %', label; end if;
end $$;

create function pg_temp.expect_hint(stmt text, expected text) returns void language plpgsql as $$
declare hint text;
begin
  begin
    execute stmt;
  exception when sqlstate 'P0001' then
    get stacked diagnostics hint = PG_EXCEPTION_HINT;
    if hint = expected then return; end if;
    raise;
  end;
  raise exception 'Expected % from %', expected, stmt;
end $$;

do $test$
declare
  c uuid := gen_random_uuid(); foreign_company uuid := gen_random_uuid();
  o uuid := gen_random_uuid(); foreign_owner uuid := gen_random_uuid(); factory uuid := gen_random_uuid();
  parent uuid := gen_random_uuid(); other_parent uuid := gen_random_uuid(); child uuid := gen_random_uuid();
  foreign_parent uuid := gen_random_uuid(); invalid_child uuid := gen_random_uuid();
  child_request uuid := gen_random_uuid();
  items jsonb := '[{"item_key":1,"quantity":2,"cost_source":"unknown"}]';
  fp text; foreign_fp text; receipt jsonb; replay jsonb; roots jsonb; children jsonb; first_page jsonb;
begin
  insert into auth.users (id, email, email_confirmed_at) values
    (o, 'hierarchy-owner@project.invalid', now()),
    (foreign_owner, 'hierarchy-other@project.invalid', now()),
    (factory, 'hierarchy-factory@project.invalid', now());
  insert into public.companies (id, name, owner_user_id) values
    (c, 'Hierarchy fixture', o), (foreign_company, 'Other fixture', foreign_owner);
  insert into public.company_members (company_id, user_id, email, role, active) values
    (c, o, 'hierarchy-owner@project.invalid', 'owner', true),
    (c, factory, 'hierarchy-factory@project.invalid', 'factory', true),
    (foreign_company, foreign_owner, 'hierarchy-other@project.invalid', 'owner', true);

  perform pg_temp.assert_true(not has_function_privilege('anon',
    'public.create_subproject_revision(uuid,uuid,uuid,integer,uuid,text,text,text,jsonb,text)', 'execute')
    and not has_function_privilege('anon', 'public.list_project_scope(uuid,uuid,timestamptz,uuid,integer)', 'execute')
    and not has_column_privilege('authenticated', 'public.projects', 'parent_project_id', 'update'), 'anonymous and direct-write ACL');

  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub', foreign_owner::text, true);
  foreign_fp := public.preview_project(foreign_company, items)->>'fingerprint';
  perform public.save_project_revision(foreign_company, foreign_parent, 0, gen_random_uuid(), 'Foreign', null, null, items, foreign_fp);

  perform set_config('request.jwt.claim.sub', o::text, true);
  fp := public.preview_project(c, items)->>'fingerprint';
  perform public.save_project_revision(c, parent, 0, gen_random_uuid(), 'Main', null, null, items, fp);
  perform public.save_project_revision(c, other_parent, 0, gen_random_uuid(), 'Other root', null, null, items, fp);
  receipt := public.create_subproject_revision(c, parent, child, 0, child_request, 'Child', null, null, items, fp);
  replay := public.create_subproject_revision(c, parent, child, 0, child_request, 'Child', null, null, items, fp);
  perform pg_temp.assert_true(receipt->>'parent_project_id' = parent::text
    and replay->>'replayed' = 'true' and (receipt - 'replayed') = (replay - 'replayed'), 'child idempotency');

  roots := public.list_project_scope(c, null);
  children := public.list_project_scope(c, parent);
  perform pg_temp.assert_true(jsonb_array_length(roots) = 2 and not roots @> jsonb_build_array(jsonb_build_object('id', child))
    and jsonb_array_length(children) = 1 and children->0->>'id' = child::text
    and jsonb_array_length(public.list_project_scope(c, other_parent)) = 0
    and jsonb_array_length(public.list_projects(c)) = 3, 'root, child and existing all-project lists');
  first_page := public.list_project_scope(c, null, null, null, 1);
  perform pg_temp.assert_true(
    (public.list_project_scope(c, null, (first_page->0->>'updated_at')::timestamptz, (first_page->0->>'id')::uuid, 1)->0->>'id')
      = roots->1->>'id', 'scope cursor');

  perform public.save_project_revision(c, child, 1, gen_random_uuid(), 'Child revised', null, null, items, fp);
  perform pg_temp.assert_true(public.get_project_revision(c, child, 1)->>'parent_project_id' = parent::text
    and public.get_project_revision(c, child)->>'version' = '2'
    and public.get_project_revision(c, parent)->'parent_project_id' = 'null'::jsonb, 'link survives new revisions and historical reads');
  perform pg_temp.expect_hint(format('select public.create_subproject_revision(%L,%L,%L,0,%L,%L,null,null,%L,%L)',
    c, other_parent, child, child_request, 'Child', items, fp), 'CONFLICT');
  perform pg_temp.expect_hint(format('select public.create_subproject_revision(%L,%L,%L,0,%L,%L,null,null,%L,%L)',
    c, foreign_parent, invalid_child, gen_random_uuid(), 'Invalid', items, fp), 'NOT_FOUND');
  perform pg_temp.expect_hint(format('select public.create_subproject_revision(%L,%L,%L,0,%L,%L,null,null,%L,%L)',
    c, invalid_child, invalid_child, gen_random_uuid(), 'Invalid', items, fp), 'INVALID_INPUT');
  perform pg_temp.assert_true(not exists (select 1 from public.projects where company_id = c and id = invalid_child), 'failed create leaves no child');

  perform set_config('request.jwt.claim.sub', factory::text, true);
  perform pg_temp.expect_hint(format('select public.list_project_scope(%L,%L)', c, parent), 'FORBIDDEN');
  perform pg_temp.expect_hint(format('select public.create_subproject_revision(%L,%L,%L,0,%L,%L,null,null,%L,%L)',
    c, parent, invalid_child, gen_random_uuid(), 'Invalid', items, fp), 'FORBIDDEN');
end
$test$;

rollback;
