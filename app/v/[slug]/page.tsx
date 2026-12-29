import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import PublicVitrineClient from "@/components/vitrine/PublicVitrineClient";
import { getAiBackend } from "@/lib/ai";
import { getPublishedVitrineBySlug } from "@/lib/vitrine/repo";

export const instant = false;

type PageProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const vitrine = await getPublishedVitrineBySlug(slug);
  if (!vitrine) return { title: "Vitrine introuvable — AfriLead" };
  const name = vitrine.profile.companyName || "Entreprise";
  const description =
    vitrine.settings.headline ||
    vitrine.profile.activity ||
    `Découvrez les services de ${name} et posez vos questions.`;
  return {
    title: `${name} — Services et contact`,
    description: description.slice(0, 300),
  };
}

export default async function PublicVitrinePage({ params }: PageProps) {
  await connection();
  const { slug } = await params;
  const vitrine = await getPublishedVitrineBySlug(slug);
  if (!vitrine) notFound();

  const chatbotReady = vitrine.settings.chatbotEnabled && getAiBackend() !== "demo";

  return (
    <PublicVitrineClient
      vitrine={{
        slug: vitrine.settings.slug,
        settings: vitrine.settings,
        company: {
          name: vitrine.profile.companyName,
          activity: vitrine.profile.activity,
          offer: vitrine.profile.offer,
          valueProps: vitrine.profile.valueProps,
          zone: vitrine.settings.zone || vitrine.profile.zone,
          website: vitrine.profile.website,
          email: vitrine.settings.contactEmail || vitrine.profile.email,
          phone: vitrine.settings.contactPhone || vitrine.profile.phone,
        },
        services: vitrine.services,
        chatbotReady,
      }}
    />
  );
}
