import { jsonError, readJson, serverError } from "@/lib/api";
import { createVitrineRequest, getPublishedVitrineBySlug } from "@/lib/vitrine/repo";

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
    const data = body.data as Record<string, unknown>;
    const name = typeof data.name === "string" ? data.name.trim().slice(0, 120) : "";
    const email = typeof data.email === "string" ? data.email.trim().slice(0, 254) : "";
    const phone = typeof data.phone === "string" ? data.phone.trim().slice(0, 50) : "";
    const message = typeof data.message === "string" ? data.message.trim().slice(0, 2500) : "";
    if (message.length < 5) return jsonError("Décrivez votre demande en quelques mots.");
    if (!name && !email && !phone) {
      return jsonError("Indiquez au moins un moyen de vous recontacter.");
    }
    const created = await createVitrineRequest(vitrine.ownerId, {
      name,
      email,
      phone,
      message,
    });
    return Response.json({ ok: true, requestId: created.id }, { status: 201 });
  } catch (error) {
    return serverError(error);
  }
}
