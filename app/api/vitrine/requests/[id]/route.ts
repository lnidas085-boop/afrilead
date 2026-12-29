import { jsonError, parseId, readJson, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { updateVitrineRequestStatus } from "@/lib/vitrine/repo";
import type { VitrineRequestStatus } from "@/lib/vitrine/types";

const STATUSES: VitrineRequestStatus[] = ["nouveau", "en_cours", "traite"];

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await requireUserId();
    const { id: rawId } = await context.params;
    const id = parseId(rawId);
    if (!id) return jsonError("Identifiant invalide.");
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const status = (body.data as { status?: unknown })?.status;
    if (typeof status !== "string" || !STATUSES.includes(status as VitrineRequestStatus)) {
      return jsonError("Statut invalide.");
    }
    const updated = await updateVitrineRequestStatus(userId, id, status as VitrineRequestStatus);
    if (!updated) return jsonError("Demande introuvable.", 404);
    return Response.json({ request: updated });
  } catch (error) {
    return serverError(error);
  }
}
