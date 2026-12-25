import { neon } from "@neondatabase/serverless";
import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Couche d'accès à la base Neon PostgreSQL.
 * Toutes les requêtes passent par `query()` (HTTP, sans pool persistant).
 * L'identifiant utilisateur courant est fourni soit par la session Neon Auth
 * (voir lib/auth/current-user.ts), soit par `runWithUser()` pour les tâches
 * d'arrière-plan (worker WhatsApp, qualification IA…).
 */

type SqlClient = ReturnType<typeof neon>;

const globalForDb = globalThis as unknown as {
  __afrileadSql?: SqlClient;
  __afrileadUserStore?: AsyncLocalStorage<string>;
};

export function getSql(): SqlClient {
  if (!globalForDb.__afrileadSql) {
    const url = (process.env.DATABASE_URL ?? "").trim();
    if (!url) {
      throw new Error("DATABASE_URL manquant : configurez la base de données Neon.");
    }
    globalForDb.__afrileadSql = neon(url);
  }
  return globalForDb.__afrileadSql;
}

function userStore(): AsyncLocalStorage<string> {
  if (!globalForDb.__afrileadUserStore) {
    globalForDb.__afrileadUserStore = new AsyncLocalStorage<string>();
  }
  return globalForDb.__afrileadUserStore;
}

/** Exécute une fonction avec un utilisateur imposé (hors requête HTTP). */
export function runWithUser<T>(userId: string, fn: () => T): T {
  return userStore().run(userId, fn);
}

export function getContextUserId(): string | null {
  return userStore().getStore() ?? null;
}

/** Exécute une requête SQL paramétrée et retourne les lignes. */
export async function query<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const rows = await getSql().query(text, params as never[]);
  return rows as unknown as T[];
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Convertit une valeur timestamp PostgreSQL (Date ou chaîne) en ISO 8601. */
export function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value;
  return "";
}

export function toIsoOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const iso = toIso(value);
  return iso || null;
}

/** Lit une valeur JSONB (déjà désérialisée par le driver, ou chaîne JSON). */
export function parseJsonValue<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}
