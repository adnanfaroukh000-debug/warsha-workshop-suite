-- External database only. Apply and commit before team-admin-roster.sql.
alter type public.app_role add value if not exists 'admin';
alter type public.app_role add value if not exists 'manager';
alter type public.app_role add value if not exists 'auditor';
alter type public.app_role add value if not exists 'viewer';
