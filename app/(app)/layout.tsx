import { redirect } from "next/navigation";
import { connection } from "next/server";
import { auth } from "@/lib/auth/server";

export const instant = false;

/**
 * Toutes les pages de l'espace de travail sont protégées ici :
 * sans session Neon Auth valide, l'utilisateur est redirigé vers la connexion.
 */
export default async function ProtectedLayout({ children }: { children: React.ReactNode }) {
  await connection();
  let authenticated = false;
  try {
    const { data } = await auth.getSession();
    authenticated = Boolean(data?.user?.id);
  } catch {
    authenticated = false;
  }
  if (!authenticated) redirect("/auth/sign-in");
  return <>{children}</>;
}
