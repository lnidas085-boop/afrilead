import { jsonError, parseId } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { researchError } from "@/lib/research/http";
import { startResearchRun } from "@/lib/research/service";
import { trackServerEvent } from "@/lib/analytics/server";

type Context = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Context) {
  try {
    const userId = await requireUserId();
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    const run = await startResearchRun(userId, id);
    await trackServerEvent(userId, "research_started", {});
    return Response.json({ run });
  } catch (error) {
    return researchError(error);
  }
}
