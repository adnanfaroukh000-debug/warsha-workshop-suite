import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { OwnerTeam } from "./owner-team";
import { readTeam, changeTeamMember, type TeamMember } from "@/lib/team-activity";
import { inviteMember, listInvitations, updateCompany } from "@/lib/warsha-api";
vi.mock("@/components/app/app-shell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
const session = vi.hoisted(() => ({ isRealOwner: false, current: { company_name: "شركة خيالية" }, refreshCompanyName: vi.fn() }));
vi.mock("@/lib/session", () => ({ useSession: () => session }));
vi.mock("@/lib/team-activity", async original => ({ ...await original<typeof import("@/lib/team-activity")>(), readTeam: vi.fn(), changeTeamMember: vi.fn() }));
vi.mock("@/lib/warsha-api", () => ({ inviteMember: vi.fn(), listInvitations: vi.fn(), revokeInvitation: vi.fn(), setRolePreview: vi.fn(), updateCompany: vi.fn() }));
const employee: TeamMember = { id: "member", user_id: "worker", email: "worker@fixture.invalid", role: "factory", active: true, protected_owner: false, created_at: "2026-11-15T18:00:00Z", updated_at: "2026-11-15T18:00:00Z", last_seen_at: null, latest_action: null };
beforeEach(() => { vi.resetAllMocks(); vi.mocked(readTeam).mockResolvedValue({ observed_at: "2026-11-15T18:00:00Z", members: [employee] }); vi.mocked(listInvitations).mockResolvedValue([]); vi.mocked(changeTeamMember).mockResolvedValue(undefined); });
afterEach(cleanup);
function mount() { return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><OwnerTeam company="c" user="owner" role="owner" /></QueryClientProvider>); }
it("requires named confirmation and cancel does not revoke", async () => {
  mount(); fireEvent.click(await screen.findByRole("button", { name: "إلغاء الوصول" }));
  expect(screen.getByRole("dialog")).toHaveTextContent(employee.email);
  fireEvent.click(screen.getByRole("button", { name: "رجوع" }));
  expect(changeTeamMember).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "إلغاء الوصول" }));
  fireEvent.click(screen.getByRole("button", { name: "تأكيد إلغاء الوصول" }));
  await waitFor(() => expect(changeTeamMember).toHaveBeenCalledWith("c", employee, null));
});
it("closes stale conflict confirmation and requires fresh named reconfirmation without replay", async () => {
  vi.mocked(changeTeamMember).mockRejectedValueOnce(Object.assign(new Error("تغير السجل"), { code: "CONFLICT" }));
  mount(); fireEvent.click(await screen.findByRole("button", { name: "إلغاء الوصول" })); fireEvent.click(screen.getByRole("button", { name: "تأكيد إلغاء الوصول" }));
  const fresh = { ...employee, updated_at: "2026-11-15T18:05:00Z" };
  vi.mocked(readTeam).mockResolvedValue({ observed_at: fresh.updated_at, members: [fresh] });
  expect(await screen.findByRole("status")).toHaveTextContent("تغير السجل"); expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(changeTeamMember).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "إلغاء الوصول" }));
  expect(screen.getByRole("dialog")).toHaveTextContent(fresh.email);
  fireEvent.click(screen.getByRole("button", { name: "تأكيد إلغاء الوصول" }));
  await waitFor(() => expect(changeTeamMember).toHaveBeenLastCalledWith("c", fresh, null));
});
it("distinguishes committed revoke from failed readback", async () => {
  mount(); fireEvent.click(await screen.findByRole("button", { name: "إلغاء الوصول" }));
  vi.mocked(readTeam).mockRejectedValue(new Error("read failed"));
  fireEvent.click(screen.getByRole("button", { name: "تأكيد إلغاء الوصول" }));
  expect(await screen.findByRole("status")).toHaveTextContent("أُلغي وصول الموظف؛ لكن تعذّر تحديث القائمة");
  expect(changeTeamMember).toHaveBeenCalledTimes(1);
});
it("inactive re-invitation is deliberate and captures only selected email", async () => {
  vi.mocked(readTeam).mockResolvedValue({ observed_at: "2026-11-15T18:00:00Z", members: [{ ...employee, active: false }] });
  mount(); fireEvent.click(await screen.findByRole("button", { name: "دعوة جديدة" }));
  expect(inviteMember).not.toHaveBeenCalled();
  expect(screen.getByLabelText("بريد الموظف")).toHaveValue(employee.email);
  fireEvent.click(screen.getByRole("button", { name: "تسجيل الدعوة" }));
  await waitFor(() => expect(inviteMember).toHaveBeenCalledWith("c", employee.email, "factory"));
});
it("ignores old tenant callbacks after unmount", async () => {
  let resolve: (() => void) | undefined;
  vi.mocked(changeTeamMember).mockImplementation(() => new Promise<void>(r => { resolve = r; }));
  const view = mount(); fireEvent.click(await screen.findByRole("button", { name: "إلغاء الوصول" })); fireEvent.click(screen.getByRole("button", { name: "تأكيد إلغاء الوصول" }));
  view.unmount(); resolve?.(); await new Promise(r => setTimeout(r, 20));
  expect(readTeam).toHaveBeenCalledTimes(1);
});
it("missing owner feed blocks invitation mutation instead of falling back to legacy writes", async () => {
  vi.mocked(readTeam).mockRejectedValue(new Error("missing pending RPC"));
  mount(); await screen.findByText("تعذّر تحديث الفريق؛ لا نعرض قائمة قديمة باعتبارها مؤكدة.");
  expect(screen.getByRole("button", { name: "تسجيل الدعوة" })).toBeDisabled();
  expect(inviteMember).not.toHaveBeenCalled();
});
it('owner rename reads back after save and reports committed readback failure without replay',async()=>{
 session.refreshCompanyName.mockRejectedValueOnce(new Error('readback failed'));
 mount(); await screen.findByRole('button',{name:'إلغاء الوصول'});
 fireEvent.change(screen.getByLabelText('اسم الشركة'),{target:{value:'اسم جديد'}});
 fireEvent.click(screen.getByRole('button',{name:'حفظ اسم الشركة'}));
 expect(await screen.findByRole('status')).toHaveTextContent('حُفظ اسم الشركة؛ تعذّر تحديث الاسم المعروض فقط');
 expect(updateCompany).toHaveBeenCalledExactlyOnceWith('c','اسم جديد');
 expect(session.refreshCompanyName).toHaveBeenCalledTimes(1);
});