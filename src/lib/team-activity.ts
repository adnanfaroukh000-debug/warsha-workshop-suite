import { externalSupabase } from "@/integrations/external/client";
import { safeError } from "@/lib/safe-errors";
import { ROLE_LABELS, type AppRole } from "@/lib/warsha-types";
export type BusinessAction = {
  action: string;
  entity: string;
  entity_id: string | null;
  entity_name: string | null;
  created_at: string;
};
export type TeamMember = {
  id: string;
  user_id: string;
  email: string;
  role: AppRole;
  active: boolean;
  protected_owner: boolean;
  created_at: string;
  updated_at: string;
  last_seen_at: string | null;
  latest_action: BusinessAction | null;
};
export type TeamFeed = { observed_at: string; members: TeamMember[] };
export type TeamRosterMember = Pick<
  TeamMember,
  "id" | "email" | "role" | "active"
>;
export type Heartbeat = {
  company_id: string;
  user_id: string;
  role: AppRole;
  effective_role: AppRole;
  membership_revision: string;
  server_time: string;
};
export const teamKey = (company: string, user: string, role: string) =>
  ["owner-team", company, user, role] as const;
export const ACTION_LABELS: Record<string, string> = {
  "pdf_import.committed": "استيراد أسعار وتكاليف من PDF",
  "cost_material.saved": "حفظ خامة في دليل التكلفة",
  "cost_material.deleted": "مسح خامة من دليل التكلفة",
  "piece_cost.saved": "حفظ تفاصيل تكلفة قطعة",
  "price_list.price_updated": "حفظ سعر بيع قطعة",
  "invitation.created": "دعوة موظف",
  "invitation.accepted": "قبول دعوة",
  "invitation.revoked": "إلغاء دعوة",
  "member.role_changed": "تغيير دور موظف",
  "member.revoked": "إلغاء وصول موظف",
  "company.renamed": "تغيير اسم الشركة",
};
export function approximatelyOnline(
  lastSeen: string | null,
  observed: string,
): boolean {
  if (!lastSeen) return false;
  const delta = Date.parse(observed) - Date.parse(lastSeen);
  return Number.isFinite(delta) && delta >= 0 && delta <= 120_000;
}
export async function readTeam(
  company: string,
  signal?: AbortSignal,
): Promise<TeamFeed> {
  const request = externalSupabase.rpc("owner_team_activity", {
    _company: company,
  });
  const { data, error } = await (signal
    ? request.abortSignal(signal)
    : request);
  if (error) throw safeError(error);
  if (
    !data ||
    !Array.isArray(data.members) ||
    typeof data.observed_at !== "string"
  )
    throw new Error("تعذّر قراءة الفريق");
  return data as TeamFeed;
}
export async function readAdminTeam(
  company: string,
  signal?: AbortSignal,
): Promise<TeamRosterMember[]> {
  const request = externalSupabase.rpc("admin_team_roster", {
    _company: company,
  });
  const { data, error } = await (signal
    ? request.abortSignal(signal)
    : request);
  if (error) throw safeError(error);
  if (data?.company_id !== company || !Array.isArray(data.members))
    throw new Error("تعذّر قراءة الفريق");
  return data.members.map((member: TeamRosterMember) => {
    if (
      !member ||
      typeof member.id !== "string" ||
      typeof member.email !== "string" ||
      !Object.hasOwn(ROLE_LABELS, member.role) ||
      typeof member.active !== "boolean"
    ) {
      throw new Error("تعذّر قراءة الفريق");
    }
    return {
      id: member.id,
      email: member.email,
      role: member.role,
      active: member.active,
    };
  });
}
export async function heartbeat(company: string): Promise<Heartbeat> {
  const { data, error } = await externalSupabase.rpc("membership_heartbeat", {
    _company: company,
  });
  // While the reviewed migration is pending, revalidate existing membership read-only.
  // Do not manufacture presence or call bootstrap (which may accept an invitation).
  if (error?.code === "PGRST202") {
    const { data: identity, error: identityError } =
      await externalSupabase.auth.getUser();
    if (identityError) {
      if ([401, 403].includes(identityError.status ?? 0))
        throw safeError({ hint: "NOT_AUTHENTICATED" });
      throw safeError(identityError);
    }
    if (!identity.user) throw safeError({ hint: "NOT_AUTHENTICATED" });
    const { data: m, error: readError } = await externalSupabase
      .from("company_members")
      .select("company_id,user_id,role,preview_role,updated_at,active")
      .eq("company_id", company)
      .eq("user_id", identity.user.id)
      .maybeSingle();
    if (readError) throw safeError(readError);
    if (!m?.active) throw safeError({ hint: "FORBIDDEN" });
    return {
      company_id: company,
      user_id: m.user_id,
      role: m.role,
      effective_role: m.role === "owner" ? (m.preview_role ?? m.role) : m.role,
      membership_revision: m.updated_at,
      server_time: "",
    };
  }
  if (error) throw safeError(error);
  if (data && data.company_id !== company)
    throw Object.assign(new Error("تعذّر التحقق من الهوية"), {
      code: "IDENTITY_MISMATCH",
    });
  if (
    !data ||
    typeof data.user_id !== "string" ||
    typeof data.membership_revision !== "string" ||
    !Object.hasOwn(ROLE_LABELS, data.effective_role)
  )
    throw new Error("تعذّر التحقق من العضوية");
  return data as Heartbeat;
}
export async function changeTeamMember(
  company: string,
  member: TeamMember,
  role: AppRole | null,
) {
  const { error } = await externalSupabase.rpc(
    role ? "team_change_member" : "team_revoke_member",
    {
      _company: company,
      _user: member.user_id,
      _expected_updated_at: member.updated_at,
      ...(role ? { _role: role } : {}),
    },
  );
  if (error) throw safeError(error);
}
