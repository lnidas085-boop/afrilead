/**
 * Client HTTP minimal pour l'API Apify (v2), côté serveur uniquement.
 *
 * Le jeton APIFY_TOKEN ne doit jamais être exposé au navigateur ni journalisé :
 * seules des erreurs en français sont remontées à l'interface.
 */

const APIFY_BASE = "https://api.apify.com/v2";

export class ApifyError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ApifyError";
  }
}

export function getApifyToken(): string {
  return (process.env.APIFY_TOKEN ?? "").trim();
}

export function isApifyConfigured(): boolean {
  return getApifyToken().length > 0;
}

/** Transforme « auteur/acteur » en « auteur~acteur » pour l'URL Apify. */
function actorPath(actorId: string): string {
  const normalized = actorId.trim().replace("/", "~");
  return encodeURIComponent(normalized);
}

function cleanDetail(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 180);
}

async function readErrorDetail(response: Response): Promise<string> {
  try {
    const raw = await response.text();
    if (!raw) return "";
    try {
      const payload = JSON.parse(raw) as { error?: { message?: unknown } | string; message?: unknown };
      if (typeof payload.error === "string") return cleanDetail(payload.error);
      if (payload.error && typeof payload.error.message === "string") return cleanDetail(payload.error.message);
      if (typeof payload.message === "string") return cleanDetail(payload.message);
    } catch {
      /* corps non JSON */
    }
    return cleanDetail(raw);
  } catch {
    return "";
  }
}

function httpErrorMessage(status: number, detail: string): string {
  if (status === 401 || status === 403) {
    return "Jeton Apify refusé ou expiré. Vérifiez APIFY_TOKEN dans le fichier .env.local puis redémarrez l'application.";
  }
  if (status === 402) {
    return "Crédits Apify insuffisants pour cette opération. Vérifiez votre solde sur console.apify.com.";
  }
  if (status === 404) {
    return "Ressource Apify introuvable (acteur ou run inexistant). Vérifiez l'identifiant de l'acteur dans .env.local.";
  }
  if (status === 429) {
    return "Limite de requêtes Apify atteinte. Réessayez dans quelques instants.";
  }
  if (status >= 500) {
    return "Le service Apify rencontre une erreur temporaire. Réessayez dans quelques instants.";
  }
  return `Apify a refusé la requête (HTTP ${status})${detail ? " : " + detail : "."}`;
}

async function apifyRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; timeoutMs?: number } = {},
): Promise<T> {
  const token = getApifyToken();
  if (!token) {
    throw new ApifyError(
      "Apify n'est pas configuré : ajoutez APIFY_TOKEN=... dans le fichier .env.local puis redémarrez l'application.",
    );
  }

  const timeoutMs = options.timeoutMs ?? 30_000;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  let response: Response;
  try {
    response = await fetch(`${APIFY_BASE}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (error) {
    const name = (error as { name?: string })?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      throw new ApifyError(
        `Apify n'a pas répondu à temps (${Math.round(timeoutMs / 1000)} secondes). Réessayez dans quelques instants.`,
      );
    }
    throw new ApifyError(
      "Impossible de joindre Apify. Vérifiez votre connexion Internet puis réessayez.",
    );
  }

  if (!response.ok) {
    const detail = await readErrorDetail(response);
    throw new ApifyError(httpErrorMessage(response.status, detail), response.status);
  }

  if (response.status === 204) return null as T;
  let text = "";
  try {
    text = await response.text();
  } catch {
    return null as T;
  }
  if (!text.trim()) return null as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApifyError("La réponse d'Apify est illisible. Réessayez.");
  }
}

/* ------------------------------ Test de connexion --------------------------- */

export async function testApifyConnection(): Promise<{ ok: boolean; message: string }> {
  try {
    await apifyRequest<{ data?: { username?: string } }>("/users/me", { timeoutMs: 12_000 });
    return { ok: true, message: "Connexion Apify OK : le jeton est valide." };
  } catch (error) {
    if (error instanceof ApifyError) return { ok: false, message: error.message };
    return { ok: false, message: "Impossible de vérifier la connexion Apify." };
  }
}

/* ---------------------------------- Runs ----------------------------------- */

export type StartedApifyRun = {
  runId: string;
  datasetId: string | null;
  status: string;
};

export async function startApifyActorRun(actorId: string, input: unknown): Promise<StartedApifyRun> {
  const payload = await apifyRequest<{
    data?: { id?: unknown; defaultDatasetId?: unknown; status?: unknown };
  }>(`/acts/${actorPath(actorId)}/runs?async=1`, {
    method: "POST",
    body: input,
    timeoutMs: 45_000,
  });
  const data = payload?.data;
  const runId = typeof data?.id === "string" ? data.id : "";
  if (!runId) {
    throw new ApifyError("Apify n'a pas renvoyé d'identifiant de run pour cet acteur.");
  }
  return {
    runId,
    datasetId: typeof data?.defaultDatasetId === "string" ? data.defaultDatasetId : null,
    status: typeof data?.status === "string" ? data.status : "RUNNING",
  };
}

export type ApifyRunInfo = {
  status: string;
  datasetId: string | null;
  statusMessage: string | null;
};

export async function getApifyActorRun(runId: string): Promise<ApifyRunInfo> {
  const payload = await apifyRequest<{
    data?: { status?: unknown; defaultDatasetId?: unknown; statusMessage?: unknown };
  }>(`/actor-runs/${encodeURIComponent(runId)}`, { timeoutMs: 30_000 });
  const data = payload?.data;
  return {
    status: typeof data?.status === "string" ? data.status : "UNKNOWN",
    datasetId: typeof data?.defaultDatasetId === "string" ? data.defaultDatasetId : null,
    statusMessage: typeof data?.statusMessage === "string" ? data.statusMessage : null,
  };
}

export async function getApifyDatasetItems(datasetId: string, limit: number): Promise<unknown[]> {
  const max = Math.min(1000, Math.max(1, Math.round(limit)));
  const payload = await apifyRequest<unknown>(
    `/datasets/${encodeURIComponent(datasetId)}/items?clean=true&format=json&limit=${max}`,
    { timeoutMs: 60_000 },
  );
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === "object" && Array.isArray((payload as { items?: unknown }).items)) {
    return (payload as { items: unknown[] }).items;
  }
  return [];
}

export async function abortApifyActorRun(runId: string): Promise<void> {
  try {
    await apifyRequest(`/actor-runs/${encodeURIComponent(runId)}/abort`, {
      method: "POST",
      timeoutMs: 10_000,
    });
  } catch {
    /* arrêt best-effort : on n'échoue pas la progression pour autant */
  }
}
