import { firstIssue, jsonError, readJson, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { importProspects } from "@/lib/repo";
import { importSchema } from "@/lib/schemas";
import { trackServerEvent } from "@/lib/analytics/server";

export async function POST(request: Request) {
  try {
    const userId = await requireUserId();
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const parsed = importSchema.safeParse(body.data);
    if (!parsed.success) return jsonError(firstIssue(parsed.error));

    const report = await importProspects(
      userId,
      parsed.data.rows.map((row) => ({
        ...row,
        status: row.status ?? "",
      })),
    );
    await trackServerEvent(userId, "prospects_imported", {
      rows: parsed.data.rows.length,
      imported: Number((report as { imported?: unknown }).imported ?? 0) || undefined,
    });
    return Response.json(report);
  } catch (error) {
    return serverError(error);
  }
}
