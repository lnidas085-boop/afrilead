import { requireUserId } from "@/lib/auth/current-user";
import { whatsappError } from "@/lib/whatsapp/http";
import { connectWhatsAppSession } from "@/lib/whatsapp/service";

export async function POST() {
  try {
    const userId = await requireUserId();
    const session = await connectWhatsAppSession(userId);
    return Response.json({ session });
  } catch (error) {
    return whatsappError(error);
  }
}
