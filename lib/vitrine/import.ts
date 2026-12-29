import { z } from "zod";
import {
  AiError,
  createJsonCompletion,
  getAiBackend,
  parseJsonLoose,
  type ProviderMessage,
} from "../ai";
import { normalizeWebsiteUrl } from "../website-import";

export type VitrineImportFields = {
  companyName: string;
  activity: string;
  offer: string;
  valueProps: string;
  headline: string;
  description: string;
  hours: string;
  zone: string;
  contactEmail: string;
  contactPhone: string;
  whatsapp: string;
};

const FIELD_LIMITS: Record<keyof VitrineImportFields, number> = {
  companyName: 160,
  activity: 300,
  offer: 2000,
  valueProps: 2000,
  headline: 200,
  description: 4000,
  hours: 500,
  zone: 300,
  contactEmail: 254,
  contactPhone: 50,
  whatsapp: 50,
};

const emptyFields = (): VitrineImportFields => ({
  companyName: "",
  activity: "",
  offer: "",
  valueProps: "",
  headline: "",
  description: "",
  hours: "",
  zone: "",
  contactEmail: "",
  contactPhone: "",
  whatsapp: "",
});

const looseText = z
  .unknown()
  .transform((value) => {
    if (typeof value === "string") return value.trim();
    if (Array.isArray(value)) return value.map((item) => String(item)).filter(Boolean).join("\n");
    return "";
  });

const aiFieldsSchema = z.object({
  companyName: looseText,
  activity: looseText,
  offer: looseText,
  valueProps: looseText,
  headline: looseText,
  description: looseText,
  hours: looseText,
  zone: looseText,
  contactEmail: looseText,
  contactPhone: looseText,
  whatsapp: looseText,
});

const VITRINE_AI_PROMPT = `Tu pré-remplis les informations publiques d'une vitrine d'entreprise à partir du contenu de son site web.

Règles absolues :
- Utilise uniquement les informations présentes dans le contenu fourni. N'invente aucun nom, chiffre, client, prix, label, délai, adresse, e-mail, téléphone, horaire ou garantie.
- Si une information est absente ou incertaine, renvoie une chaîne vide pour le champ concerné.
- Ne déduis pas un secteur, une offre, une zone ou des horaires qui ne seraient pas explicitement mentionnés.
- Recopie les e-mails et téléphones tels qu'ils figurent sur le site (téléphone au format lisible).
- Pour "whatsapp", mets uniquement le numéro au format international sans "+" (ex. 237699000001) s'il est mentionné comme numéro WhatsApp ou téléphone mobile principal ; sinon chaîne vide.
- Rédige en français si le contenu est en français ; sinon conserve la langue principale du site.
- Réponds uniquement par un objet JSON valide, sans texte autour ni balises Markdown.

Format JSON attendu :
{
  "companyName": "nom officiel de l'entreprise (160 caractères max)",
  "activity": "secteur d'activité en une courte phrase (300 caractères max)",
  "offer": "produits et services concrets avec les modalités mentionnées, en puces ou phrases courtes (2000 caractères max)",
  "valueProps": "arguments vérifiables présents sur le site : ancienneté, chiffres, labels, garanties, différenciateurs (2000 caractères max)",
  "headline": "accroche courte et fidèle au positionnement du site (200 caractères max), ou chaîne vide",
  "description": "présentation de l'entreprise en 2 à 4 phrases, à partir du contenu du site uniquement (2000 caractères max)",
  "hours": "horaires d'ouverture ou de disponibilité mentionnés (500 caractères max), ou chaîne vide",
  "zone": "villes, régions ou pays desservis si mentionnés (300 caractères max), ou chaîne vide",
  "contactEmail": "e-mail de contact principal, ou chaîne vide",
  "contactPhone": "téléphone principal, ou chaîne vide",
  "whatsapp": "numéro WhatsApp au format international sans +, ou chaîne vide"
}`;

