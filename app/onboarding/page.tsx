import { redirect } from "next/navigation";
import { connection } from "next/server";
import { requireUserId } from "@/lib/auth/current-user";
import { isOnboardingComplete } from "@/lib/repo";
import OnboardingClient from "@/components/onboarding/OnboardingClient";

export const instant = false;

export const metadata = {
  title: "Bienvenue — AfriLead",
  description: "Configurez votre espace AfriLead en trois étapes.",
};

export default async function OnboardingPage() {
  await connection();
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    redirect("/auth/sign-in");
  }
  if (await isOnboardingComplete(userId)) redirect("/");
  return <OnboardingClient />;
}
