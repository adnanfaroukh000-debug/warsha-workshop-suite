-- ALREADY APPLIED by the user via external MCP. DO NOT REAPPLY.
-- Cairo date: 2026-11-15. Reference of the approved follow-up only.
-- Supersedes the historical selling baseline in costing-standalone.sql.
-- User-requested illustrative selling prices; no manufactured-cost data changed.
create or replace function public._costing_selling_baseline(k integer) returns bigint
language sql immutable set search_path='' as $$
 select (array[762,774,786,798,810,822,834,846,858,870,882,894,906,918,930,942,954,966,978,990,1002,1014,1026,1038,1050,1062]::bigint[])[k]*100
$$;
revoke all on function public._costing_selling_baseline(integer) from public,anon,authenticated;
notify pgrst,'reload schema';