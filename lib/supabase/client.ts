import { createBrowserClient } from "@supabase/ssr";

/**
 * Creates a Supabase client for browser (Client Component) usage.
 * Uses `@supabase/ssr` so auth sessions stay synchronized via cookies.
 */
export function createClient() {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!rawUrl || !supabaseAnonKey) {
    throw new Error(
      "Missing Supabase environment variables: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be configured."
    );
  }

  const supabaseUrl = rawUrl.replace(/\/+$/, "");

  return createBrowserClient(supabaseUrl, supabaseAnonKey);
}
