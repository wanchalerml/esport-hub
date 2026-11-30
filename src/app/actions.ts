"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { locales } from "@/i18n/dict";
import { createClient } from "@/lib/supabase/server";

export async function setLanguage(formData: FormData) {
  const lang = String(formData.get("lang"));
  if ((locales as readonly string[]).includes(lang)) {
    (await cookies()).set("lang", lang, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  }
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}

export type OnboardingState = { error?: string } | undefined;

export async function completeOnboarding(_prev: OnboardingState, formData: FormData): Promise<OnboardingState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("complete_onboarding", {
    p_birth_date: String(formData.get("birth_date") || "") || null,
    p_country_zone: String(formData.get("country_zone") || ""),
    p_username: String(formData.get("username") || "").trim(),
    p_display_name: String(formData.get("display_name") || "").trim(),
  });
  if (error) {
    if (error.message.includes("under_minimum_age")) return { error: "under_minimum_age" };
    if (error.message.includes("birth_date_in_future")) return { error: "birth_date_in_future" };
    if (error.code === "23505") return { error: "username_taken" };
    return { error: "generic" };
  }
  redirect("/home");
}
