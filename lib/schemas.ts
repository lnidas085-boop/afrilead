import { z } from "zod";
import { STATUSES, EMAIL_LENGTH_VALUES, WHATSAPP_LENGTH_VALUES } from "./types";
import { isValidEmail } from "./links";

const optionalEmail = z
  .string()
  .trim()
  .max(254, "Adresse email trop longue")
  .refine((v) => v === "" || isValidEmail(v), "Adresse email invalide");

export const profileSchema = z.object({
  companyName: z.string().trim().max(200).default(""),
  activity: z.string().trim().max(300).default(""),
  offer: z.string().trim().max(4000).default(""),
  valueProps: z.string().trim().max(4000).default(""),
  zone: z.string().trim().max(300).default(""),
  tone: z.string().trim().max(200).default(""),
  website: z.string().trim().max(300).default(""),
  email: optionalEmail.default(""),
  phone: z.string().trim().max(50).default(""),
  signature: z.string().trim().max(1000).default(""),
  countryCode: z
    .string()
    .trim()
    .regex(/^\d{1,4}$/, "Indicatif pays invalide (chiffres uniquement, ex. 33)")
    .default("33"),
});

export const instructionsSchema = z.object({
  content: z.string().trim().max(8000).default(""),
  emailLength: z.enum(EMAIL_LENGTH_VALUES).default("moyen"),
  whatsappLength: z.enum(WHATSAPP_LENGTH_VALUES).default("court"),
  includeSignature: z.boolean().default(true),
  language: z.string().trim().max(50).default("Français"),
});

const ratingSchema = z
  .union([z.number(), z.null()])
  .refine((v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 5), "La note doit être un entier de 1 à 5");

export const prospectSchema = z.object({
  name: z.string().trim().min(1, "Le nom est obligatoire").max(200, "Nom trop long"),
  sector: z.string().trim().max(200).default(""),
  city: z.string().trim().max(150).default(""),
  email: optionalEmail.default(""),
  phone: z.string().trim().max(50).default(""),
  source: z.string().trim().max(200).default(""),
  rating: ratingSchema.default(null),
  status: z.enum(STATUSES).default("Nouveau"),
});

export const importSchema = z.object({
  rows: z
    .array(
      z.object({
        name: z.string().trim().max(200).default(""),
        sector: z.string().trim().max(200).default(""),
        city: z.string().trim().max(150).default(""),
        email: z.string().trim().max(254).default(""),
        phone: z.string().trim().max(50).default(""),
        source: z.string().trim().max(200).default(""),
        rating: z.number().nullable().default(null),
        status: z.string().trim().max(50).default(""),
      }),
    )
    .min(1, "Aucune ligne à importer")
    .max(5000, "Trop de lignes (5000 maximum)"),
});

export const draftSchema = z.object({
  subject: z.string().trim().max(300).default(""),
  emailBody: z.string().trim().max(20000).default(""),
  whatsappMessage: z.string().trim().max(4000).default(""),
});

export type ProfileInput = z.infer<typeof profileSchema>;
export type InstructionsInput = z.infer<typeof instructionsSchema>;
export type ProspectSchemaInput = z.infer<typeof prospectSchema>;
