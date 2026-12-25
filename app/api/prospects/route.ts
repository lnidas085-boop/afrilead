import { connection } from "next/server";
import { firstIssue, jsonError, readJson, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { createProspect, listProspects } from "@/lib/repo";
import { prospectSchema } from "@/lib/schemas";

export async function GET() {
  await connection();
  try {
    const userId = await requireUserId();
    return Response.json(await listProspects(userId));
  } catch (error) {
    return serverError(error);
  }
}

export async function POST(request: Request) {
  try {
    const userId = await requireUserId();
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const parsed = prospectSchema.safeParse(body.data);
    if (!parsed.success) return jsonError(firstIssue(parsed.error));
    return Response.json(await createProspect(userId, parsed.data), { status: 201 });
  } catch (error) {
    return serverError(error);
  }
}
