import { jsonError, readJson, serverError } from "@/lib/api";
import { getPublishedVitrineBySlug, recordVitrineEvent } from "@/lib/vitrine/repo";

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params;
    const vitrine = await getPublishedVitrineBySlug(slug);
    if (!vitrine) return jsonError("Vitrine introuvable.", 404);
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const type = (body.data as { type?: unknown })?.type;
    if (type !== "view" && type !== "whatsapp_click") {
      return jsonError("Événement invalide.");
    }
    await recordVitrineEvent(vitrine.ownerId, type);
    return Response.json({ ok: true });
  } catch (error) {
    return serverError(error);
  }
}
