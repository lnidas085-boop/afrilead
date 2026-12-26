import { readJson } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { assertWhatsAppAccess } from "@/lib/billing-service";
import { whatsappError } from "@/lib/whatsapp/http";
import { requestWhatsAppPairingCode } from "@/lib/whatsapp/service";

export async function POST(request: Request) {
  try {
    const userId = await requireUserId();
    await assertWhatsAppAccess(userId);
    const body = await readJson(request);
    const data =
      body.ok && body.data && typeof body.data === "object" && !Array.isArray(body.data)
        ? (body.data as { phone?: unknown })
        : null;
    const phone = data && typeof data.phone === "string" ? data.phone : "";
    return Response.json(await requestWhatsAppPairingCode(userId, phone));
  } catch (error) {
    return whatsappError(error);
  }
}
