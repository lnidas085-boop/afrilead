import BillingClient from "@/components/billing/BillingClient";

export const metadata = {
  title: "Abonnement & crédits — AfriLead",
  description:
    "Gérez votre offre AfriLead, suivez vos quotas et payez par Mobile Money (MTN MoMo ou Orange Money Cameroun) avec SasPay.",
};

export default function BillingPage() {
  return <BillingClient />;
}
