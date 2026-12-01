import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route as authRoute } from "./auth";
import { Route as resetRoute } from "./reset-password";
import { externalSupabase } from "@/integrations/external/client";
import { verifyRecoverySession } from "@/lib/recovery";
import type { ReactNode } from "react";
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<object>()),
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/lib/session", () => ({
  useSession: () => ({ status: "signed_out" }),
}));
vi.mock("@/lib/recovery", () => ({ verifyRecoverySession: vi.fn() }));
vi.mock("@/integrations/external/client", () => ({
  externalSupabase: {
    auth: {
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
      updateUser: vi.fn(),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      }),
    },
  },
}));
function view(route: typeof authRoute | typeof resetRoute) {
  const C = route.options.component;
  if (!C) throw new Error("Missing component");
  return render(<C />);
}
function fill(name: string, value: string) {
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
}
function submit() {
  const form = screen
    .getByLabelText("كلمة المرور", { exact: true })
    .closest("form");
  if (!form) throw new Error("Missing form");
  fireEvent.submit(form);
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(verifyRecoverySession).mockResolvedValue(true);
  vi.mocked(externalSupabase.auth.signUp).mockResolvedValue({
    error: null,
  } as never);
  vi.mocked(externalSupabase.auth.signInWithPassword).mockResolvedValue({
    error: null,
  } as never);
  vi.mocked(externalSupabase.auth.updateUser).mockResolvedValue({
    error: null,
  } as never);
});
afterEach(cleanup);
it("mode changes reset visibility and eyes never authenticate", () => {
  view(authRoute);
  fill("كلمة المرور", "fictional-only");
  fireEvent.click(screen.getByRole("button", { name: "إظهار كلمة المرور" }));
  expect(screen.getByLabelText("كلمة المرور", { exact: true })).toHaveAttribute(
    "type",
    "text",
  );
  expect(externalSupabase.auth.signInWithPassword).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "حساب جديد" }));
  expect(screen.getByLabelText("كلمة المرور", { exact: true })).toHaveAttribute(
    "type",
    "password",
  );
  fill("تأكيد كلمة المرور", "fictional-only");
  fireEvent.click(
    screen.getByRole("button", { name: "إظهار تأكيد كلمة المرور" }),
  );
  expect(screen.getByLabelText("تأكيد كلمة المرور")).toHaveAttribute(
    "type",
    "text",
  );
  expect(screen.getByLabelText("كلمة المرور", { exact: true })).toHaveAttribute(
    "type",
    "password",
  );
  expect(externalSupabase.auth.signUp).not.toHaveBeenCalled();
});
it("recovery eyes independently preserve values without updating user", async () => {
  view(resetRoute);
  await screen.findByLabelText("كلمة المرور الجديدة");
  fill("كلمة المرور الجديدة", "fictional-only");
  fireEvent.click(
    screen.getByRole("button", { name: "إظهار كلمة المرور الجديدة" }),
  );
  expect(screen.getByLabelText("كلمة المرور الجديدة")).toHaveValue(
    "fictional-only",
  );
  expect(screen.getByLabelText("تأكيد كلمة المرور")).toHaveAttribute(
    "type",
    "password",
  );
  expect(externalSupabase.auth.updateUser).not.toHaveBeenCalled();
});
describe("password handlers with mock APIs only", () => {
  it("allows existing short login passwords without new-password restriction", async () => {
    view(authRoute);
    fill("البريد الإلكتروني", "fixture@example.invalid");
    fill("كلمة المرور", "short");
    submit();
    await waitFor(() =>
      expect(externalSupabase.auth.signInWithPassword).toHaveBeenCalledWith({
        email: "fixture@example.invalid",
        password: "short",
      }),
    );
    expect(externalSupabase.auth.signUp).not.toHaveBeenCalled();
  });
  it.each(["short", "x".repeat(11)])(
    "signup handler rejects %s without a request",
    async (value) => {
      view(authRoute);
      fireEvent.click(screen.getByRole("button", { name: "حساب جديد" }));
      fill("كلمة المرور", value);
      fill("تأكيد كلمة المرور", value);
      submit();
      await screen.findByRole("alert");
      expect(externalSupabase.auth.signUp).not.toHaveBeenCalled();
    },
  );
  it("signup rejects mismatch and accepts exactly twelve matching characters", async () => {
    view(authRoute);
    fireEvent.click(screen.getByRole("button", { name: "حساب جديد" }));
    fill("البريد الإلكتروني", "fixture@example.invalid");
    fill("كلمة المرور", "x".repeat(12));
    fill("تأكيد كلمة المرور", "y".repeat(12));
    submit();
    await screen.findByRole("alert");
    expect(externalSupabase.auth.signUp).not.toHaveBeenCalled();
    fill("تأكيد كلمة المرور", "x".repeat(12));
    submit();
    await waitFor(() =>
      expect(externalSupabase.auth.signUp).toHaveBeenCalledTimes(1),
    );
  });
  it("recovery handler rejects short/mismatched values before update and accepts twelve", async () => {
    view(resetRoute);
    await screen.findByLabelText("كلمة المرور الجديدة");
    const form = screen.getByLabelText("كلمة المرور الجديدة").closest("form");
    if (!form) throw new Error("Missing form");
    fill("كلمة المرور الجديدة", "x".repeat(11));
    fill("تأكيد كلمة المرور", "x".repeat(11));
    fireEvent.submit(form);
    await screen.findByRole("alert");
    expect(externalSupabase.auth.updateUser).not.toHaveBeenCalled();
    fill("كلمة المرور الجديدة", "x".repeat(12));
    fill("تأكيد كلمة المرور", "y".repeat(12));
    fireEvent.submit(form);
    expect(externalSupabase.auth.updateUser).not.toHaveBeenCalled();
    fill("تأكيد كلمة المرور", "x".repeat(12));
    fireEvent.submit(form);
    await waitFor(() =>
      expect(externalSupabase.auth.updateUser).toHaveBeenCalledWith({
        password: "x".repeat(12),
      }),
    );
  });
  it("no verified recovery session exposes no update form", async () => {
    vi.mocked(verifyRecoverySession).mockResolvedValue(false);
    view(resetRoute);
    await screen.findByText("اطلب رابطاً جديداً");
    expect(
      screen.queryByLabelText("كلمة المرور الجديدة"),
    ).not.toBeInTheDocument();
    expect(externalSupabase.auth.updateUser).not.toHaveBeenCalled();
  });
});
