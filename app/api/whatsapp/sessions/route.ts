import { connection } from "next/server";
import { requireUserId } from "@/lib/auth/current-user";
import { whatsappError } from "@/lib/whatsapp/http";
import { listWhatsAppAvailableSessions } from "@/lib/whatsapp/service";

export async function GET() {
  await connection();
  try {
    await requireUserId();
    return Response.json({ sessions: await listWhatsAppAvailableSessions() });
  } catch (error) {
    return whatsappError(error);
  }
}
