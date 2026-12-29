import VitrineClient from "@/components/vitrine/VitrineClient";

export const metadata = {
  title: "Ma vitrine — AfriLead",
  description:
    "Publiez la vitrine de votre entreprise, partagez-la sur WhatsApp et répondez aux questions de vos clients grâce à votre base de connaissances.",
};

export default function VitrinePage() {
  return <VitrineClient />;
}
