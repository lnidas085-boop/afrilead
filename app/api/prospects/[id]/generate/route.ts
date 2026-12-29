import { jsonError, parseId, serverError } from "@/lib/api";
import { AiError, generateDraft } from "@/lib/ai";
import { requireUserId } from "@/lib/auth/current-user";
import { consumeCounters, refundCounters } from "@/lib/billing-service";
import { generateDemoDraft } from "@/lib/demo";
import { MAX_DRAFT_INSTRUCTIONS_CHARS } from "@/lib/prompt";
import { getInstructions, getProfile, getProspect, saveDraft } from "@/lib/repo";
import { trackServerEvent } from "@/lib/analytics/server";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const userId = await requireUserId();
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    const prospect = await getProspect(userId, id);
    if (!prospect) return jsonError("Prospect introuvable.", 404);

    let customInstructions = "";
    const rawBody = await request.text();
    if (rawBody.trim()) {
      try {
        const payload = JSON.parse(rawBody) as { instructions?: unknown };
        if (typeof payload.instructions === "string") {
          customInstructions = payload.instructions
            .trim()
            .slice(0, MAX_DRAFT_INSTRUCTIONS_CHARS);
        }
      } catch {
        return jsonError("Requête invalide.");
      }
    }

    const profile = await getProfile(userId);
    const instructions = await getInstructions(userId);

    const consumed = await consumeCounters(userId, { drafts: 1, aiCredits: 1 });
    let content: { subject: string; emailBody: string; whatsappMessage: string };
    let generatedBy: "ia" | "demo" = "demo";
    let notice: string | null = null;

    try {
      try {
        const generated = await generateDraft(
          prospect,
          profile,
          instructions,
          customInstructions,
        );
        content = {
          subject: generated.subject,
          emailBody: generated.emailBody,
          whatsappMessage: generated.whatsappMessage,
        };
        generatedBy = generated.generatedBy === "ia" ? "ia" : "demo";
      } catch (error) {
        if (!(error instanceof AiError)) throw error;
        // Repli sur le gabarit local : le bouton produit toujours un brouillon exploitable,
        // avec une explication claire lorsque l'IA n'a pas pu répondre.
        content = generateDemoDraft(profile, instructions, prospect);
        generatedBy = "demo";
        notice = `L'IA n'a pas pu rédiger ce message : ${error.message} Un gabarit de secours a été généré à partir de votre profil et de cette fiche.`;
      }

      const draft = await saveDraft(userId, id, content, generatedBy);
      await trackServerEvent(userId, "draft_generated", { mode: generatedBy });
      return Response.json({ draft, mode: generatedBy, notice });
    } catch (error) {
      await refundCounters(userId, consumed.periodStart, { drafts: 1, aiCredits: 1 });
      throw error;
    }
  } catch (error) {
    return serverError(error);
  }
}
