import { connection } from "next/server";
import { firstIssue, jsonError, readJson, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { createProspect, listProspects } from "@/lib/repo";
import { prospectSchema } from "@/lib/schemas";
import { trackServerEvent } from "@/lib/analytics/server";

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
    const created = await createProspect(userId, parsed.data);
    await trackServerEvent(userId, "prospect_created", { source: "manuel" });
    return Response.json(created, { status: 201 });
  } catch (error) {
    return serverError(error);
  }
}
