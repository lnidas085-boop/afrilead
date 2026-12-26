import { connection } from "next/server";
import { requireUserId } from "@/lib/auth/current-user";
import { assertWhatsAppAccess } from "@/lib/billing-service";
import { whatsappError } from "@/lib/whatsapp/http";
import { listWhatsAppAvailableSessions } from "@/lib/whatsapp/service";

export async function GET() {
  await connection();
  try {
    const userId = await requireUserId();
    await assertWhatsAppAccess(userId);
    return Response.json({ sessions: await listWhatsAppAvailableSessions(userId) });
  } catch (error) {
    return whatsappError(error);
  }
}
