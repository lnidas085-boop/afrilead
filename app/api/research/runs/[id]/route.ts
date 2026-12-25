import { connection } from "next/server";
import { jsonError, parseId } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { researchError } from "@/lib/research/http";
import { deleteResearchRun, getResearchRunDetail } from "@/lib/research/service";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  await connection();
  try {
    const userId = await requireUserId();
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    return Response.json({ run: await getResearchRunDetail(userId, id) });
  } catch (error) {
    return researchError(error);
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  try {
    const userId = await requireUserId();
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    await deleteResearchRun(userId, id);
    return Response.json({ ok: true });
  } catch (error) {
    return researchError(error);
  }
}
