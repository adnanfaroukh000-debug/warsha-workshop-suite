-- EXTERNAL REFERENCE ONLY. Scoped replacement of actual supplied helper bodies.
-- No grants/signatures/owner-preview behavior changed. No auth settings changed.
begin;
create function public._confirmed_actor() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u where u.id=auth.uid()
 and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
 and (u.banned_until is null or u.banned_until<=clock_timestamp()))
$$;
revoke all on function public._confirmed_actor() from public,anon,authenticated;
create or replace function public.current_company_role(_company uuid)
returns public.app_role language sql stable security definer set search_path='' as $$
 select case when m.role='owner' and m.preview_role is not null then m.preview_role else m.role end
 from public.company_members m where m.company_id=_company and m.user_id=auth.uid()
 and m.active and public._confirmed_actor()
$$;
create or replace function public.is_company_member(_company uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select public._confirmed_actor() and exists(select 1 from public.company_members m
 where m.company_id=_company and m.user_id=auth.uid() and m.active)
$$;
create or replace function public._require_role(_company uuid,_roles public.app_role[])
returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then perform public._fail('NOT_AUTHENTICATED','يجب تسجيل الدخول أولاً'); end if;
 if not public._confirmed_actor() or _company is null or not public.has_company_role(_company,_roles) then
 perform public._fail('FORBIDDEN','ليست لديك صلاحية لتنفيذ هذا الإجراء'); end if;
end $$;
-- CREATE OR REPLACE retains actual existing EXECUTE ACLs. Helpers remain private.
commit;