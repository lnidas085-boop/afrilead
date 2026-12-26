import { connection } from "next/server";
import { redirect } from "next/navigation";
import { requireUserId } from "@/lib/auth/current-user";
import { BillingError } from "@/lib/billing";
import { assertWhatsAppAccess } from "@/lib/billing-service";
import WhatsAppClient from "@/components/whatsapp/WhatsAppClient";

export const metadata = {
  title: "WhatsApp IA — AfriLead",
  description:
    "Agent WhatsApp autonome via Evolution API (et WaaConnect pour l'administrateur) : sélection manuelle des prospects, conversation sans invention, alertes leads chauds et prise de rendez-vous encadrée.",
};

export default async function WhatsAppPage() {
  await connection();
  const userId = await requireUserId();
  try {
    await assertWhatsAppAccess(userId);
  } catch (error) {
    if (error instanceof BillingError) redirect("/abonnement");
    throw error;
  }
  return <WhatsAppClient />;
}
