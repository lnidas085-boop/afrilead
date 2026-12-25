import { z } from "zod";
import { AiError, createJsonCompletion, getAiBackend, parseJsonLoose } from "../ai";
import { CHECKLIST_CATEGORIES, type ChecklistItem, type PdfAnalysis, type PdfExtraction } from "./types";

export class TenderAiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TenderAiError";
  }
}

/** Longueur maximale du texte envoyé au modèle (les DCE peuvent être très longs). */
export const MAX_AI_TEXT_CHARS = 60_000;

const SYSTEM_PROMPT = `Tu es un assistant d'analyse d'appels d'offres publics français. On te fournit le texte extrait d'un PDF (avis, règlement de consultation, dossier de consultation…). Tu extrais UNIQUEMENT les informations explicitement présentes dans ce texte et tu prépares une liste de préparation.

RÈGLE ABSOLUE — ZÉRO INVENTION
- Chaque valeur doit être justifiée par le texte fourni. N'utilise aucune connaissance extérieure et ne complète jamais une information manquante par une supposition, une valeur habituelle, un exemple ou une déduction.
- Si une information est absente du texte, renvoie null (ou null pour une liste vide).
- N'invente aucun montant, date, heure, pourcentage, nom, référence, document, plateforme, coordonnée ou exigence.
- Recopie les valeurs telles qu'elles figurent dans le texte (montants avec leur devise, dates telles qu'écrites), sans les reformuler ni les convertir.
- Pour chaque étape de la checklist, "source" doit être une courte citation recopiée du texte (200 caractères maximum) qui justifie l'étape. Si tu ne peux pas citer le texte, ne mets pas cette étape.
- La checklist ne contient que des actions qui découlent directement d'une exigence ou d'une information du document. Pas de conseil générique inventé.

INFORMATIONS À EXTRAIRE
- objet : intitulé / objet du marché.
- organisme : pouvoir adjudicateur / acheteur / entité adjudicatrice.
- dateLimite : date et heure limites de réception des offres, telles qu'écrites.
- budget : budget ou montant estimé, uniquement s'il est indiqué.
- piecesDemandees : liste des pièces ou documents explicitement demandés aux candidats (DUME, DC1, DC2, Kbis, attestations, RIB, références, etc.). null si le document ne les détaille pas.
- caution : caution, garantie financière, garantie à première demande, retenue de garantie… uniquement si mentionnée (y compris si le texte indique qu'aucune n'est exigée).
- prixDossier : prix du dossier, frais de reproduction ou gratuité, uniquement si mentionné.
- lienOriginal : URL explicitement présente dans le document pour retirer le dossier ou déposer une offre (null sinon ; ne construis jamais d'URL).

LISTE DE PRÉPARATION (checklist)
- Entre 3 et 20 étapes concrètes pour préparer la réponse, dans l'ordre logique (vérifier les pièces, constituer la garantie, visiter, préparer les documents techniques, déposer avant la date limite…).
- "etape" : action courte à l'infinitif ou à l'impératif, 140 caractères maximum.
- "categorie" : exactement l'une de : Administratif, Technique, Financier, Délais, Visite, Remise, Autre.
- "detail" : précision factuelle tirée du document (300 caractères maximum) ou null.
- "source" : citation courte du document (200 caractères maximum) ou null.
- Il est normal d'avoir peu d'étapes si le document est court. N'ajoute jamais d'étape sans fondement dans le texte.

FORMAT DE SORTIE
Réponds uniquement par un objet JSON valide, sans texte autour ni balises de code :
{
  "objet": string | null,
  "organisme": string | null,
  "dateLimite": string | null,
  "budget": string | null,
  "piecesDemandees": string[] | null,
  "caution": string | null,
  "prixDossier": string | null,
  "lienOriginal": string | null,
  "checklist": [
    { "etape": string, "categorie": string, "detail": string | null, "source": string | null }
  ]
}`;

const nullableTextSchema = z
  .union([z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === null || value === undefined) return null;
    const trimmed = value.replace(/\s+/g, " ").trim();
    return trimmed ? trimmed.slice(0, 800) : null;
  });

const checklistRawSchema = z.object({
  etape: z.string(),
  categorie: z.string().optional().nullable(),
  detail: z.union([z.string(), z.null()]).optional(),
  source: z.union([z.string(), z.null()]).optional(),
});

