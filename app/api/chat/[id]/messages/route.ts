import { jsonError, parseId, readJson, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { BillingError } from "@/lib/billing";
import { consumeCounters, refundCounters } from "@/lib/billing-service";
import { deriveThreadTitle, generateChatReply, MAX_CHAT_MESSAGE_CHARS } from "@/lib/chat";
import {
  addChatMessage,
  autoTitleChatThread,
  getChatThread,
  listChatMessages,
} from "@/lib/repo";
import type { ChatSendResponse } from "@/lib/types";

type Context = { params: Promise<{ id: string }> };

/** Envoie un message à l'assistant et renvoie sa réponse (IA ou mode démo). */
export async function POST(request: Request, { params }: Context) {
  try {
    const userId = await requireUserId();
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    const thread = await getChatThread(userId, id);
    if (!thread) return jsonError("Discussion introuvable.", 404);

    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const rawContent =
      body.data && typeof body.data === "object" && "content" in body.data
        ? (body.data as { content?: unknown }).content
        : undefined;
    if (typeof rawContent !== "string" || !rawContent.trim()) {
      return jsonError("Le message est vide.");
    }
    const content = rawContent.trim();
    if (content.length > MAX_CHAT_MESSAGE_CHARS) {
      return jsonError(
        `Message trop long : ${MAX_CHAT_MESSAGE_CHARS.toLocaleString("fr-FR")} caractères maximum.`,
      );
    }

    const previous = await listChatMessages(userId, id);
    const consumed = await consumeCounters(userId, { aiCredits: 1 });
    const userMessage = await addChatMessage(userId, id, "user", content);

    let reply;
    try {
      reply = await generateChatReply(userId, {
        message: content,
        history: previous.map((message) => ({
          role: message.role,
          content: message.content,
        })),
      });
    } catch (error) {
      await refundCounters(userId, consumed.periodStart, { aiCredits: 1 });
      if (error instanceof BillingError) {
        return jsonError(error.message, error.status, { code: error.code, upgradeRequired: true });
      }
      // Le message de l'utilisateur reste enregistré ; on signale l'échec proprement.
      console.error("[chat] génération de la réponse", error);
      return jsonError(
        "L'assistant n'a pas pu répondre pour le moment. Votre message est enregistré : réessayez dans un instant.",
        502,
        { userMessage },
      );
    }

    const assistantMessage = await addChatMessage(userId, id, "assistant", reply.content);
    const updatedThread =
      (await autoTitleChatThread(userId, id, deriveThreadTitle(content))) ?? thread;

    const payload: ChatSendResponse = {
      thread: updatedThread,
      userMessage,
      assistantMessage,
      mode: reply.mode,
      notice: reply.notice,
    };
    return Response.json(payload);
  } catch (error) {
    return serverError(error);
  }
}
