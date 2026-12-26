import { jsonError, parseId, readJson } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { assertWhatsAppAccess } from "@/lib/billing-service";
import { whatsappError } from "@/lib/whatsapp/http";
import { sendManualWhatsAppReply } from "@/lib/whatsapp/service";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const userId = await requireUserId();
    await assertWhatsAppAccess(userId);
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const conversation = await sendManualWhatsAppReply(userId, id, body.data);
    return Response.json({ conversation });
  } catch (error) {
    return whatsappError(error);
  }
}
