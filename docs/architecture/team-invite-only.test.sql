-- Disposable PostgreSQL regression test. Run after the role, invitation and project SQL.
begin;

create function pg_temp.assert_true(ok boolean, label text) returns void language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'FAIL: %', label; end if;
end $$;

create function pg_temp.expect_forbidden(stmt text) returns void language plpgsql as $$
declare hint text;
begin
  begin
    execute stmt;
  exception when sqlstate 'P0001' then
    get stacked diagnostics hint = PG_EXCEPTION_HINT;
    if hint = 'FORBIDDEN' then return; end if;
    raise;
  end;
  raise exception 'Expected FORBIDDEN from %', stmt;
end $$;

do $test$
declare
  company uuid := gen_random_uuid();
  other_company uuid := gen_random_uuid();
  owner_user uuid := gen_random_uuid();
  other_owner uuid := gen_random_uuid();
  admin_user uuid := gen_random_uuid();
  staff_user uuid := gen_random_uuid();
  uninvited_user uuid := gen_random_uuid();
  target jsonb := '{"user":{"email":"   INVITED-ADMIN@fixture.invalid  "}}';
  staff_target jsonb := '{"user":{"email":"invited-staff@fixture.invalid"}}';
  boot jsonb;
  roster jsonb;
  events jsonb;
begin
  insert into auth.users(id,email,email_confirmed_at) values
    (owner_user,'inviting-owner@fixture.invalid',now()),
    (other_owner,'other-owner@fixture.invalid',now()),
    (admin_user,'invited-admin@fixture.invalid',null),
    (staff_user,'invited-staff@fixture.invalid',now()),
    (uninvited_user,'uninvited@fixture.invalid',now());
  insert into public.companies(id,name,owner_user_id) values
    (company,'Invitation fixture',owner_user), (other_company,'Other company',other_owner);
  insert into public.company_members(company_id,user_id,email,role) values
    (company,owner_user,'inviting-owner@fixture.invalid','owner'),
    (other_company,other_owner,'other-owner@fixture.invalid','owner');
  perform public._audit(company,'test.financial','project','test','{"amount": 100}');
  perform public._audit(other_company,'test.foreign','project','test','{"amount": 200}');

  perform pg_temp.assert_true(
    not has_function_privilege('authenticated','public.require_signup_invitation(jsonb)','EXECUTE')
    and not has_function_privilege('anon','public.require_signup_invitation(jsonb)','EXECUTE')
    and has_function_privilege('supabase_auth_admin','public.require_signup_invitation(jsonb)','EXECUTE'),
    'only the Auth service can call the signup hook');

  execute 'set local role supabase_auth_admin';
  perform pg_temp.assert_true(public.require_signup_invitation(target)->'error'->>'http_code' = '403', 'uninvited signup');
  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub', owner_user::text, true);
  perform public.invite_member(company,'invited-admin@fixture.invalid','admin');

  execute 'set local role supabase_auth_admin';
  perform pg_temp.assert_true(public.require_signup_invitation(target) = '{}'::jsonb,'normalized invited email can sign up');
  perform pg_temp.assert_true(
    public.require_signup_invitation(jsonb_set(target,'{user,is_anonymous}','true'))->'error'->>'http_code' = '403',
    'anonymous signup cannot take an invitation');

  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub', admin_user::text, true);
  boot := public.bootstrap_session();
  perform pg_temp.assert_true(boot->>'email_verified' = 'false' and boot->'memberships' = '[]'::jsonb, 'account needs confirmed email');
  execute 'reset role';
  update auth.users set email_confirmed_at = now() where id = admin_user;
  execute 'set local role authenticated';
  boot := public.bootstrap_session();
  perform pg_temp.assert_true(boot->'memberships'->0->>'role' = 'admin', 'assigned admin role comes from the invitation');
  roster := public.admin_team_roster(company);
  perform pg_temp.assert_true(jsonb_array_length(roster->'members') = 2
    and (select count(*) from jsonb_object_keys(roster->'members'->0)) = 4, 'limited company roster');
  perform pg_temp.expect_forbidden(format('select public.admin_team_roster(%L)', other_company));
  perform pg_temp.expect_forbidden(format('select public.invite_member(%L,%L,%L)', company,'unexpected@fixture.invalid','accountant'));
  perform pg_temp.expect_forbidden(format('select public.invite_member(%L,%L,%L)', company,'unexpected@fixture.invalid','admin'));
  perform public.invite_member(company,'invited-staff@fixture.invalid','viewer');

  execute 'set local role supabase_auth_admin';
  perform pg_temp.assert_true(public.require_signup_invitation(staff_target) = '{}'::jsonb,'authorized admin invite');
  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub', uninvited_user::text, true);
  perform pg_temp.assert_true(public.bootstrap_session()->'memberships' = '[]'::jsonb, 'existing uninvited account cannot join');
  perform pg_temp.expect_forbidden(format('select public.admin_team_roster(%L)', company));

  perform set_config('request.jwt.claim.sub', staff_user::text, true);
  perform pg_temp.assert_true(public.bootstrap_session()->'memberships'->0->>'role' = 'viewer', 'viewer accepted assigned role');
  perform pg_temp.expect_forbidden(format('select public.list_project_scope(%L,null)', company));
  perform pg_temp.expect_forbidden(format('select public.auditor_activity(%L)', company));
  perform pg_temp.expect_forbidden(format('select public.invite_member(%L,%L,%L)', company,'other@fixture.invalid','viewer'));

  perform set_config('request.jwt.claim.sub', owner_user::text, true);
  perform public.update_member_role(company, staff_user, 'auditor');
  perform pg_temp.assert_true(
    (select role = 'viewer' from public.company_members where company_id = company and user_id = staff_user)
    and exists (select 1 from public.invitations where company_id = company and role_change_user_id = staff_user and status = 'pending' and role = 'auditor'),
    'changing access records an invitation before changing membership');
  execute 'set local role supabase_auth_admin';
  perform pg_temp.assert_true(public.require_signup_invitation(staff_target)->'error'->>'http_code' = '403','a role change is not a signup invite');
  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub', staff_user::text, true);
  perform pg_temp.assert_true(public.bootstrap_session()->'memberships'->0->>'role' = 'auditor','verified existing member activates new role');
  events := public.auditor_activity(company);
  perform pg_temp.assert_true(jsonb_array_length(events) > 0
    and not exists (select 1 from jsonb_array_elements(events) event where event ? 'details' or event ? 'entity_id')
    and not exists (select 1 from public.audit_logs where company_id = company), 'auditor sees metadata only');
  perform pg_temp.expect_forbidden(format('select public.auditor_activity(%L)', other_company));

  perform set_config('request.jwt.claim.sub', owner_user::text, true);
  perform public.update_member_role(company, staff_user, 'manager');
  perform set_config('request.jwt.claim.sub', staff_user::text, true);
  perform pg_temp.assert_true(public.bootstrap_session()->'memberships'->0->>'role' = 'manager','manager assigned through invitation');
  perform pg_temp.assert_true(public.list_project_scope(company,null) = '[]'::jsonb,'manager can read project list');
  perform pg_temp.expect_forbidden(format('select public.preview_project(%L,%L)', company,'[]'));
  perform pg_temp.expect_forbidden(format('select public.list_project_scope(%L,null)', other_company));
end
$test$;

rollback;
