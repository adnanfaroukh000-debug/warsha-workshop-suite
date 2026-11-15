-- ALREADY APPLIED externally by user via MCP, Cairo 2026-11-15. DO NOT REAPPLY.
-- Migration: version_checked_unreferenced_cost_material_deletion; exact 691918ee body.
-- User reports exact rollback suite PASS and ACL verified; reference only, no agent application.
-- Requires core + price-list + costing + fictional + notifications; no ERP.
-- Unreferenced mistaken inputs only. Historical revisions, events and cursors untouched.
create function public.delete_cost_material(_company uuid,_id uuid,_expected_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare material public.cost_materials; begin
 perform public._costing_lock(_company);
 if _id is null or _expected_version is null or _expected_version<1 then
  perform public._fail('INVALID_INPUT','بيانات الحذف غير صالحة');
 end if;
 select * into material from public.cost_materials where company_id=_company and id=_id for update;
 if not found then perform public._fail('NOT_FOUND','الخامة غير موجودة؛ حدّث القائمة'); end if;
 if material.version<>_expected_version then perform public._fail('CONFLICT','الخامة تغيرت؛ حدّث القائمة'); end if;
 if exists(select 1 from public.piece_cost_revisions r, jsonb_array_elements(r.lines) l
  where r.company_id=_company and l->>'material_id'=_id::text) then
  perform public._fail('MATERIAL_REFERENCED','الخامة مرتبطة بتكاليف محفوظة؛ صحّح الاسم أو السعر أو أضف خامة جديدة');
 end if;
 delete from public.cost_materials where company_id=_company and id=_id and version=_expected_version;
 if not found then perform public._fail('CONFLICT','الخامة تغيرت؛ حدّث القائمة'); end if;
 perform public._audit(_company,'cost_material.deleted','cost_material',_id::text,jsonb_build_object('version',_expected_version));
 return jsonb_build_object('company_id',_company,'id',_id,'deleted',true);
end $$;
revoke all on function public.delete_cost_material(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.delete_cost_material(uuid,uuid,integer) to authenticated;
-- Existing table remains SELECT-only for authenticated. No new table/grant or cascades.
notify pgrst,'reload schema';