import { z } from "zod";

export const serviceSchema = z.object({
  name: z.string().trim().min(1, "Le nom du service est obligatoire").max(160),
  description: z.string().trim().max(3000).default(""),
  price: z.string().trim().max(120).default(""),
  duration: z.string().trim().max(120).default(""),
  imageUrl: z.string().trim().max(500).default(""),
  sortOrder: z.number().int().min(0).max(9999).default(0),
});
