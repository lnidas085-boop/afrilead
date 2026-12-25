import WhatsAppClient from "@/components/whatsapp/WhatsAppClient";

export const metadata = {
  title: "WhatsApp IA — AfriLead",
  description:
    "Agent WhatsApp autonome via WaaConnect : sélection manuelle des prospects, conversation sans invention, alertes leads chauds et prise de rendez-vous encadrée.",
};

export default function WhatsAppPage() {
  return <WhatsAppClient />;
}
