import { readJson } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { assertWhatsAppAccess } from "@/lib/billing-service";
import { whatsappError } from "@/lib/whatsapp/http";
import {
  createWhatsAppSession,
  deleteWhatsAppSession,
  useExistingWhatsAppSession,
} from "@/lib/whatsapp/service";

export async function POST(request: Request) {
  try {
    const userId = await requireUserId();
    await assertWhatsAppAccess(userId);
    const body = await readJson(request);
    const data =
      body.ok && body.data && typeof body.data === "object" && !Array.isArray(body.data)
        ? (body.data as { name?: unknown; sessionId?: unknown })
        : null;
    if (data && typeof data.sessionId === "string" && data.sessionId.trim()) {
      const existing = await useExistingWhatsAppSession(userId, data.sessionId);
      return Response.json(existing, { status: 200 });
    }
    const name = data ? data.name : undefined;
    const result = await createWhatsAppSession(userId, typeof name === "string" ? name : undefined);
    return Response.json(result, { status: 201 });
  } catch (error) {
    return whatsappError(error);
  }
}

export async function DELETE() {
  try {
    const userId = await requireUserId();
    await assertWhatsAppAccess(userId);
    await deleteWhatsAppSession(userId);
    return Response.json({ ok: true });
  } catch (error) {
    return whatsappError(error);
  }
}
