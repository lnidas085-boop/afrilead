import type { Instructions, Profile, Prospect } from "./types";

export type GeneratedContent = {
  subject: string;
  emailBody: string;
  whatsappMessage: string;
};

/**
 * Mode démo : génère un brouillon à partir des seuls champs du profil, des
 * instructions et du prospect, sans aucun appel réseau et sans rien inventer.
 */
export function generateDemoDraft(
  profile: Profile,
  instructions: Instructions,
  prospect: Prospect,
): GeneratedContent {
  const company = profile.companyName.trim();
  const activity = profile.activity.trim();
  const offer = profile.offer.trim();
  const valueProps = profile.valueProps.trim();
  const zone = profile.zone.trim();

  const subject = company ? `Prise de contact — ${company}` : "Prise de contact";

  /* ---------------------------------- Email --------------------------------- */
  const greeting = `Bonjour${prospect.name.trim() ? " " + prospect.name.trim() : ""},`;
  const paragraphs: string[] = [greeting];

  let intro = company
    ? `Je me permets de vous contacter au nom de ${company}.`
    : "Je me permets de vous contacter.";
  const contextBits: string[] = [];
  if (prospect.sector.trim()) contextBits.push(`du secteur ${prospect.sector.trim()}`);
  if (prospect.city.trim()) contextBits.push(`basés à ${prospect.city.trim()}`);
  if (contextBits.length) {
    intro += ` Je prends contact avec des professionnels ${contextBits.join(" ")}.`;
  }
  paragraphs.push(intro);

  const presentation: string[] = [];
  if (activity) presentation.push(`Notre activité : ${activity}.`);
  if (offer) presentation.push(`Ce que nous proposons : ${offer}`);
  if (valueProps) presentation.push(`Ce qui nous distingue : ${valueProps}`);
  if (zone) presentation.push(`Zone d'intervention : ${zone}.`);
  if (presentation.length) paragraphs.push(presentation.join("\n"));

  paragraphs.push(
    "Si vous le souhaitez, nous pouvons échanger quelques minutes pour voir si notre offre peut vous être utile.",
  );

  const signature = profile.signature.trim();
  if (instructions.includeSignature && signature) {
    paragraphs.push(signature);
  } else if (instructions.includeSignature) {
    paragraphs.push(company ? `Cordialement,\n${company}` : "Cordialement,");
  } else {
    paragraphs.push("Cordialement,");
  }

  const emailBody = paragraphs.join("\n\n");

  /* -------------------------------- WhatsApp -------------------------------- */
  const waParts: string[] = [`Bonjour${prospect.name.trim() ? " " + prospect.name.trim() : ""},`];
  if (company && activity) {
    waParts.push(`ici ${company} (${activity}). Je me permets de vous contacter car notre offre pourrait vous intéresser : ${offer || valueProps || activity}.`);
  } else if (company) {
    waParts.push(`ici ${company}. Je me permets de vous contacter au sujet de notre offre${offer ? ` : ${offer}` : ""}.`);
  } else if (activity || offer || valueProps) {
    waParts.push(`je me permets de vous contacter au sujet de notre offre${offer ? ` : ${offer}` : activity ? ` (${activity})` : valueProps ? ` : ${valueProps}` : ""}.`);
  } else {
    waParts.push("je me permets de vous contacter pour un premier échange.");
  }
  waParts.push("Seriez-vous disponible pour un bref échange ?");

  let whatsappMessage = waParts.join(" ");
  const maxWa = instructions.whatsappLength === "tres_court" ? 220 : instructions.whatsappLength === "court" ? 360 : 520;
  if (whatsappMessage.length > maxWa) {
    whatsappMessage = whatsappMessage.slice(0, maxWa - 1).trimEnd() + "…";
  }

  return { subject, emailBody, whatsappMessage };
}
