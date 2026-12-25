import { connection } from "next/server";
import { jsonError, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { createChatThread, listChatThreads } from "@/lib/repo";

/** Liste des discussions de l'assistant, la plus récente en premier. */
export async function GET() {
  await connection();
  try {
    const userId = await requireUserId();
    return Response.json({ threads: await listChatThreads(userId) });
  } catch (error) {
    return serverError(error);
  }
}

/** Crée une nouvelle discussion vierge. */
export async function POST(request: Request) {
  try {
    const userId = await requireUserId();
    let title: string | undefined;
    const raw = await request.text();
    if (raw.trim()) {
      let data: unknown;
      try {
        data = JSON.parse(raw);
      } catch {
        return jsonError("Requête invalide.");
      }
      if (data && typeof data === "object" && "title" in data) {
        const value = (data as { title?: unknown }).title;
        if (typeof value === "string") title = value.trim().slice(0, 90) || undefined;
      }
    }
    const thread = await createChatThread(userId, title);
    return Response.json({ thread }, { status: 201 });
  } catch (error) {
    return serverError(error);
  }
}
