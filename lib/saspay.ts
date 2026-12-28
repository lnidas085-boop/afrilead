import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Client SasPay côté serveur uniquement.
 * La clé API est lue dans l'environnement et n'est jamais renvoyée au navigateur.
 */

export class SasPayError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 502, code = "saspay_error") {
    super(message);
    this.name = "SasPayError";
    this.status = status;
    this.code = code;
  }
}

export function getSasPayApiKey(): string {
  return (process.env.SASPAY_API_KEY ?? "").trim();
}

export function isSasPayConfigured(): boolean {
  return getSasPayApiKey().length > 0;
}

export function getAppUrl(): string {
  const raw = (process.env.APP_URL ?? "").trim() || "https://afrilead-ten.vercel.app";
  return raw.replace(/\/+$/, "");
}

export function getSasPayBaseUrl(key = getSasPayApiKey()): string {
  const override = (process.env.SASPAY_BASE_URL ?? "").trim().replace(/\/+$/, "");
  if (override) return override;
  // Une clé sk_test_... utilise obligatoirement le sandbox SasPay.
  return key.startsWith("sk_test_")
    ? "https://sandbox-api.saspay.me/api/v1"
    : "https://api.saspay.me/api/v1";
}

export function normalizeCameroonPhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s.\-()]/g, "").trim();
  const digits = cleaned.replace(/^\+/, "");
  let local: string | null = null;
  if (/^237\d{9}$/.test(digits)) local = digits.slice(3);
  else if (/^0\d{9}$/.test(digits)) local = digits.slice(1);
  else if (/^6\d{8}$/.test(digits)) local = digits;
  if (!local) return null;
  return `+237${local}`;
}

function extractData<T>(json: unknown): T {
  if (json && typeof json === "object") {
    const record = json as Record<string, unknown>;
    if (record.data && typeof record.data === "object") return record.data as T;
  }
  return json as T;
}

function apiErrorMessage(status: number, payload: unknown): { message: string; code: string } {
  const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const error = record.error;
  let code = typeof record.code === "string" ? record.code : "";
  let detail = "";
  if (error && typeof error === "object") {
    const err = error as Record<string, unknown>;
    if (typeof err.code === "string") code = err.code;
    if (typeof err.message === "string") detail = err.message;
    else {
      // Validation : { champ: ["message"] }
      const first = Object.values(err).find((value) => Array.isArray(value) && typeof value[0] === "string");
      if (Array.isArray(first)) detail = String(first[0]);
    }
  } else if (typeof error === "string") {
    detail = error;
  } else if (typeof record.message === "string") {
    detail = record.message;
  }

  const statusMessages: Record<number, string> = {
    400: "Demande de paiement invalide. Vérifiez le numéro de téléphone et réessayez.",
    401: "La configuration SasPay est invalide. Contactez le support AfriLead.",
    403: "SasPay a refusé cette opération pour ce compte marchand.",
    404: "Paiement introuvable chez SasPay.",
    409: "Un paiement identique est déjà en cours. Patientez quelques instants puis vérifiez son statut.",
    410: "Cette session de paiement a expiré.",
    422: "Ce paiement ne peut pas être exécuté en l'état. Vérifiez le réseau et le numéro saisis.",
    429: "Beaucoup de tentatives de paiement en peu de temps. Espacez les appels puis réessayez.",
  };
  const fallback = statusMessages[status] ?? "SasPay rencontre une erreur temporaire. Réessayez dans un instant.";
  const safeDetail = detail.replace(/\s+/g, " ").trim().slice(0, 180);
  return {
    message: status === 422 && safeDetail ? `Paiement refusé : ${safeDetail}` : fallback,
    code: code || `http_${status}`,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sasPayRequest<T>(
  path: string,
  init: {
    method: "GET" | "POST";
    body?: unknown;
    idempotencyKey?: string;
  },
): Promise<T> {
  const key = getSasPayApiKey();
  if (!key) {
    throw new SasPayError(
      "Le paiement Mobile Money n'est pas configuré côté serveur (SASPAY_API_KEY manquant).",
      503,
      "not_configured",
    );
  }
  const baseUrl = getSasPayBaseUrl(key);
  const url = `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${key}`,
    Accept: "application/json",
  };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(url, {
        method: init.method,
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        cache: "no-store",
        signal: AbortSignal.timeout(25000),
      });
    } catch {
      if (attempt === 0) {
        await sleep(600);
        continue;
      }
      throw new SasPayError(
        "Impossible de joindre SasPay pour le moment. Vérifiez votre connexion puis réessayez.",
        503,
        "network_error",
      );
    }

    const text = await response.text();
    let payload: unknown = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      payload = null;
    }

    if (response.ok) return extractData<T>(payload);

    if (response.status === 429 && attempt === 0) {
      const retryAfter = Number(response.headers.get("retry-after") ?? "0");
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : 1200;
      await sleep(waitMs);
      continue;
    }

    const { message, code } = apiErrorMessage(response.status, payload);
    // 401/403 signalent une mauvaise configuration marchand : on ne les renvoie pas tels quels
    // au navigateur (cela ressemblerait à une session expirée). Les autres cas métier sont conservés.
    const passthrough = [400, 404, 409, 422, 429].includes(response.status);
    throw new SasPayError(message, passthrough ? response.status : 502, code);
  }
  throw new SasPayError("SasPay rencontre une erreur temporaire. Réessayez dans un instant.", 502, "saspay_error");
}

