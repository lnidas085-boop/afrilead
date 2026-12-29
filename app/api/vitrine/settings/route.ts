import { z } from "zod";
import { firstIssue, jsonError, readJson, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { isValidSlug, saveVitrineSettings } from "@/lib/vitrine/repo";

const settingsSchema = z.object({
  slug: z.string().trim().max(60).default(""),
  published: z.boolean().default(false),
  companyName: z.string().trim().max(160).default(""),
  activity: z.string().trim().max(300).default(""),
  offer: z.string().trim().max(2000).default(""),
  valueProps: z.string().trim().max(2000).default(""),
  headline: z.string().trim().max(200).default(""),
  description: z.string().trim().max(4000).default(""),
  hours: z.string().trim().max(500).default(""),
  zone: z.string().trim().max(300).default(""),
  contactEmail: z.string().trim().max(254).default(""),
  contactPhone: z.string().trim().max(50).default(""),
  whatsapp: z.string().trim().max(50).default(""),
  chatbotEnabled: z.boolean().default(true),
});

export async function PUT(request: Request) {
  try {
    const userId = await requireUserId();
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const parsed = settingsSchema.safeParse(body.data);
    if (!parsed.success) return jsonError(firstIssue(parsed.error));
    if (parsed.data.slug && !isValidSlug(parsed.data.slug)) {
      return jsonError("Le lien ne doit contenir que des minuscules, chiffres et tirets (3 caractères minimum).");
    }
    if (
      parsed.data.published &&
      parsed.data.slug &&
      parsed.data.slug.length < 3
    ) {
      return jsonError("Choisissez un lien d'au moins 3 caractères avant de publier.");
    }
    const settings = await saveVitrineSettings(userId, parsed.data);
    return Response.json({ settings });
  } catch (error) {
    return serverError(error);
  }
}
