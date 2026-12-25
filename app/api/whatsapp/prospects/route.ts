import { connection } from "next/server";
import { requireUserId } from "@/lib/auth/current-user";
import { whatsappError } from "@/lib/whatsapp/http";
import { listWhatsAppProspects } from "@/lib/whatsapp/service";

export async function GET() {
  await connection();
  try {
    const userId = await requireUserId();
    return Response.json({ prospects: await listWhatsAppProspects(userId) });
  } catch (error) {
    return whatsappError(error);
  }
}
