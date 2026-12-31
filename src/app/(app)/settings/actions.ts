"use server";

import { redirect } from "next/navigation";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";

export type DeleteState = { error?: string };

/** Deletes the signed-in account and all its rows (every table cascades from auth.users). */
export async function deleteAccountAction(_prev: DeleteState, formData: FormData): Promise<DeleteState> {
  if (String(formData.get("confirm") ?? "").trim() !== "DELETE") {
    return { error: "Type DELETE in capital letters to confirm." };
  }
  const supabase = await getServerSupabase();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { error: "You are not signed in. Sign in again, then retry." };

  const admin = await getAdminSupabase();
  const { error } = await admin.auth.admin.deleteUser(data.user.id);
  if (error) return { error: "Could not delete the account. Try again in a minute." };

  await supabase.auth.signOut();
  redirect("/login?deleted=1");
}
