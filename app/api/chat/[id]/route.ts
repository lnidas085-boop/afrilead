import { connection } from "next/server";
import { jsonError, parseId, readJson, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { deleteChatThread, getChatThread, listChatMessages, renameChatThread } from "@/lib/repo";

type Context = { params: Promise<{ id: string }> };

/** Détail d'une discussion et ses messages. */
export async function GET(_request: Request, { params }: Context) {
  await connection();
  try {
    const userId = await requireUserId();
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    const thread = await getChatThread(userId, id);
    if (!thread) return jsonError("Discussion introuvable.", 404);
    return Response.json({ thread, messages: await listChatMessages(userId, id) });
  } catch (error) {
    return serverError(error);
  }
}

/** Renomme une discussion. */
export async function PATCH(request: Request, { params }: Context) {
  try {
    const userId = await requireUserId();
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const rawTitle =
      body.data && typeof body.data === "object" && "title" in body.data
        ? (body.data as { title?: unknown }).title
        : undefined;
    if (typeof rawTitle !== "string" || !rawTitle.trim()) {
      return jsonError("Le titre est obligatoire.");
    }
    if (rawTitle.trim().length > 90) {
      return jsonError("Le titre est trop long (90 caractères maximum).");
    }
    const thread = await renameChatThread(userId, id, rawTitle);
    if (!thread) return jsonError("Discussion introuvable.", 404);
    return Response.json({ thread });
  } catch (error) {
    return serverError(error);
  }
}

/** Supprime une discussion et ses messages. */
export async function DELETE(_request: Request, { params }: Context) {
  try {
    const userId = await requireUserId();
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    const deleted = await deleteChatThread(userId, id);
    if (!deleted) return jsonError("Discussion introuvable.", 404);
    return Response.json({ ok: true });
  } catch (error) {
    return serverError(error);
  }
}
