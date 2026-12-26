import { z } from "zod";
import { firstIssue, jsonError, readJson, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { deleteProspects } from "@/lib/repo";

const schema = z.object({
  ids: z
    .array(z.number().int().positive())
    .min(1, "Aucun prospect sélectionné.")
    .max(500, "Trop de prospects sélectionnés (500 maximum)."),
});

/** Suppression groupée de prospects appartenant à l'utilisateur connecté. */
export async function POST(request: Request) {
  try {
    const userId = await requireUserId();
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const parsed = schema.safeParse(body.data);
    if (!parsed.success) return jsonError(firstIssue(parsed.error));
    const deleted = await deleteProspects(userId, parsed.data.ids);
    return Response.json({ ok: true, deleted });
  } catch (error) {
    return serverError(error);
  }
}
