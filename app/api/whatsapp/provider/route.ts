import { jsonError, readJson } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { assertWhatsAppAccess } from "@/lib/billing-service";
import { whatsappError } from "@/lib/whatsapp/http";
import { selectWhatsAppProvider } from "@/lib/whatsapp/service";

export async function POST(request: Request) {
  try {
    const userId = await requireUserId();
    await assertWhatsAppAccess(userId);
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const data =
      body.data && typeof body.data === "object" && !Array.isArray(body.data)
        ? (body.data as { provider?: unknown })
        : null;
    const status = await selectWhatsAppProvider(userId, data?.provider);
    return Response.json(status);
  } catch (error) {
    return whatsappError(error);
  }
}
