import { z } from "zod";
import { firstIssue, jsonError, parseId, readJson } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { researchError } from "@/lib/research/http";
import { importResearchCandidates } from "@/lib/research/service";

type Context = { params: Promise<{ id: string }> };

const importSchema = z.object({
  candidateIds: z
    .array(z.number().int().positive())
    .min(1, "Sélectionnez au moins un candidat à importer.")
    .max(500, "Trop de candidats sélectionnés (500 maximum)."),
});

export async function POST(request: Request, { params }: Context) {
  try {
    const userId = await requireUserId();
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const parsed = importSchema.safeParse(body.data);
    if (!parsed.success) return jsonError(firstIssue(parsed.error));
    const result = await importResearchCandidates(userId, id, parsed.data.candidateIds);
    return Response.json(result);
  } catch (error) {
    return researchError(error);
  }
}
