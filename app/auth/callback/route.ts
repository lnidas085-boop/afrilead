import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/server";

const authHandlers = auth.handler();

/**
 * Retour Google OAuth (Neon Auth).
 *
 * Neon Auth redirige ici avec `?neon_auth_session_verifier=...` et le cookie
 * de challenge. On échange le jeton auprès du proxy Neon Auth (`get-session`)
 * pour poser les cookies de session, puis on redirige vers l'espace de travail.
 */
export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const verifier = requestUrl.searchParams.get("neon_auth_session_verifier");
  const errorParam = requestUrl.searchParams.get("error");

  if (!verifier) {
    const target = new URL("/auth/sign-in", requestUrl.origin);
    if (errorParam) target.searchParams.set("error", errorParam);
    return NextResponse.redirect(target);
  }

  // Le handler Neon Auth transmet le verifier à l'API Auth et fabrique les
  // cookies de session (cookie Better Auth + cache de session signé).
  const sessionUrl = new URL("/api/auth/get-session", requestUrl.origin);
  sessionUrl.search = requestUrl.search;
  const sessionRequest = new NextRequest(sessionUrl, {
    method: "GET",
    headers: request.headers,
  });
  const sessionResponse = await authHandlers.GET(sessionRequest, {
    params: Promise.resolve({ path: ["get-session"] }),
  });

  const cookies =
    typeof sessionResponse.headers.getSetCookie === "function"
      ? sessionResponse.headers.getSetCookie()
      : [];

  if (!sessionResponse.ok) {
    let code = "";
    try {
      const body = (await sessionResponse.json()) as {
        code?: string;
        error?: { code?: string };
      };
      code = body?.code ?? body?.error?.code ?? "";
    } catch {
      // Corps non JSON : on redirige sans code.
    }
    const target = new URL("/auth/sign-in", requestUrl.origin);
    if (code) target.searchParams.set("error", code);
    const failure = NextResponse.redirect(target);
    for (const cookie of cookies) failure.headers.append("Set-Cookie", cookie);
    return failure;
  }

  const success = NextResponse.redirect(new URL("/", requestUrl.origin));
  for (const cookie of cookies) success.headers.append("Set-Cookie", cookie);
  return success;
}
