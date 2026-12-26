import { connection } from "next/server";
import { jsonError, readJson } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { assertWhatsAppAccess } from "@/lib/billing-service";
import { whatsappError } from "@/lib/whatsapp/http";
import {
  launchWhatsAppConversations,
  listWhatsAppConversations,
} from "@/lib/whatsapp/service";

export async function GET() {
  await connection();
  try {
    const userId = await requireUserId();
    await assertWhatsAppAccess(userId);
    return Response.json(await listWhatsAppConversations(userId));
  } catch (error) {
    return whatsappError(error);
  }
}

export async function POST(request: Request) {
  try {
    const userId = await requireUserId();
    await assertWhatsAppAccess(userId);
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    if (!body.data || typeof body.data !== "object" || Array.isArray(body.data)) {
      return jsonError("Sélection invalide.");
    }
    const result = await launchWhatsAppConversations(userId, body.data);
    return Response.json(result, { status: 201 });
  } catch (error) {
    return whatsappError(error);
  }
}
