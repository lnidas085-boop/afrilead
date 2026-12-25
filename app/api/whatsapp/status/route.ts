import { connection } from "next/server";
import { requireUserId } from "@/lib/auth/current-user";
import { whatsappError } from "@/lib/whatsapp/http";
import { getWhatsAppStatus } from "@/lib/whatsapp/service";

export async function GET(request: Request) {
  await connection();
  try {
    const userId = await requireUserId();
    const probe = new URL(request.url).searchParams.get("probe") === "1";
    return Response.json(await getWhatsAppStatus(userId, probe));
  } catch (error) {
    return whatsappError(error);
  }
}
