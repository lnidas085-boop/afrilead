import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import PublicVitrineClient from "@/components/vitrine/PublicVitrineClient";
import { getAiBackend } from "@/lib/ai";
import { effectiveVitrineProfile, getPublishedVitrineBySlug } from "@/lib/vitrine/repo";

export const instant = false;

type PageProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const vitrine = await getPublishedVitrineBySlug(slug);
  if (!vitrine) return { title: "Vitrine introuvable — AfriLead" };
  const company = effectiveVitrineProfile(vitrine.profile, vitrine.settings);
  const name = company.companyName || "Entreprise";
  const description =
    vitrine.settings.headline ||
    company.activity ||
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
  const company = effectiveVitrineProfile(vitrine.profile, vitrine.settings);

  return (
    <PublicVitrineClient
      vitrine={{
        slug: vitrine.settings.slug,
        settings: vitrine.settings,
        company: {
          name: company.companyName,
          activity: company.activity,
          offer: company.offer,
          valueProps: company.valueProps,
          zone: company.zone,
          website: company.website,
          email: company.email,
          phone: company.phone,
        },
        services: vitrine.services,
        chatbotReady,
      }}
    />
  );
}
