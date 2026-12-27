import { auth } from "./server";
import { getContextUserId, getSql, query } from "../db";
import { linkVisitorToUser, readTrackingCookies, trackServerEvent } from "../analytics/server";

export class UnauthorizedError extends Error {
  constructor() {
    super("Authentification requise.");
    this.name = "UnauthorizedError";
  }
}

const globalForUsers = globalThis as unknown as { __afrileadEnsuredUsers?: Set<string> };

function ensuredUsers(): Set<string> {
  if (!globalForUsers.__afrileadEnsuredUsers) {
    globalForUsers.__afrileadEnsuredUsers = new Set<string>();
  }
  return globalForUsers.__afrileadEnsuredUsers;
}

/** Crée la ligne app_users au premier accès (les tables métier y référencent). */
async function ensureAppUser(id: string, email: string | null, name: string | null): Promise<void> {
  try {
    const inserted = await query<{ id: string }>(
      `INSERT INTO app_users (id, email, name) VALUES ($1, $2, $3)
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      [id, email, name],
    );
    if (inserted.length > 0) {
      // Premier accès authentifié = compte créé (e-mail ou Google).
      await trackServerEvent(id, "signup_completed", {}, { dedupeKey: `signup:${id}` });
    }
  } catch (error) {
    // Ne bloque pas la requête si la ligne existe déjà ou en cas de conflit mineur.
    console.error("[auth] ensureAppUser", error);
  }
}

/**
 * Retourne l'identifiant de l'utilisateur connecté.
 * - Dans une tâche d'arrière-plan lancée avec `runWithUser`, retourne cet identifiant.
 * - Sinon lit la session Neon Auth (cookie signé, mis en cache côté serveur).
 */
export async function requireUserId(): Promise<string> {
  const ctx = getContextUserId();
  if (ctx) return ctx;

  const { data } = await auth.getSession();
  const user = data?.user;
  if (!user?.id) throw new UnauthorizedError();

  if (!ensuredUsers().has(user.id)) {
    await ensureAppUser(user.id, user.email ?? null, user.name ?? null);
    ensuredUsers().add(user.id);
  }
  try {
    const { visitorId } = await readTrackingCookies();
    if (visitorId) await linkVisitorToUser(visitorId, user.id);
  } catch {
    // La liaison analytics ne doit jamais bloquer l'authentification.
  }
  return user.id;
}

export async function getOptionalUserId(): Promise<string | null> {
  const ctx = getContextUserId();
  if (ctx) return ctx;
  try {
    const { data } = await auth.getSession();
    return data?.user?.id ?? null;
  } catch {
    return null;
  }
}
