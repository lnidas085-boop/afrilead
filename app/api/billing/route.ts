import { connection } from "next/server";
import { serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { PLANS } from "@/lib/billing";
import { getBillingSummary } from "@/lib/billing-service";
import { isSasPayConfigured } from "@/lib/saspay";
import { isAnalyticsAdminUser } from "@/lib/analytics/server";

export async function GET() {
  await connection();
  try {
    const userId = await requireUserId();
    const billing = await getBillingSummary(userId);
    return Response.json({
      billing,
      plans: PLANS,
      saspayConfigured: isSasPayConfigured(),
      analyticsAdmin: await isAnalyticsAdminUser(userId),
    });
  } catch (error) {
    return serverError(error);
  }
}
