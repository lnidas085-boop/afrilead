import { jsonError, readJson, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { getProfile } from "@/lib/repo";
import { answerPublicQuestion } from "@/lib/vitrine/chatbot";
import { effectiveVitrineProfile, getVitrineSettings, listVitrineServices } from "@/lib/vitrine/repo";

export async function POST(request: Request) {
  try {
    const userId = await requireUserId();
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const question = (body.data as { question?: unknown })?.question;
    if (typeof question !== "string" || question.trim().length < 2) {
      return jsonError("Posez une question pour tester l'assistant.");
    }
    const [settings, services, profile] = await Promise.all([
      getVitrineSettings(userId),
      listVitrineServices(userId),
      getProfile(userId),
    ]);
    const result = await answerPublicQuestion({
      ownerId: userId,
      slug: settings.slug,
      sessionId: `test-${userId}`,
      question: question.slice(0, 600),
      profile: effectiveVitrineProfile(profile, settings),
      services,
      persist: false,
    });
    return Response.json(result);
  } catch (error) {
    return serverError(error);
  }
}
