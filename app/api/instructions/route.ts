import { connection } from "next/server";
import { firstIssue, jsonError, readJson, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { getInstructions, saveInstructions } from "@/lib/repo";
import { instructionsSchema } from "@/lib/schemas";

export async function GET() {
  await connection();
  try {
    const userId = await requireUserId();
    return Response.json(await getInstructions(userId));
  } catch (error) {
    return serverError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const userId = await requireUserId();
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const parsed = instructionsSchema.safeParse(body.data);
    if (!parsed.success) return jsonError(firstIssue(parsed.error));
    return Response.json(await saveInstructions(userId, parsed.data));
  } catch (error) {
    return serverError(error);
  }
}
