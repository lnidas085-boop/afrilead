import { STATUSES, type Draft, type Profile, type Prospect, type ProspectStatus } from "../types";

export type ExportFormat = "pdf" | "docx";

export type ExportItem = {
  prospect: Prospect;
  draft: Draft | null;
};

export type ExportPayload = {
  profile: Profile;
  items: ExportItem[];
  /** Inclut une fiche détaillée (et le brouillon) pour chaque prospect. */
  details: boolean;
  generatedAt: Date;
};

export const DRAFT_SOURCE_LABELS: Record<Draft["generatedBy"], string> = {
  ia: "Rédigé par l'IA",
  demo: "Gabarit — mode démo",
  manuel: "Rédigé manuellement",
};

export function statusSummary(items: ExportItem[]): { status: ProspectStatus; count: number }[] {
  const counts = new Map<ProspectStatus, number>();
  for (const item of items) {
    const status = item.prospect.status;
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  return STATUSES.map((status) => ({ status, count: counts.get(status) ?? 0 }));
}

export function formatExportDate(date: Date): string {
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });
}

export function formatExportDateTime(date: Date): string {
  const d = date.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });
  const t = date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  return `${d} à ${t}`;
}

export function exportFileName(format: ExportFormat, details: boolean, date: Date): string {
  const stamp = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return `afrilead-${details ? "fiches-prospects" : "prospects"}-${stamp}.${format}`;
}

export function exportContentType(format: ExportFormat): string {
  return format === "pdf"
    ? "application/pdf"
    : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
}

export function displayValue(value: string | null | undefined, fallback = "Non renseigné"): string {
  const text = (value ?? "").trim();
  return text || fallback;
}

export function ratingLabel(rating: number | null): string {
  return rating && rating > 0 ? `${rating}/5` : "—";
}

export function brandName(profile: Profile): string {
  return profile.companyName.trim() || "AfriLead";
}