export type SoftpayResult = {
  id: string;
  status: string;
  checkout_url?: string;
  message?: string;
};

export type CreateSoftpayInput = {
  amount: string;
  currency: string;
  country: string;
  network: string;
  description: string;
  customer: {
    email: string;
    first_name: string;
    last_name: string;
    phone: string;
  };
  metadata?: Record<string, unknown>;
  fee_charge_mode: "ADD_ON" | "DEDUCTED";
  return_url?: string;
  idempotencyKey: string;
};

export async function createSoftpayPayment(input: CreateSoftpayInput): Promise<SoftpayResult> {
  if (!/^\d+\.\d{2}$/.test(input.amount)) {
    throw new SasPayError("Montant de paiement invalide (format décimal requis).", 500, "invalid_amount");
  }
  const { idempotencyKey, ...body } = input;
  const result = await sasPayRequest<Partial<SoftpayResult>>("/payments/softpay/", {
    method: "POST",
    body,
    idempotencyKey,
  });
  if (!result?.id) {
    throw new SasPayError("SasPay n'a pas renvoyé d'identifiant de paiement.", 502, "missing_payment_id");
  }
  return {
    id: String(result.id),
    status: String(result.status ?? "PENDING"),
    checkout_url: typeof result.checkout_url === "string" ? result.checkout_url.trim() : "",
    message: typeof result.message === "string" ? result.message : undefined,
  };
}

export type CheckoutSessionResult = {
  id: string;
  slug: string;
  checkout_url: string;
  status: string;
};

export type CreateCheckoutSessionInput = {
  amount: string;
  currency: string;
  description: string;
  country: string;
  customer_email: string;
  customer_name: string;
  customer_phone?: string;
  return_url: string;
  metadata?: Record<string, unknown>;
  fee_charge_mode: "ADD_ON" | "DEDUCTED";
};

/**
 * Crée une session de paiement hébergée SasPay (page de paiement `checkout_url`).
 * L'endpoint ne prend pas en charge Idempotency-Key : chaque appel crée une session distincte
 * (sans débit tant qu'elle n'est pas payée).
 */
export async function createCheckoutSession(input: CreateCheckoutSessionInput): Promise<CheckoutSessionResult> {
  if (!/^\d+\.\d{2}$/.test(input.amount)) {
    throw new SasPayError("Montant de paiement invalide (format décimal requis).", 500, "invalid_amount");
  }
  const result = await sasPayRequest<Partial<CheckoutSessionResult>>("/checkout-sessions/", {
    method: "POST",
    body: input,
  });
  if (!result?.id || !result?.checkout_url) {
    throw new SasPayError("SasPay n'a pas renvoyé de page de paiement.", 502, "missing_checkout_url");
  }
  return {
    id: String(result.id),
    slug: String(result.slug ?? ""),
    checkout_url: String(result.checkout_url).trim(),
    status: String(result.status ?? "PENDING").toUpperCase(),
  };
}

