import { connection } from "next/server";
import { jsonError, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { assertVitrineCanAddDocument } from "@/lib/vitrine/limits";
import {
  chunkDocumentText,
  extractTextFromFile,
  fetchUrlContent,
} from "@/lib/vitrine/knowledge";
import { createVitrineDocument, listVitrineDocuments } from "@/lib/vitrine/repo";

export const maxDuration = 60;

const MAX_FILE_BYTES = 3 * 1024 * 1024;

export async function GET() {
  await connection();
  try {
    const userId = await requireUserId();
    return Response.json({ documents: await listVitrineDocuments(userId) });
  } catch (error) {
    return serverError(error);
  }
}

export async function POST(request: Request) {
  try {
    const userId = await requireUserId();
    const contentType = request.headers.get("content-type") ?? "";

    if (contentType.includes("application/json")) {
      let payload: { title?: unknown; url?: unknown };
      try {
        payload = (await request.json()) as { title?: unknown; url?: unknown };
      } catch {
        return jsonError("Requête invalide.");
      }
      const url = typeof payload.url === "string" ? payload.url.trim() : "";
      const title =
        typeof payload.title === "string" && payload.title.trim()
          ? payload.title.trim().slice(0, 200)
          : url;
      if (!url) return jsonError("Adresse du site obligatoire.");
      await assertVitrineCanAddDocument(userId);
      let text = "";
      let errorMessage = "";
      try {
        text = await fetchUrlContent(url);
        if (text.length < 40) errorMessage = "Le site ne contient pas assez de texte exploitable.";
      } catch (error) {
        errorMessage = error instanceof Error ? error.message : "Impossible de lire le site.";
      }
      const chunks = errorMessage ? [] : chunkDocumentText(text);
      if (!errorMessage && chunks.length === 0) {
        errorMessage = "Aucun contenu exploitable détecté sur la page.";
      }
      const document = await createVitrineDocument(userId, {
        title,
        sourceType: "url",
        sourceUrl: url,
        filename: "",
        text,
        chunks,
        error: errorMessage || undefined,
      });
      return Response.json({ document }, { status: 201 });
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return jsonError("Requête invalide.");
    }
    const file = form.get("file");
    if (!(file instanceof File)) return jsonError("Aucun fichier reçu.");
    if (file.size === 0) return jsonError("Le fichier est vide.");
    if (file.size > MAX_FILE_BYTES) {
      return jsonError("Fichier trop volumineux (3 Mo maximum).");
    }
    const titleInput = form.get("title");
    const title =
      typeof titleInput === "string" && titleInput.trim()
        ? titleInput.trim().slice(0, 200)
        : file.name.slice(0, 200) || "Document";

    await assertVitrineCanAddDocument(userId);

    let text = "";
    let sourceType: "pdf" | "docx" | "txt" | "md" | "csv" | "json" = "txt";
    let errorMessage = "";
    try {
      const buffer = Buffer.from(await file.arrayBuffer());
      const extracted = await extractTextFromFile(file.name, file.type, buffer);
      text = extracted.text;
      sourceType = extracted.sourceType;
      if (text.trim().length < 20) errorMessage = "Le document ne contient pas assez de texte exploitable.";
    } catch (error) {
      errorMessage =
        error instanceof Error ? error.message : "Impossible de lire ce document.";
    }
    const chunks = errorMessage ? [] : chunkDocumentText(text);
    if (!errorMessage && chunks.length === 0) {
      errorMessage = "Aucun contenu exploitable détecté dans le document.";
    }
    const document = await createVitrineDocument(userId, {
      title,
      sourceType,
      sourceUrl: "",
      filename: file.name.slice(0, 255),
      text,
      chunks,
      error: errorMessage || undefined,
    });
    return Response.json({ document }, { status: 201 });
  } catch (error) {
    return serverError(error);
  }
}
