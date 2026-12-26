import type { ZodError } from "zod";
import { UnauthorizedError } from "./auth/current-user";
import { BillingError } from "./billing";

export function jsonError(message: string, status = 400, extra?: Record<string, unknown>) {
  return Response.json({ error: message, ...extra }, { status });
}

export function firstIssue(error: ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Données invalides.";
  const path = issue.path.length ? issue.path.join(".") + " : " : "";
  return path + issue.message;
}

export async function readJson(request: Request): Promise<{ ok: true; data: unknown } | { ok: false }> {
  try {
    return { ok: true, data: await request.json() };
  } catch {
    return { ok: false };
  }
}

export function parseId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function serverError(error: unknown) {
  if (error instanceof UnauthorizedError) {
    return jsonError("Authentification requise. Connectez-vous pour continuer.", 401);
  }
  if (error instanceof BillingError) {
    return jsonError(error.message, error.status, { code: error.code, upgradeRequired: true });
  }
  console.error("[api]", error);
  return jsonError("Erreur interne du serveur. Consultez le terminal pour plus de détails.", 500);
}