export type CheckoutSessionStatus = {
  id: string;
  status: string;
  transactionId: string | null;
  transactionStatus: string | null;
  transactionReference: string | null;
};

/** Statut réel d'une session de checkout (revérifié côté gateway par SasPay). */
export async function getCheckoutSessionStatus(sessionId: string): Promise<CheckoutSessionStatus> {
  const result = await sasPayRequest<Record<string, unknown>>(
    `/checkout-sessions/${encodeURIComponent(sessionId)}/status/`,
    { method: "GET" },
  );
  const transactionId =
    typeof result.transaction_id === "string" && result.transaction_id.trim()
      ? result.transaction_id.trim()
      : null;
  return {
    id: String(result.id ?? sessionId),
    status: String(result.status ?? "PENDING").toUpperCase(),
    transactionId,
    transactionStatus:
      typeof result.transaction_status === "string" ? result.transaction_status.toUpperCase() : null,
    transactionReference:
      typeof result.transaction_reference === "string" ? result.transaction_reference : null,
  };
}

export type VerifiedPayment = {
  id: string;
  reference: string;
  status: string;
  requested_amount: string;
  debited_amount: string | null;
  net_amount: string | null;
  currency: string;
  description: string | null;
  updated_at: string | null;
  failure_reason: string | null;
};

export async function verifySasPayPayment(paymentId: string): Promise<VerifiedPayment> {
  const result = await sasPayRequest<Record<string, unknown>>(
    `/payments/${encodeURIComponent(paymentId)}/verify/`,
    { method: "GET" },
  );
  return {
    id: String(result.id ?? paymentId),
    reference: String(result.reference ?? ""),
    status: String(result.status ?? "PENDING").toUpperCase(),
    requested_amount: String(result.requested_amount ?? ""),
    debited_amount: result.debited_amount == null ? null : String(result.debited_amount),
    net_amount: result.net_amount == null ? null : String(result.net_amount),
    currency: String(result.currency ?? "XAF"),
    description: result.description == null ? null : String(result.description),
    updated_at: result.updated_at == null ? null : String(result.updated_at),
    failure_reason: result.failure_reason == null ? null : String(result.failure_reason),
  };
}

export async function retrySasPayPayment(
  paymentId: string,
  idempotencyKey: string,
): Promise<SoftpayResult> {
  const result = await sasPayRequest<Partial<SoftpayResult>>(
    `/payments/${encodeURIComponent(paymentId)}/retry/`,
    { method: "POST", body: {}, idempotencyKey },
  );
  return {
    id: String(result.id ?? paymentId),
    status: String(result.status ?? "PENDING"),
    checkout_url: typeof result.checkout_url === "string" ? result.checkout_url.trim() : "",
    message: typeof result.message === "string" ? result.message : undefined,
  };
}

const WEBHOOK_TOLERANCE_SECONDS = 300;

/** Vérifie l'âge (≤ 300 s) et la signature HMAC SHA-256 sur le corps brut. */
export function verifySasPayWebhook(
  rawBody: string,
  signatureHeader: string | null,
  timestampHeader: string | null,
  secret = (process.env.SASPAY_WEBHOOK_SECRET ?? "").trim(),
): { ok: boolean; reason?: string } {
  if (!secret) return { ok: false, reason: "webhook_not_configured" };
  if (!signatureHeader || !timestampHeader) return { ok: false, reason: "missing_headers" };
  const timestamp = Number(timestampHeader);
  if (!Number.isFinite(timestamp)) return { ok: false, reason: "invalid_timestamp" };
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestamp) > WEBHOOK_TOLERANCE_SECONDS) {
    return { ok: false, reason: "stale_timestamp" };
  }
  const expected = createHmac("sha256", secret)
    .update(`${timestampHeader}.${rawBody}`)
    .digest("hex");
  const a = Buffer.from(signatureHeader.trim().toLowerCase());
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, reason: "invalid_signature" };
  }
  return { ok: true };
}
