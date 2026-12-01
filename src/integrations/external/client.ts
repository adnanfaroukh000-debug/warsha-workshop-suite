/**
 * External backend client for ورشة.
 *
 * The app's data lives in a dedicated external Supabase project owned by the
 * user's own organization (schema reviewed and applied there). This client is
 * separate from the generated inherited client in src/integrations/supabase/*,
 * which stays untouched and is not used by business pages.
 *
 * Only the publishable, browser-safe key is used here — all authorization is
 * enforced server-side by RLS policies and role-checked RPCs in the database.
 */
import { createClient } from "@supabase/supabase-js";

export const EXTERNAL_SUPABASE_URL = "https://fxctkjlqezszkybwxlad.supabase.co";
export const EXTERNAL_SUPABASE_PUBLISHABLE_KEY =
  "sb_publishable_BPCijfC3i4g_8bk0pz4kgQ_mCRslXWc";

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

// New-style publishable keys are opaque strings, not JWTs: send them as `apikey`
// and never as a bearer token. A signed-in user's JWT bearer is left untouched.
function createExternalFetch(supabaseKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request
        ? input.headers
        : undefined,
    );
    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) =>
        headers.set(key, value),
      );
    }
    if (
      isNewSupabaseApiKey(supabaseKey) &&
      headers.get("Authorization") === `Bearer ${supabaseKey}`
    ) {
      headers.delete("Authorization");
    }
    headers.set("apikey", supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

export const externalSupabase = createClient(
  EXTERNAL_SUPABASE_URL,
  EXTERNAL_SUPABASE_PUBLISHABLE_KEY,
  {
    global: { fetch: createExternalFetch(EXTERNAL_SUPABASE_PUBLISHABLE_KEY) },
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      storageKey: "warsha-external-auth",
    },
  },
);
