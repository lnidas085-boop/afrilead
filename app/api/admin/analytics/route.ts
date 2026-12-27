import { connection } from "next/server";
import { jsonError, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { isAnalyticsAdminUser } from "@/lib/analytics/server";
import { getAnalyticsOverview } from "@/lib/analytics/queries";

export async function GET(request: Request) {
  await connection();
  try {
    const userId = await requireUserId();
    if (!(await isAnalyticsAdminUser(userId))) {
      return jsonError("Accès réservé à l'administrateur.", 403);
    }
    const range = new URL(request.url).searchParams.get("range");
    return Response.json(await getAnalyticsOverview(range));
  } catch (error) {
    return serverError(error);
  }
}
