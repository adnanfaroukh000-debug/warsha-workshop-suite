const messages: Record<string, string> = {
  FORBIDDEN: "ليست لديك صلاحية لتنفيذ هذا الإجراء",
  NOT_AUTHENTICATED: "يجب تسجيل الدخول أولاً",
  CONFLICT: "تغير السجل من مستخدم آخر؛ حدّث الصفحة وحاول مجددًا",
  INVALID_INPUT: "تحقق من المدخلات وحاول مجددًا",
  INVALID_STATE: "حالة السجل لا تسمح بهذا الإجراء",
  INSUFFICIENT_STOCK: "الكمية المتاحة لا تكفي",
  IMMUTABLE: "هذا السجل محفوظ ولا يقبل التعديل",
  MATERIAL_REFERENCED: "الخامة مرتبطة بتكاليف محفوظة؛ يمكنك تصحيح الاسم أو السعر أو إضافة خامة جديدة",
  NOT_FOUND: "الخامة غير موجودة؛ حدّث القائمة",
};
export function safeError(error: unknown): Error & { code?: string } {
  const hint = error && typeof error === "object" && "hint" in error ? error.hint : undefined;
  const code = typeof hint === "string" && Object.hasOwn(messages, hint) ? hint : undefined;
  return Object.assign(new Error(code ? messages[code] : "تعذّر إتمام الطلب؛ حاول مرة أخرى"), code ? { code } : {});
}