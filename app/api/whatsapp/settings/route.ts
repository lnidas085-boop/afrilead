import { jsonError, readJson } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { assertWhatsAppAccess } from "@/lib/billing-service";
import { whatsappError } from "@/lib/whatsapp/http";
import { saveWhatsAppSettingsFromInput } from "@/lib/whatsapp/service";

export async function PUT(request: Request) {
  try {
    const userId = await requireUserId();
    await assertWhatsAppAccess(userId);
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    if (!body.data || typeof body.data !== "object" || Array.isArray(body.data)) {
      return jsonError("Paramètres invalides.");
    }
    const settings = await saveWhatsAppSettingsFromInput(userId, body.data);
    return Response.json({ settings });
  } catch (error) {
    return whatsappError(error);
  }
}
