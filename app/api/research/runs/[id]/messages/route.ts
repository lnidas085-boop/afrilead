import { jsonError, parseId, readJson } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { researchError } from "@/lib/research/http";
import { sendResearchMessage } from "@/lib/research/service";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const userId = await requireUserId();
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const data = body.data as { message?: unknown } | null;
    if (!data || typeof data.message !== "string") {
      return jsonError("Le message est obligatoire.");
    }
    if (data.message.trim().length === 0) {
      return jsonError("Écrivez un message avant de l'envoyer.");
    }
    if (data.message.length > 2000) {
      return jsonError("Message trop long (2000 caractères maximum).");
    }
    const result = await sendResearchMessage(userId, id, data.message);
    return Response.json(result);
  } catch (error) {
    return researchError(error);
  }
}
