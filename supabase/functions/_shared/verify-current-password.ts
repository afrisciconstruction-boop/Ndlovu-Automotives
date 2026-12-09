import { createClient } from "npm:@supabase/supabase-js@2";

export async function verifyCurrentPassword(
  supabaseUrl: string,
  anonKey: string,
  userId: string,
  email: string | null | undefined,
  password: unknown,
) {
  if (typeof password !== "string" || !password) {
    throw new Error("Enter your current password to confirm this user change.");
  }
  if (!email) throw new Error("The signed-in account does not have a verified email address.");

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await authClient.auth.signInWithPassword({ email, password });
  if (error || data.user?.id !== userId) {
    throw new Error("Password confirmation failed. Enter the current password for your signed-in account.");
  }
}
