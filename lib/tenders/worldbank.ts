import type { TenderNotice, TenderSearchResponse } from "./types";

export class WorldBankTenderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorldBankTenderError";
  }
}

export type WorldBankSearchParams = {
  domaine: string;
  ville?: string;
  pays: "Cameroun" | "Afrique";
  page: number;
  limit: number;
};

const BASE_URL = "https://search.worldbank.org/api/v2/procnotices";
const SOURCE_URL = "https://projects.worldbank.org/en/projects-operations/procurement";

function clean(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const result = value.replace(/\s+/g, " ").trim();
  return result || null;
}

function firstText(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = text(record[key]);
    if (value) return value;
  }
  return null;
}

export async function searchWorldBank(params: WorldBankSearchParams): Promise<TenderSearchResponse> {
  const domaine = clean(params.domaine);
  const ville = clean(params.ville);
  const page = Math.max(1, Math.floor(params.page));
  const limit = Math.min(50, Math.max(1, Math.floor(params.limit)));
  const qterm = [domaine, ville, params.pays === "Cameroun" ? "Cameroun" : "Afrique"]
    .filter(Boolean)
    .join(" ");

  const searchParams = new URLSearchParams({
    fl: "id,notice_type,noticedate,bid_reference_no,bid_description,project_name,project_ctry_name,submission_date",
    format: "json",
    qterm,
    rows: String(limit),
    os: String((page - 1) * limit),
    order: "desc",
    srt: "noticedate",
  });
  if (params.pays === "Cameroun") {
    searchParams.set("project_ctry_name", "Cameroon");
  }

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}?${searchParams.toString()}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
  } catch (error) {
    const name = (error as { name?: string })?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      throw new WorldBankTenderError("La Banque mondiale n'a pas répondu à temps. Réessayez dans quelques instants.");
    }
    throw new WorldBankTenderError("Impossible de joindre la source Banque mondiale. Vérifiez votre connexion Internet.");
  }

  if (!response.ok) {
    throw new WorldBankTenderError(`La Banque mondiale est momentanément indisponible (HTTP ${response.status}).`);
  }

  let payload: { total?: unknown; procnotices?: unknown };
  try {
    payload = (await response.json()) as { total?: unknown; procnotices?: unknown };
  } catch {
    throw new WorldBankTenderError("La réponse de la Banque mondiale est illisible. Réessayez plus tard.");
  }

  const records = Array.isArray(payload.procnotices)
    ? (payload.procnotices as Array<Record<string, unknown>>)
    : [];
  const items: TenderNotice[] = records.map((record): TenderNotice => {
    const id = firstText(record, ["id", "bid_reference_no"]);
    const projectName = firstText(record, ["project_name"]);
    const bidDescription = firstText(record, ["bid_description"]);
    const country = firstText(record, ["project_ctry_name"]);
    const noticeType = firstText(record, ["notice_type"]);
    const reference = firstText(record, ["bid_reference_no"]);
    const submission = firstText(record, ["submission_date"]);
    const noticedate = firstText(record, ["noticedate"]);
    const detailId = typeof record.id === "string" ? record.id.trim() : "";

    return {
      id: reference || detailId || "",
      objet: bidDescription || projectName,
      organisme: projectName,
      dateLimite: submission || null,
      budget: null,
      piecesDemandees: null,
      caution: null,
      prixDossier: null,
      lienOriginal: detailId
        ? `https://projects.worldbank.org/en/projects-operations/procurement-detail/${encodeURIComponent(detailId)}`
        : null,
      ville: country,
      departement: null,
      famille: domaine,
      familleLibelle: domaine,
      typeMarche: noticeType,
      procedure: null,
      dateParution: noticedate,
      source: "WORLD_BANK",
    };
  }).filter((item) => Boolean(item.id));

  const total = typeof payload.total === "string" && /^\d+$/.test(payload.total)
    ? Number(payload.total)
    : typeof payload.total === "number" && Number.isFinite(payload.total)
      ? payload.total
      : items.length;

  return {
    items,
    total,
    page,
    limit,
    source: "WORLD_BANK",
    sourceUrl: SOURCE_URL,
    query: { domaine, ville, pays: params.pays },
    warning:
      "Source Banque mondiale : les budgets, pièces, cautions et prix de dossier peuvent être absents de l'avis. Vérifiez la fiche originale et le dossier de consultation.",
  };
}
