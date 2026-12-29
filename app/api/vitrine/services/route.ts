import { firstIssue, jsonError, readJson, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { assertVitrineCanAddService } from "@/lib/vitrine/limits";
import { createVitrineService, listVitrineServices } from "@/lib/vitrine/repo";
import { serviceSchema } from "@/lib/vitrine/validation";

export async function GET() {
  try {
    const userId = await requireUserId();
    return Response.json({ services: await listVitrineServices(userId) });
  } catch (error) {
    return serverError(error);
  }
}

export async function POST(request: Request) {
  try {
    const userId = await requireUserId();
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const parsed = serviceSchema.safeParse(body.data);
    if (!parsed.success) return jsonError(firstIssue(parsed.error));
    await assertVitrineCanAddService(userId);
    const service = await createVitrineService(userId, parsed.data);
    return Response.json({ service }, { status: 201 });
  } catch (error) {
    return serverError(error);
  }
}
