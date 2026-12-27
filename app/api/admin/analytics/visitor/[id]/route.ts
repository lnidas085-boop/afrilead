import { connection } from "next/server";
import { jsonError, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { isAnalyticsAdminUser } from "@/lib/analytics/server";
import { getVisitorDetail } from "@/lib/analytics/queries";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  await connection();
  try {
    const userId = await requireUserId();
    if (!(await isAnalyticsAdminUser(userId))) {
      return jsonError("Accès réservé à l'administrateur.", 403);
    }
    const id = (await params).id;
    const detail = await getVisitorDetail(id);
    if (!detail) return jsonError("Visiteur introuvable.", 404);
    return Response.json(detail);
  } catch (error) {
    return serverError(error);
  }
}
