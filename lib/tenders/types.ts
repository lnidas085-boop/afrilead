/* Contrats partagés entre les routes serveur « appels d'offres » et l'interface. */

/** Un champ texte extrait d'une source ; `null` signifie « non trouvé » (jamais inventé). */
export type NullableText = string | null;

/** Avis d'appel d'offres normalisé, prêt à afficher. */
export type TenderNotice = {
  /** Identifiant de l'avis dans la source (idweb BOAMP). */
  id: string;
  /** Objet du marché. */
  objet: NullableText;
  /** Organisme acheteur. */
  organisme: NullableText;
  /** Date et heure limites de réponse, au format ISO 8601, ou texte brut si non normalisable. */
  dateLimite: NullableText;
  /** Budget / montant estimé, uniquement s'il figure dans l'avis. */
  budget: NullableText;
  /** Pièces demandées, uniquement si l'avis les détaille ; `null` = non trouvé. */
  piecesDemandees: string[] | null;
  /** Caution / garantie exigée, uniquement si mentionnée. */
  caution: NullableText;
  /** Prix du dossier / frais de reproduction, uniquement si mentionné. */
  prixDossier: NullableText;
  /** Lien vers l'avis original sur la source publique. */
  lienOriginal: NullableText;

  /* Compléments de contexte (facultatifs, null si absents). */
  ville: NullableText;
  departement: NullableText;
  famille: NullableText;
  familleLibelle: NullableText;
  typeMarche: NullableText;
  procedure: NullableText;
  dateParution: NullableText;
  source: "BOAMP" | "J360" | "WORLD_BANK" | "FACEBOOK" | "LINKEDIN";
};

/** Réponse de `GET /api/tenders/search`. */
export type TenderSearchResponse = {
  items: TenderNotice[];
  /** Nombre total d'avis correspondant à la requête côté source. */
  total: number;
  page: number;
  limit: number;
  source: "BOAMP" | "J360" | "WORLD_BANK" | "SOCIAL";
  sourceUrl: string;
  query: { domaine: string; ville: string; pays: "France" | "Cameroun" | "Afrique" | "Réseaux sociaux" };
  /** Avertissement non bloquant (ex. champ indisponible dans la source). */
  warning: NullableText;
};

export const CHECKLIST_CATEGORIES = [
  "Administratif",
  "Technique",
  "Financier",
  "Délais",
  "Visite",
  "Remise",
  "Autre",
] as const;

export type ChecklistCategory = (typeof CHECKLIST_CATEGORIES)[number];

export type ChecklistItem = {
  id: string;
  /** Action courte à l'impératif (ex. « Fournir l'extrait Kbis de moins de 3 mois »). */
  etape: string;
  categorie: ChecklistCategory;
  /** Précision issue du document, ou null. */
  detail: NullableText;
  /** Courte citation du document justifiant l'étape, ou null. */
  source: NullableText;
  /** Cochée par l'utilisateur (false à la réception). */
  fait: boolean;
};

/** Les 7 informations extraites d'un document PDF (le lien original n'est pas dans le PDF en général). */
export type PdfExtraction = {
  objet: NullableText;
  organisme: NullableText;
  dateLimite: NullableText;
  budget: NullableText;
  piecesDemandees: string[] | null;
  caution: NullableText;
  prixDossier: NullableText;
  lienOriginal: NullableText;
};

/** Réponse de `POST /api/tenders/pdf`. */
export type PdfAnalysis = {
  fileName: string;
  /** Nombre de pages si connu. */
  pages: number | null;
  /** "ia" = analyse par le modèle ; "demo" = extraction locale par mots-clés, sans IA. */
  mode: "ia" | "demo";
  extraction: PdfExtraction;
  checklist: ChecklistItem[];
  /** Avertissements (PDF scanné, texte tronqué, etc.). */
  avertissements: string[];
};
