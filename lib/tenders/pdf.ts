import { extractText, getDocumentProxy } from "unpdf";

/** Nombre maximal de pages analysées (les DCE complets peuvent dépasser 100 pages). */
export const MAX_PDF_PAGES = 40;

export type ExtractedPdf = {
  /** Texte concaténé des pages analysées. */
  text: string;
  /** Nombre total de pages du document. */
  pages: number;
  /** Nombre de pages effectivement analysées (≤ MAX_PDF_PAGES). */
  pagesAnalyzed: number;
};

/**
 * Extrait le texte sélectionnable d'un PDF (sans OCR : un PDF scanné renvoie un texte vide).
 * Lève une erreur si le fichier est corrompu, tronqué ou protégé par mot de passe
 * (`error.name` vaut alors `PasswordException` ou `InvalidPDFException`).
 */
export async function extractPdfText(bytes: Uint8Array): Promise<ExtractedPdf> {
  // verbosity: 0 évite les avertissements internes de pdf.js dans les logs du serveur.
  const pdf = await getDocumentProxy(bytes, { verbosity: 0 });
  try {
    const totalPages = pdf.numPages;
    if (!Number.isFinite(totalPages) || totalPages < 1) {
      throw new Error("PDF sans page lisible");
    }
    const pagesAnalyzed = Math.min(totalPages, MAX_PDF_PAGES);
    const pages = Array.from({ length: pagesAnalyzed }, (_, index) => index + 1);
    const result = await extractText(pdf, { pages, mergePages: true });
    const text = typeof result.text === "string" ? result.text : "";
    return { text, pages: totalPages, pagesAnalyzed };
  } finally {
    // Libère le faux worker pdf.js et la mémoire associée (best-effort).
    try {
      await pdf.loadingTask?.destroy?.();
    } catch {
      // Ne doit jamais masquer le résultat ou l'erreur d'extraction.
    }
  }
}