function clipFields(raw: Partial<VitrineImportFields>): VitrineImportFields {
  const fields = emptyFields();
  for (const key of Object.keys(FIELD_LIMITS) as (keyof VitrineImportFields)[]) {
    const value = typeof raw[key] === "string" ? raw[key]!.trim() : "";
    fields[key] = value.slice(0, FIELD_LIMITS[key]);
  }
  return fields;
}

function normalizeWhatsapp(raw: string, countryCode: string): string {
  let digits = raw.replace(/\D+/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("0") && digits.length === 10) digits = digits.slice(1);
  const dial = (countryCode || "237").replace(/\D+/g, "");
  if (dial && /^\d{9}$/.test(digits)) return `${dial}${digits}`;
  return digits;
}

function localFieldsFromText(text: string): VitrineImportFields {
  const fields = emptyFields();
  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if (email) fields.contactEmail = email[0].toLowerCase().slice(0, 254);
  const phone = text.match(/(?:\+?\d[\d\s.-]{6,}\d)/);
  if (phone) {
    const readable = phone[0].replace(/\s+/g, " ").trim();
    fields.contactPhone = readable.slice(0, 50);
    const digits = readable.replace(/\D+/g, "");
    if (digits.length >= 9) fields.whatsapp = digits.slice(0, 50);
  }
  return fields;
}

export function hasVitrineImportableFields(fields: VitrineImportFields): boolean {
  return Object.values(fields).some((value) => value.trim().length > 0);
}

export async function extractVitrineFieldsFromText(
  text: string,
  website: string,
  countryCode = "237",
): Promise<VitrineImportFields> {
  const normalizedText = text.replace(/\s+/g, " ").trim();
  if (normalizedText.length < 40) {
    throw new AiError("Le site ne contient pas assez de texte exploitable.");
  }

  if (getAiBackend() === "demo") {
    const fallback = localFieldsFromText(text);
    if (!hasVitrineImportableFields(fallback)) {
      throw new AiError(
        "L'IA n'est pas configurée et aucune coordonnée n'a pu être détectée sur le site.",
      );
    }
    fallback.whatsapp = normalizeWhatsapp(fallback.whatsapp, countryCode);
    return fallback;
  }

  const messages: ProviderMessage[] = [
    { role: "system", content: VITRINE_AI_PROMPT },
    {
      role: "user",
      content: `Pré-remplis les informations de la vitrine à partir de ce site web (${website}) au format JSON demandé.\n\nCONTENU DU SITE :\n${text.slice(0, 18_000)}`,
    },
  ];

  const content = await createJsonCompletion(messages, { temperature: 0.1, timeoutMs: 60_000 });

  let parsed: unknown;
  try {
    parsed = parseJsonLoose(content);
  } catch {
    throw new AiError("La réponse de l'IA n'est pas exploitable (format inattendu).");
  }

  const root =
    parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  const candidate =
    root.fields && typeof root.fields === "object" && !Array.isArray(root.fields)
      ? (root.fields as Record<string, unknown>)
      : root;
  const validated = aiFieldsSchema.safeParse(candidate);
  if (!validated.success) {
    throw new AiError("La réponse de l'IA est incomplète ou mal formée.");
  }

  const fields = clipFields(validated.data);
  const fallback = localFieldsFromText(text);
  if (!fields.contactEmail && fallback.contactEmail) fields.contactEmail = fallback.contactEmail;
  if (!fields.contactPhone && fallback.contactPhone) fields.contactPhone = fallback.contactPhone;
  if (!fields.whatsapp && fallback.whatsapp) fields.whatsapp = fallback.whatsapp;
  if (fields.whatsapp) fields.whatsapp = normalizeWhatsapp(fields.whatsapp, countryCode);
  fields.whatsapp = fields.whatsapp.slice(0, FIELD_LIMITS.whatsapp);
  return fields;
}

export { normalizeWebsiteUrl };
