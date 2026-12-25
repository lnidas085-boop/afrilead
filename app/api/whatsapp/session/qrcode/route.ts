import { connection } from "next/server";
import { requireUserId } from "@/lib/auth/current-user";
import { whatsappError } from "@/lib/whatsapp/http";
import { getWhatsAppQrCode } from "@/lib/whatsapp/service";

export async function GET() {
  await connection();
  try {
    const userId = await requireUserId();
    return Response.json(await getWhatsAppQrCode(userId));
  } catch (error) {
    return whatsappError(error);
  }
}
