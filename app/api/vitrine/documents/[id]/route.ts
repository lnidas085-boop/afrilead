import { jsonError, parseId, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { deleteVitrineDocument } from "@/lib/vitrine/repo";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await requireUserId();
    const { id: rawId } = await context.params;
    const id = parseId(rawId);
    if (!id) return jsonError("Identifiant invalide.");
    const deleted = await deleteVitrineDocument(userId, id);
    if (!deleted) return jsonError("Document introuvable.", 404);
    return Response.json({ ok: true });
  } catch (error) {
    return serverError(error);
  }
}
