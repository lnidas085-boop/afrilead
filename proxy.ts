import { auth } from "@/lib/auth/server";

/**
 * Proxy Next.js 16 (ex-middleware) requis par Neon Auth :
 * - échange le jeton `neon_auth_session_verifier` renvoyé après une connexion
 *   OAuth (Google) contre le cookie de session, puis redirige vers l'URL nettoyée ;
 * - protège les pages de l'espace de travail.
 *
 * Les routes `/api/*` restent gérées par leurs propres handlers (auth `requireUserId`,
 * secrets cron/webhooks) et ne doivent donc pas être redirigées vers la page de connexion.
 */
export default auth.middleware({
  loginUrl: "/auth/sign-in",
  publicRoutes: ["/api"],
});

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
