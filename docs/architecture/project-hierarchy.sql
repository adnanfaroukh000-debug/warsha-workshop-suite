-- External database follow-up. Apply after projects-cost-reports.sql and the committed team-admin-role.sql.
-- Existing projects have no parent. A child is linked in the same transaction as its first revision.
begin;

alter table public.projects
  add column parent_project_id uuid,
  add constraint projects_parent_same_company foreign key (company_id, parent_project_id)
    references public.projects (company_id, id),
  add constraint projects_parent_not_self check (parent_project_id <> id);

create index projects_by_parent_recent
  on public.projects (company_id, parent_project_id, updated_at desc, id desc);

-- Keep list_projects unchanged for callers such as the Jotun project selector.
create function public.list_project_scope(
  _company uuid, _parent uuid, _before_at timestamptz default null,
  _before_id uuid default null, _limit integer default 50
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_role(_company, array['owner', 'accountant', 'manager']::public.app_role[]);
  if _limit is null or _limit not between 1 and 100 or ((_before_at is null) <> (_before_id is null)) then
    perform public._fail('INVALID_INPUT', 'حد القائمة غير صالح');
  end if;
  if _parent is not null and not exists (
    select 1 from public.projects where company_id = _company and id = _parent
  ) then
    perform public._fail('NOT_FOUND', 'المشروع الرئيسي غير موجود');
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'version', p.version, 'updated_at', p.updated_at, 'name', r.name,
      'supplier_key', r.supplier_key, 'line_count', jsonb_array_length(r.lines),
      'cost_total_piastres', r.cost_total_piastres, 'cost_known_piastres', r.cost_known_piastres,
      'cost_unknown_count', r.cost_unknown_count, 'selling_total_piastres', r.selling_total_piastres,
      'selling_known_piastres', r.selling_known_piastres, 'selling_unknown_count', r.selling_unknown_count
    ) order by p.updated_at desc, p.id desc)
    from (
      select x.company_id, x.id, x.version, x.updated_at
      from public.projects x
      where x.company_id = _company
        and ((x.parent_project_id is null and _parent is null) or x.parent_project_id = _parent)
        and (_before_at is null or (x.updated_at, x.id) < (_before_at, _before_id))
      order by x.updated_at desc, x.id desc limit _limit
    ) p
    join public.project_revisions r on r.company_id = p.company_id and r.project_id = p.id and r.version = p.version
  ), '[]'::jsonb);
end $$;

create function public.create_subproject_revision(
  _company uuid, _parent uuid, _project uuid, _expected_version integer,
  _request uuid, _name text, _notes text, _supplier text, _lines jsonb, _fingerprint text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  existing_parent uuid;
  receipt jsonb;
begin
  perform public._costing_lock(_company);
  if _parent is null or _project is null or _parent = _project or _expected_version is distinct from 0 then
    perform public._fail('INVALID_INPUT', 'بيانات المشروع الفرعي غير صالحة');
  end if;
  if not exists (select 1 from public.projects where company_id = _company and id = _parent) then
    perform public._fail('NOT_FOUND', 'المشروع الرئيسي غير موجود');
  end if;
  select parent_project_id into existing_parent
  from public.projects where company_id = _company and id = _project;
  if found and existing_parent is distinct from _parent then
    perform public._fail('CONFLICT', 'المشروع محفوظ بالفعل تحت مشروع رئيسي مختلف');
  end if;

  receipt := public.save_project_revision(
    _company, _project, _expected_version, _request, _name, _notes, _supplier, _lines, _fingerprint
  );
  if existing_parent is null then
    update public.projects set parent_project_id = _parent
    where company_id = _company and id = _project;
  end if;
  return receipt || jsonb_build_object('parent_project_id', _parent);
end $$;

-- Extend detail reads with the parent while preserving the existing RPC signature and ACL.
create or replace function public.get_project_revision(
  _company uuid, _project uuid, _version integer default null
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  revision public.project_revisions;
  head public.projects;
begin
  perform public._require_role(_company, array['owner', 'accountant', 'manager']::public.app_role[]);
  select * into head from public.projects where company_id = _company and id = _project;
  if not found then perform public._fail('NOT_FOUND', 'المشروع غير موجود'); end if;
  select * into revision from public.project_revisions
  where company_id = _company and project_id = _project and version = coalesce(_version, head.version);
  if not found then perform public._fail('NOT_FOUND', 'الإصدار غير موجود'); end if;
  return public._project_revision_json(revision) || jsonb_build_object(
    'head_version', head.version, 'parent_project_id', head.parent_project_id,
    'history', (select jsonb_agg(jsonb_build_object(
      'version', h.version, 'created_at', h.created_at, 'name', h.name
    ) order by h.version desc)
    from (select version, created_at, name from public.project_revisions
      where company_id = _company and project_id = _project order by version desc limit 100) h)
  );
end $$;

revoke all on function public.list_project_scope(uuid, uuid, timestamptz, uuid, integer),
  public.create_subproject_revision(uuid, uuid, uuid, integer, uuid, text, text, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.list_project_scope(uuid, uuid, timestamptz, uuid, integer),
  public.create_subproject_revision(uuid, uuid, uuid, integer, uuid, text, text, text, jsonb, text)
  to authenticated;

commit;
