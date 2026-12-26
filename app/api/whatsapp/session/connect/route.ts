import { requireUserId } from "@/lib/auth/current-user";
import { assertWhatsAppAccess } from "@/lib/billing-service";
import { whatsappError } from "@/lib/whatsapp/http";
import { connectWhatsAppSession } from "@/lib/whatsapp/service";

export async function POST() {
  try {
    const userId = await requireUserId();
    await assertWhatsAppAccess(userId);
    const session = await connectWhatsAppSession(userId);
    return Response.json({ session });
  } catch (error) {
    return whatsappError(error);
  }
}
