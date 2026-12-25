import { jsonError, parseId, readJson } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { researchError } from "@/lib/research/http";
import { saveResearchBrief } from "@/lib/research/service";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const userId = await requireUserId();
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    if (!body.data || typeof body.data !== "object" || Array.isArray(body.data)) {
      return jsonError("Brief invalide.");
    }
    const run = await saveResearchBrief(userId, id, body.data as Record<string, unknown>);
    return Response.json({ run });
  } catch (error) {
    return researchError(error);
  }
}
