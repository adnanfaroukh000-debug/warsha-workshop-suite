/** UI policy mirrors user-verified provider settings; the provider enforces security. */
export const NEW_PASSWORD_MIN_LENGTH = 12;
export const NEW_PASSWORD_HINT = "12 حرفًا على الأقل";
export function newPasswordError(
  password: string,
  confirmation: string,
): string | null {
  if (password.length < NEW_PASSWORD_MIN_LENGTH)
    return "كلمة المرور الجديدة يجب أن تكون 12 حرفًا على الأقل";
  if (confirmation.length < NEW_PASSWORD_MIN_LENGTH)
    return "تأكيد كلمة المرور يجب أن يكون 12 حرفًا على الأقل";
  if (password !== confirmation) return "كلمتا المرور غير متطابقتين";
  return null;
}
