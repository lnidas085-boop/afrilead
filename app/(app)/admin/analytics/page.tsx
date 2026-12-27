import { notFound, redirect } from "next/navigation";
import { requireUserId } from "@/lib/auth/current-user";
import { isAnalyticsAdminUser } from "@/lib/analytics/server";
import AnalyticsDashboard from "@/components/admin/AnalyticsDashboard";

export const metadata = {
  title: "Analytics — Administration AfriLead",
  description: "Visiteurs, parcours, conversion et activité de l'agent WhatsApp.",
};

export default async function AdminAnalyticsPage() {
  let userId: string | null = null;
  try {
    userId = await requireUserId();
  } catch {
    userId = null;
  }
  if (!userId) redirect("/auth/sign-in");
  if (!(await isAnalyticsAdminUser(userId))) notFound();
  return <AnalyticsDashboard />;
}
