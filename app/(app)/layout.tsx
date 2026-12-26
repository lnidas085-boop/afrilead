import { redirect } from "next/navigation";
import { connection } from "next/server";
import { requireUserId } from "@/lib/auth/current-user";
import PlanBanner from "@/components/billing/PlanBanner";
import { isOnboardingComplete } from "@/lib/repo";

export const instant = false;

/**
 * Toutes les pages de l'espace de travail sont protégées ici :
 * - sans session Neon Auth valide, l'utilisateur est redirigé vers la connexion ;
 * - un nouveau compte sans profil passe d'abord par l'onboarding en 3 étapes.
 */
export default async function ProtectedLayout({ children }: { children: React.ReactNode }) {
  await connection();
  let userId: string | null = null;
  try {
    userId = await requireUserId();
  } catch {
    userId = null;
  }
  if (!userId) redirect("/auth/sign-in");
  if (!(await isOnboardingComplete(userId))) redirect("/onboarding");
  return (
    <>
      <PlanBanner />
      {children}
    </>
  );
}
