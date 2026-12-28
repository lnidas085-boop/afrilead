import { timingSafeEqual } from "node:crypto";
import { jsonError, serverError } from "@/lib/api";
import { runWhatsAppWorkerTick } from "@/lib/whatsapp/worker";

// Le traitement d'un job (IA + envoi Evolution) peut prendre plusieurs dizaines de secondes.
export const maxDuration = 60;

function secretMatches(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const left = Buffer.from(provided, "utf8");
  const right = Buffer.from(expected, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function authorized(request: Request): boolean {
  const expected = (process.env.WHATSAPP_CRON_SECRET ?? "").trim();
  if (!expected) return false;
  const url = new URL(request.url);
  const querySecret = url.searchParams.get("secret") ?? "";
  const headerSecret = request.headers.get("x-cron-secret") ?? "";
  const authorization = request.headers.get("authorization") ?? "";
  const bearer = authorization.toLowerCase().startsWith("bearer ")
    ? authorization.slice(7).trim()
    : "";
  return (
    secretMatches(querySecret, expected) ||
    secretMatches(headerSecret, expected) ||
    secretMatches(bearer, expected)
  );
}

async function handle(request: Request): Promise<Response> {
  try {
    if (!(process.env.WHATSAPP_CRON_SECRET ?? "").trim()) {
      return jsonError("Cron WhatsApp non configuré côté serveur.", 503);
    }
    if (!authorized(request)) {
      return jsonError("Secret de cron invalide.", 401);
    }
    await runWhatsAppWorkerTick();
    return Response.json({ ok: true, at: new Date().toISOString() });
  } catch (error) {
    return serverError(error);
  }
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
