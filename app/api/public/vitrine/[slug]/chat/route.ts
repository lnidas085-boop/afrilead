import { jsonError, readJson, serverError } from "@/lib/api";
import { answerPublicQuestion } from "@/lib/vitrine/chatbot";
import { effectiveVitrineProfile, getPublishedVitrineBySlug } from "@/lib/vitrine/repo";

export const maxDuration = 60;

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params;
    const vitrine = await getPublishedVitrineBySlug(slug);
    if (!vitrine) return jsonError("Vitrine introuvable.", 404);
    if (!vitrine.settings.chatbotEnabled) {
      return jsonError("L'assistant de cette entreprise est désactivé.", 403);
    }
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const data = body.data as { question?: unknown; sessionId?: unknown };
    const question = typeof data.question === "string" ? data.question.trim() : "";
    const sessionId =
      typeof data.sessionId === "string" && data.sessionId.trim()
        ? data.sessionId.trim().slice(0, 80)
        : "";
    if (question.length < 2) return jsonError("Posez une question.");
    if (question.length > 800) return jsonError("Question trop longue.");
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(sessionId)) return jsonError("Session invalide.");

    const result = await answerPublicQuestion({
      ownerId: vitrine.ownerId,
      slug: vitrine.settings.slug,
      sessionId,
      question,
      profile: effectiveVitrineProfile(vitrine.profile, vitrine.settings),
      services: vitrine.services,
      persist: true,
    });
    return Response.json(result);
  } catch (error) {
    return serverError(error);
  }
}
