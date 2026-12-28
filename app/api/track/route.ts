import { jsonError } from "@/lib/api";
import { allowTrackingRequest, extractRequestMeta, ingestClientEvents, trackPayloadSchema } from "@/lib/analytics/ingest";

function allowedHost(): string {
  try {
    return new URL(process.env.APP_URL ?? "https://afrilead-ten.vercel.app").hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "afrilead-ten.vercel.app";
  }
}

/**
 * Collecte des événements de navigation (first-party).
 * Route publique appelée par le tracker navigateur uniquement après consentement.
 */
export async function POST(request: Request) {
  try {
    const meta = extractRequestMeta(request);
    if (!allowTrackingRequest(meta.ip)) {
      return new Response(null, { status: 429 });
    }
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError("Requête invalide.", 400);
    }
    const parsed = trackPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Événement invalide.", 400);
    }
    const accepted = await ingestClientEvents(parsed.data.events, {
      meta,
      allowedHost: allowedHost(),
    });
    return Response.json({ ok: true, accepted });
  } catch (error) {
    console.warn("[track] événement ignoré", error instanceof Error ? error.message : error);
    return Response.json({ ok: false, accepted: 0 });
  }
}
