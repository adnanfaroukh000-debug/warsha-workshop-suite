-- External database only. Requires the committed team-admin-role.sql.
begin;

-- The roster deliberately contains no financial or activity data.
create function public.admin_team_roster(_company uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_role(_company, array['admin']::public.app_role[]);
  return jsonb_build_object(
    'company_id', _company,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.user_id, 'email', m.email, 'role', m.role, 'active', m.active)
        order by m.active desc, m.email, m.user_id)
      from public.company_members m where m.company_id = _company
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.admin_team_roster(uuid) from public, anon, authenticated;
grant execute on function public.admin_team_roster(uuid) to authenticated;

commit;
