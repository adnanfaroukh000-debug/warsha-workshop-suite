import { beforeEach, expect, it, vi } from "vitest";
import { deleteCostMaterial } from "./piece-cost-api";
import { externalSupabase } from "@/integrations/external/client";
vi.mock("@/integrations/external/client", () => ({
  externalSupabase: { rpc: vi.fn() },
}));
beforeEach(() => vi.clearAllMocks());
it("requires exact company/id/deleted acknowledgement and passes expected version", async () => {
  vi.mocked(externalSupabase.rpc).mockResolvedValue({
    data: { company_id: "c", id: "m", deleted: true },
    error: null,
  } as never);
  await expect(deleteCostMaterial("c", "m", 3)).resolves.toBeUndefined();
  expect(externalSupabase.rpc).toHaveBeenCalledExactlyOnceWith(
    "delete_cost_material",
    { _company: "c", _id: "m", _expected_version: 3 },
  );
});
it.each([
  { company_id: "other", id: "m", deleted: true },
  { company_id: "c", id: "foreign", deleted: true },
  { company_id: "c", id: "m", deleted: false },
])("rejects wrong acknowledgement %j", async (data) => {
  vi.mocked(externalSupabase.rpc).mockResolvedValue({
    data,
    error: null,
  } as never);
  await expect(deleteCostMaterial("c", "m", 3)).rejects.toThrow(
    "تعذّر تأكيد حذف الخامة",
  );
});
it("historical-reference error is actionable and safe", async () => {
  vi.mocked(externalSupabase.rpc).mockResolvedValue({
    data: null,
    error: { hint: "MATERIAL_REFERENCED", message: "private details" },
  } as never);
  await expect(deleteCostMaterial("c", "m", 3)).rejects.toThrow(
    "الخامة مرتبطة بتكاليف محفوظة",
  );
});
