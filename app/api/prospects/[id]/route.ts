import { connection } from "next/server";
import { firstIssue, jsonError, parseId, readJson, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { deleteProspect, getDraft, getProspect, updateProspect } from "@/lib/repo";
import { prospectSchema } from "@/lib/schemas";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  await connection();
  try {
    const userId = await requireUserId();
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    const prospect = await getProspect(userId, id);
    if (!prospect) return jsonError("Prospect introuvable.", 404);
    return Response.json({ prospect, draft: await getDraft(userId, id) });
  } catch (error) {
    return serverError(error);
  }
}

export async function PUT(request: Request, { params }: Context) {
  try {
    const userId = await requireUserId();
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const parsed = prospectSchema.safeParse(body.data);
    if (!parsed.success) return jsonError(firstIssue(parsed.error));
    const updated = await updateProspect(userId, id, parsed.data);
    if (!updated) return jsonError("Prospect introuvable.", 404);
    return Response.json(updated);
  } catch (error) {
    return serverError(error);
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  try {
    const userId = await requireUserId();
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    const deleted = await deleteProspect(userId, id);
    if (!deleted) return jsonError("Prospect introuvable.", 404);
    return Response.json({ ok: true });
  } catch (error) {
    return serverError(error);
  }
}
