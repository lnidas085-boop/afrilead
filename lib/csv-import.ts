import { STATUSES, type ProspectStatus } from "./types";
import { isValidEmail } from "./links";

export const TARGET_FIELDS = [
  { key: "name", label: "Nom", required: true, hint: "Nom de la personne ou de l'entreprise" },
  { key: "sector", label: "Secteur", required: false, hint: "Secteur d'activité" },
  { key: "city", label: "Ville", required: false, hint: "Ville du prospect" },
  { key: "email", label: "Email", required: false, hint: "Adresse email" },
  { key: "phone", label: "Téléphone", required: false, hint: "Numéro de téléphone" },
  { key: "source", label: "Source", required: false, hint: "Origine du prospect" },
  { key: "note", label: "Note", required: false, hint: "Note de 1 à 5" },
  { key: "status", label: "Statut", required: false, hint: "Statut dans le suivi" },
] as const;

export type TargetField = (typeof TARGET_FIELDS)[number]["key"];

export type Mapping = Record<TargetField, string>;

export type ImportPayloadRow = {
  name: string;
  sector: string;
  city: string;
  email: string;
  phone: string;
  source: string;
  rating: number | null;
  status: string;
};

export type CsvPreviewRow = { line: number; values: Record<string, string> };

const FIELD_KEYWORDS: Record<TargetField, string[]> = {
  name: [
    "nom",
    "name",
    "entreprise",
    "company",
    "societe",
    "raison sociale",
    "prospect",
    "nom du prospect",
    "nom entreprise",
    "nom de l entreprise",
    "nom complet",
    "full name",
    "organisation",
    "organization",
    "etablissement",
  ],
  sector: [
    "secteur",
    "secteur d activite",
    "secteur activite",
    "secteur d activites",
    "sector",
    "industrie",
    "industry",
    "activite",
    "domaine",
    "metier",
    "branche",
    "categorie",
    "category",
  ],
  city: ["ville", "city", "commune", "localite", "town", "lieu"],
  email: [
    "email",
    "e mail",
    "mail",
    "courriel",
    "adresse email",
    "adresse mail",
    "email address",
    "courriel electronique",
  ],
  phone: [
    "telephone",
    "phone",
    "tel",
    "mobile",
    "portable",
    "numero",
    "numero de telephone",
    "num",
    "gsm",
    "whatsapp",
    "phone number",
  ],
  source: ["source", "origine", "provenance", "canal", "lead source", "provenance du lead"],
  note: ["note", "rating", "score", "evaluation", "priorite", "avis", "note sur 5"],
  status: ["statut", "status", "etat", "etape", "stage"],
};

export function normalizeText(value: string): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Devine la correspondance colonne CSV -> champ à partir des en-têtes. */
export function guessMapping(headers: string[]): Mapping {
  const mapping = Object.fromEntries(TARGET_FIELDS.map((f) => [f.key, ""])) as Mapping;
  const used = new Set<string>();

  for (const field of TARGET_FIELDS) {
    let bestHeader = "";
    let bestScore = 0;
    for (const header of headers) {
      if (!header || used.has(header)) continue;
      const h = normalizeText(header);
      if (!h) continue;
      for (const keyword of FIELD_KEYWORDS[field.key]) {
        let score = 0;
        if (h === keyword) score = 100;
        else if (h.split(" ").includes(keyword)) score = 80;
        else if (keyword.length > 3 && h.includes(keyword)) score = 60;
        if (score > bestScore) {
          bestScore = score;
          bestHeader = header;
        }
      }
    }
    if (bestHeader) {
      mapping[field.key] = bestHeader;
      used.add(bestHeader);
    }
  }
  return mapping;
}

export function resolveStatus(raw: string): { status: ProspectStatus; recognized: boolean } {
  const n = normalizeText(raw);
  if (!n) return { status: "Nouveau", recognized: true };
  for (const status of STATUSES) {
    if (normalizeText(status) === n) return { status, recognized: true };
  }
  const aliases: Record<string, ProspectStatus> = {
    "a relancer": "Relancé",
    relance: "Relancé",
    rdv: "Rendez-vous",
    "rendez vous pris": "Rendez-vous",
    gagne: "Client",
    "client signe": "Client",
    converti: "Client",
    "ne pas contacter": "Perdu",
    abandonne: "Perdu",
    nouveau: "Nouveau",
    "nouveau prospect": "Nouveau",
  };
  if (aliases[n]) return { status: aliases[n], recognized: true };
  return { status: "Nouveau", recognized: false };
}

export function parseRating(raw: string): { value: number | null; valid: boolean } {
  const value = (raw ?? "").trim();
  if (!value) return { value: null, valid: true };
  const match = value.replace(",", ".").match(/^(\d+(?:\.\d+)?)/);
  if (!match) return { value: null, valid: false };
  const num = Math.round(Number(match[1]));
  if (!Number.isFinite(num) || num < 1 || num > 5) return { value: null, valid: false };
  return { value: num, valid: true };
}

function cell(row: Record<string, string>, header: string): string {
  if (!header) return "";
  const v = row[header];
  return v === undefined || v === null ? "" : String(v).trim();
}

export type BuildRowsResult = {
  rows: ImportPayloadRow[];
  warnings: string[];
  skipped: number;
};

/** Transforme les lignes CSV (objets en-tête -> valeur) en lignes prêtes pour l'API d'import. */
export function buildImportRows(
  csvRows: Record<string, string>[],
  mapping: Mapping,
): BuildRowsResult {
  const rows: ImportPayloadRow[] = [];
  const warnings: string[] = [];
  let skipped = 0;

  csvRows.forEach((raw, index) => {
    const line = index + 2; // ligne 1 = en-têtes
    const values = Object.values(raw).map((v) => String(v ?? "").trim());
    if (values.every((v) => v === "")) return; // ligne vide

    const name = cell(raw, mapping.name);
    const email = cell(raw, mapping.email);
    const rating = parseRating(cell(raw, mapping.note));
    const rawStatus = cell(raw, mapping.status);

    if (!name) {
      skipped += 1;
      warnings.push(`Ligne ${line} ignorée : le nom est manquant.`);
      return;
    }
    if (email && !isValidEmail(email)) {
      warnings.push(`Ligne ${line} : l'adresse email « ${email} » est invalide, elle ne sera pas importée.`);
    }
    if (!rating.valid) {
      warnings.push(`Ligne ${line} : la note « ${cell(raw, mapping.note)} » n'est pas comprise entre 1 et 5, elle sera laissée vide.`);
    }
    const resolved = resolveStatus(rawStatus);
    if (rawStatus && !resolved.recognized) {
      warnings.push(`Ligne ${line} : le statut « ${rawStatus} » est inconnu, « Nouveau » sera utilisé.`);
    }

    rows.push({
      name: name.slice(0, 200),
      sector: cell(raw, mapping.sector).slice(0, 200),
      city: cell(raw, mapping.city).slice(0, 150),
      email: email && isValidEmail(email) ? email : "",
      phone: cell(raw, mapping.phone).slice(0, 50),
      source: cell(raw, mapping.source).slice(0, 200),
      rating: rating.value,
      status: resolved.status,
    });
  });

  return { rows, warnings, skipped };
}
