import { externalSupabase } from "@/integrations/external/client";
/** getSession waits for auth client's URL initialization, then getUser verifies it. */
export async function verifyRecoverySession(): Promise<boolean> {
  try {
    const { data, error } = await externalSupabase.auth.getSession();
    if (error || !data.session) return false;
    const verified = await externalSupabase.auth.getUser();
    return !verified.error && verified.data.user?.id === data.session.user.id;
  } catch {
    return false;
  }
}
