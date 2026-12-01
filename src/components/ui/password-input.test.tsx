import { createRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PasswordInput } from "./password-input";
afterEach(cleanup);
it("toggles independently without value changes or submitting; forwards ref and attributes", () => {
  const submit = vi.fn(),
    ref = createRef<HTMLInputElement>();
  render(
    <form onSubmit={submit}>
      <PasswordInput
        visibilityLabel="كلمة المرور"
        id="one"
        aria-label="first"
        ref={ref}
        defaultValue="fictional-only"
        required
        minLength={12}
        autoComplete="new-password"
        dir="ltr"
      />
      <PasswordInput
        visibilityLabel="تأكيد كلمة المرور"
        aria-label="second"
        defaultValue="fictional-only"
      />
    </form>,
  );
  const first = screen.getByLabelText("first");
  expect(first).toHaveAttribute("type", "password");
  const eye = screen.getByRole("button", { name: "إظهار كلمة المرور" });
  expect(eye).toHaveAttribute("aria-controls", "one");
  fireEvent.click(eye);
  expect(first).toHaveAttribute("type", "text");
  expect(first).toHaveValue("fictional-only");
  expect(screen.getByLabelText("second")).toHaveAttribute("type", "password");
  expect(ref.current).toBe(first);
  expect(first).toHaveAttribute("minlength", "12");
  expect(first).toHaveAttribute("autocomplete", "new-password");
  expect(first).toHaveAttribute("dir", "ltr");
  expect(first).toBeRequired();
  expect(submit).not.toHaveBeenCalled();
  expect(eye).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(eye);
  expect(first).toHaveAttribute("type", "password");
});
it("busy disables visibility and input; remount resets visibility", () => {
  const view = render(
    <PasswordInput
      key="login"
      visibilityLabel="كلمة المرور"
      aria-label="field"
    />,
  );
  fireEvent.click(screen.getByRole("button"));
  view.rerender(
    <PasswordInput
      key="signup"
      visibilityLabel="كلمة المرور"
      aria-label="field"
      disabled
    />,
  );
  expect(screen.getByLabelText("field")).toHaveAttribute("type", "password");
  expect(screen.getByLabelText("field")).toBeDisabled();
  expect(screen.getByRole("button")).toBeDisabled();
});
