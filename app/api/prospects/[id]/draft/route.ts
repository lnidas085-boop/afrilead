import { firstIssue, jsonError, parseId, readJson, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { getDraft, getProspect, saveDraft } from "@/lib/repo";
import { draftSchema } from "@/lib/schemas";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const userId = await requireUserId();
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    if (!(await getProspect(userId, id))) return jsonError("Prospect introuvable.", 404);

    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const parsed = draftSchema.safeParse(body.data);
    if (!parsed.success) return jsonError(firstIssue(parsed.error));

    const existing = await getDraft(userId, id);
    const draft = await saveDraft(userId, id, parsed.data, existing?.generatedBy ?? "manuel");
    return Response.json(draft);
  } catch (error) {
    return serverError(error);
  }
}
