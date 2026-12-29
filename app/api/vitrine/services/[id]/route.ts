import { firstIssue, jsonError, parseId, readJson, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { deleteVitrineService, updateVitrineService } from "@/lib/vitrine/repo";
import { serviceSchema } from "@/lib/vitrine/validation";

export async function PUT(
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
    const parsed = serviceSchema.safeParse(body.data);
    if (!parsed.success) return jsonError(firstIssue(parsed.error));
    const service = await updateVitrineService(userId, id, parsed.data);
    if (!service) return jsonError("Service introuvable.", 404);
    return Response.json({ service });
  } catch (error) {
    return serverError(error);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await requireUserId();
    const { id: rawId } = await context.params;
    const id = parseId(rawId);
    if (!id) return jsonError("Identifiant invalide.");
    const deleted = await deleteVitrineService(userId, id);
    if (!deleted) return jsonError("Service introuvable.", 404);
    return Response.json({ ok: true });
  } catch (error) {
    return serverError(error);
  }
}
