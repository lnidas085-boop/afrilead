import { jsonError, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { analyzePdfDemo } from "@/lib/tenders/demo";
import { extractPdfText } from "@/lib/tenders/pdf";
import { analyzePdfWithAi, isAiConfigured, TenderAiError } from "@/lib/tenders/ai";
import type { PdfAnalysis } from "@/lib/tenders/types";

const MAX_FILE_BYTES = 15 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    await requireUserId();
    const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
    if (!contentType.includes("multipart/form-data")) {
      return jsonError("Format de requête invalide : un fichier PDF est attendu (multipart/form-data).", 400);
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return jsonError("Impossible de lire le fichier envoyé.", 400);
    }

    const file = form.get("file");
    if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
      return jsonError("Aucun fichier PDF reçu.", 400);
    }

    const fileName = (file.name || "document.pdf").slice(0, 200);
    if (file.size === 0) return jsonError("Le fichier est vide.", 400);
    if (file.size > MAX_FILE_BYTES) {
      return jsonError("Fichier trop volumineux : 15 Mo maximum.", 413);
    }

    const buffer = new Uint8Array(await file.arrayBuffer());
    const head = new TextDecoder("latin1").decode(buffer.subarray(0, 1024));
    if (!head.includes("%PDF-")) {
      return jsonError("Ce fichier n'est pas un PDF valide.", 400);
    }

    let extracted;
    try {
      extracted = await extractPdfText(buffer);
    } catch (error) {
      const name = (error as { name?: string })?.name;
      if (name === "PasswordException") {
        return jsonError(
          "Ce PDF est protégé par mot de passe : retirez la protection avant de l'importer.",
          422,
        );
      }
      console.error("[tenders/pdf] extraction", error);
      return jsonError(
        "Impossible de lire ce PDF : il est peut-être corrompu ou endommagé.",
        422,
      );
    }

    if (!extracted.text || extracted.text.replace(/\s+/g, "").length < 20) {
      return jsonError(
        "Aucun texte n'a pu être extrait de ce PDF (document probablement scanné ou composé d'images). L'analyse nécessite un PDF contenant du texte sélectionnable.",
        422,
      );
    }

    const meta = { fileName, pages: extracted.pages };
    const warnings: string[] = [];
    if (extracted.pages !== null && extracted.pagesAnalyzed !== null && extracted.pagesAnalyzed < extracted.pages) {
      warnings.push(
        `Document long : seules les ${extracted.pagesAnalyzed} premières pages sur ${extracted.pages} ont été analysées.`,
      );
    }

    let analysis: PdfAnalysis;
    if (isAiConfigured()) {
      try {
        analysis = await analyzePdfWithAi(extracted.text, meta);
      } catch (error) {
        if (!(error instanceof TenderAiError)) throw error;
        const demo = analyzePdfDemo(extracted.text, meta);
        analysis = {
          ...demo,
          avertissements: [
            `L'analyse par IA a échoué (${error.message}) : une extraction automatique par mots-clés a été utilisée à la place.`,
            ...demo.avertissements,
          ],
        };
      }
    } else {
      analysis = analyzePdfDemo(extracted.text, meta);
    }

    if (warnings.length > 0) {
      analysis = { ...analysis, avertissements: [...warnings, ...analysis.avertissements] };
    }

    return Response.json(analysis);
  } catch (error) {
    return serverError(error);
  }
}
