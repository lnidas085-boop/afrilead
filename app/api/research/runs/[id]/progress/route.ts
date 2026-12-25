import { connection } from "next/server";
import { jsonError, parseId } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { researchError } from "@/lib/research/http";
import { getResearchProgress } from "@/lib/research/service";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  await connection();
  try {
    const userId = await requireUserId();
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    const run = await getResearchProgress(userId, id);
    return Response.json({ run });
  } catch (error) {
    return researchError(error);
  }
}
