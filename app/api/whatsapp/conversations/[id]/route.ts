import { connection } from "next/server";
import { jsonError, parseId, readJson } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { assertWhatsAppAccess } from "@/lib/billing-service";
import { whatsappError } from "@/lib/whatsapp/http";
import {
  getWhatsAppConversation,
  updateWhatsAppConversation,
} from "@/lib/whatsapp/service";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  await connection();
  try {
    const userId = await requireUserId();
    await assertWhatsAppAccess(userId);
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    return Response.json({ conversation: await getWhatsAppConversation(userId, id) });
  } catch (error) {
    return whatsappError(error);
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    const userId = await requireUserId();
    await assertWhatsAppAccess(userId);
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const conversation = await updateWhatsAppConversation(userId, id, body.data);
    return Response.json({ conversation });
  } catch (error) {
    return whatsappError(error);
  }
}
