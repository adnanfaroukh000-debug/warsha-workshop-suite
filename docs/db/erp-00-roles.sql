-- EXTERNAL REFERENCE ONLY. Not applied by Lovable. Run this file and COMMIT
-- separately before erp-01-foundations.sql uses the new enum labels.
-- Existing roles, data, price-list RPC and historical sales remain untouched.
begin;
alter type public.app_role add value if not exists 'sales';
alter type public.app_role add value if not exists 'technical';
alter type public.app_role add value if not exists 'purchasing';
alter type public.app_role add value if not exists 'quality';
alter type public.app_role add value if not exists 'delivery';
commit;