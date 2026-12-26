import { connection } from "next/server";
import { jsonError, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { getProfile, listDraftsByProspect, listProspects } from "@/lib/repo";
import {
  exportContentType,
  exportFileName,
  type ExportFormat,
  type ExportItem,
} from "@/lib/export/prospects";
import { buildProspectsDocx } from "@/lib/export/prospects-docx";
import { buildProspectsPdf } from "@/lib/export/prospects-pdf";

const MAX_EXPORT = 500;

/**
 * Export des prospects de l'utilisateur connecté.
 * Paramètres : format=pdf|docx, details=1 (fiches + brouillons), ids=1,2,3 (sous-ensemble).
 */
export async function GET(request: Request) {
  await connection();
  try {
    const userId = await requireUserId();
    const url = new URL(request.url);

    const rawFormat = (url.searchParams.get("format") ?? "pdf").toLowerCase();
    if (rawFormat !== "pdf" && rawFormat !== "docx") {
      return jsonError("Format d'export invalide (pdf ou docx attendu).");
    }
    const format = rawFormat as ExportFormat;
    const details = url.searchParams.get("details") === "1" || url.searchParams.get("details") === "true";

    const rawIds = url.searchParams.get("ids");
    let idFilter: Set<number> | null = null;
    if (rawIds !== null && rawIds.trim() !== "") {
      const parsed = rawIds
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      if (parsed.some((value) => !/^\d+$/.test(value))) {
        return jsonError("Liste de prospects invalide.");
      }
      idFilter = new Set(parsed.map((value) => Number(value)));
    }

    const all = await listProspects(userId);
    let prospects = idFilter ? all.filter((p) => idFilter.has(p.id)) : all;
    if (prospects.length === 0) {
      return jsonError("Aucun prospect à exporter. Ajoutez ou sélectionnez au moins un prospect.", 400);
    }
    if (prospects.length > MAX_EXPORT) {
      prospects = prospects.slice(0, MAX_EXPORT);
    }

    let drafts = new Map<number, ExportItem["draft"]>();
    if (details) {
      drafts = await listDraftsByProspect(userId);
    }

    const profile = await getProfile(userId);
    const generatedAt = new Date();
    const payload = {
      profile,
      details,
      generatedAt,
      items: prospects.map((prospect) => ({
        prospect,
        draft: details ? drafts.get(prospect.id) ?? null : null,
      })),
    };

    let body: Uint8Array;
    if (format === "docx") {
      const buffer = await buildProspectsDocx(payload);
      body = new Uint8Array(buffer);
    } else {
      body = await buildProspectsPdf(payload);
    }

    const filename = exportFileName(format, details, generatedAt);
    return new Response(body as unknown as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": exportContentType(format),
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(body.byteLength),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return serverError(error);
  }
}
