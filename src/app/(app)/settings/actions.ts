"use server";

import { redirect } from "next/navigation";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import { removeUserFiles } from "@/lib/supabase/purge";

export type DeleteState = { error?: string };

/**
 * Deletes the signed-in account, its stored photos and files, and all its rows (every table cascades from auth.users).
 * Files go first: if that fails, the account is kept, so the user can try again without losing track of anything.
 */
export async function deleteAccountAction(_prev: DeleteState, formData: FormData): Promise<DeleteState> {
  if (String(formData.get("confirm") ?? "").trim() !== "DELETE") {
    return { error: "Type DELETE in capital letters to confirm." };
  }
  const supabase = await getServerSupabase();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { error: "You are not signed in. Sign in again, then retry." };

  const admin = await getAdminSupabase();
  try {
    await removeUserFiles(admin, data.user.id);
  } catch {
    return { error: "Could not remove your saved photos and files, so the account was kept. Try again in a minute." };
  }
  const { error } = await admin.auth.admin.deleteUser(data.user.id);
  if (error) return { error: "Could not delete the account. Try again in a minute." };

  await supabase.auth.signOut();
  redirect("/login?deleted=1");
}