const aiSchema = z.object({
  objet: nullableTextSchema,
  organisme: nullableTextSchema,
  dateLimite: nullableTextSchema,
  budget: nullableTextSchema,
  piecesDemandees: z
    .union([z.array(z.union([z.string(), z.null()])), z.null()])
    .optional()
    .transform((value) => {
      if (!value) return null;
      const items = value
        .map((v) => (v ?? "").replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .map((v) => v.slice(0, 300));
      return items.length ? Array.from(new Set(items)).slice(0, 40) : null;
    }),
  caution: nullableTextSchema,
  prixDossier: nullableTextSchema,
  lienOriginal: nullableTextSchema,
  checklist: z.array(checklistRawSchema).optional().default([]),
});

function normalizeCategory(raw: string | null | undefined): ChecklistItem["categorie"] {
  const value = (raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  for (const cat of CHECKLIST_CATEGORIES) {
    if (cat === "Délais" && value === "delais") return cat;
    if (cat.toLowerCase() === value) return cat;
  }
  const aliases: Record<string, ChecklistItem["categorie"]> = {
    admin: "Administratif",
    administratives: "Administratif",
    juridique: "Administratif",
    technique: "Technique",
    techniques: "Technique",
    financier: "Financier",
    finance: "Financier",
    financiere: "Financier",
    delai: "Délais",
    deadline: "Délais",
    visite: "Visite",
    remise: "Remise",
    depot: "Remise",
    autre: "Autre",
  };
  return aliases[value] ?? "Autre";
}

function sanitizeUrl(url: string | null): string | null {
  if (!url) return null;
  const candidate = url.trim().replace(/[.,;:]+$/, "");
  if (!/^https?:\/\//i.test(candidate)) return null;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? candidate.slice(0, 600) : null;
  } catch {
    return null;
  }
}

export function isAiConfigured(): boolean {
  return getAiBackend() !== "demo";
}

/** Analyse IA d'un texte de PDF. Lève TenderAiError en cas d'échec (l'appelant peut basculer en mode démo). */
export async function analyzePdfWithAi(
  fullText: string,
  meta: { fileName: string; pages: number | null },
): Promise<PdfAnalysis> {
  const backend = getAiBackend();
  if (backend === "demo") {
    throw new TenderAiError("Aucun fournisseur d'IA n'est configuré.");
  }

  const truncated = fullText.length > MAX_AI_TEXT_CHARS;
  const textForAi = truncated ? fullText.slice(0, MAX_AI_TEXT_CHARS) : fullText;

  const messages = [
    { role: "system" as const, content: SYSTEM_PROMPT },
    {
      role: "user" as const,
      content: `FICHIER : ${meta.fileName}\nNOMBRE DE PAGES : ${meta.pages ?? "inconnu"}\n\nTEXTE EXTRAIT DU PDF :\n"""\n${textForAi}\n"""\n\nAnalyse ce document et réponds au format JSON demandé.`,
    },
  ];

  let content: string;
  try {
    content = await createJsonCompletion(messages, { temperature: 0.1, timeoutMs: 120_000 });
  } catch (error) {
    if (error instanceof AiError) throw new TenderAiError(error.message);
    throw error;
  }

  let parsedJson: unknown;
  try {
    parsedJson = parseJsonLoose(content);
  } catch {
    throw new TenderAiError("La réponse de l'IA n'est pas au format JSON attendu.");
  }

  const parsed = aiSchema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new TenderAiError("La réponse de l'IA est incomplète ou mal structurée.");
  }

  const data = parsed.data;
  const extraction: PdfExtraction = {
    objet: data.objet,
    organisme: data.organisme,
    dateLimite: data.dateLimite,
    budget: data.budget,
    piecesDemandees: data.piecesDemandees,
    caution: data.caution,
    prixDossier: data.prixDossier,
    lienOriginal: sanitizeUrl(data.lienOriginal),
  };

  const checklist: ChecklistItem[] = [];
  for (const raw of data.checklist) {
    const etape = (raw.etape ?? "").replace(/\s+/g, " ").trim().slice(0, 180);
    if (!etape) continue;
    const detail = (raw.detail ?? "").replace(/\s+/g, " ").trim();
    const source = (raw.source ?? "").replace(/\s+/g, " ").trim();
    checklist.push({
      id: `ia-${checklist.length + 1}`,
      etape,
      categorie: normalizeCategory(raw.categorie),
      detail: detail ? detail.slice(0, 320) : null,
      source: source ? source.slice(0, 240) : null,
      fait: false,
    });
    if (checklist.length >= 25) break;
  }

  const avertissements: string[] = [
    "Analyse effectuée par IA à partir du texte extrait du PDF. Relisez chaque information dans le document original : l'IA peut se tromper ou omettre un élément.",
  ];
  if (truncated) {
    avertissements.push(
      `Document long : l'analyse IA n'a porté que sur les ${MAX_AI_TEXT_CHARS.toLocaleString("fr-FR")} premiers caractères du texte extrait.`,
    );
  }

  return {
    fileName: meta.fileName,
    pages: meta.pages,
    mode: "ia",
    extraction,
    checklist,
    avertissements,
  };
}
