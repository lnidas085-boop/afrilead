import type { NullableText, TenderNotice, TenderSearchResponse } from "./types";

/**
 * Client de l'API publique OpenDataSoft du BOAMP (source unique des avis de marchés publics).
 * Règle absolue : chaque champ est soit extrait littéralement de l'avis, soit `null` (« Non trouvé »).
 * Voir `lib/tenders/README` (rapport de recherche) pour les particularités du dataset.
 */

export const BOAMP_ENDPOINT =
  "https://boamp-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/boamp/records";
export const BOAMP_SOURCE_URL = "https://www.boamp.fr/";

const SELECT_FIELDS = [
  "idweb",
  "famille",
  "famille_libelle",
  "objet",
  "nomacheteur",
  "datelimitereponse",
  "dateparution",
  "url_avis",
  "code_departement",
  "type_marche",
  "procedure_libelle",
  "donnees",
].join(",");

const REQUEST_TIMEOUT_MS = 25_000;
const CACHE_TTL_MS = 60_000;
const CACHE_MAX_ENTRIES = 40;
const MAX_OFFSET_PLUS_LIMIT = 10_000;

export class BoampError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BoampError";
  }
}

/* -------------------------------------------------------------------------- */
/*  Table ville → département (pour inclure les communes voisines)            */
/* -------------------------------------------------------------------------- */

/**
 * Table ville → code département au format BOAMP (sans zéro de tête : « 5 » et non « 05 »).
 * Les clés sont normalisées (minuscules, sans accent, séparées par des tirets).
 */
const CITY_DEPARTMENTS: Record<string, string> = {
  // Île-de-France
  paris: "75",
  "boulogne-billancourt": "92", nanterre: "92", antony: "92", clichy: "92",
  "levallois-perret": "92", montrouge: "92", courbevoie: "92", puteaux: "92",
  "saint-denis": "93", montreuil: "93", bobigny: "93", aubervilliers: "93",
  "aulnay-sous-bois": "93", "noisy-le-grand": "93", pantin: "93", bondy: "93",
  "epinay-sur-seine": "93",
  creteil: "94", "vitry-sur-seine": "94", vincennes: "94", "fontenay-sous-bois": "94",
  "champigny-sur-marne": "94", "ivry-sur-seine": "94", alfortville: "94",
  argenteuil: "95", cergy: "95", sarcelles: "95", franconville: "95", "garges-les-gonesse": "95",
  versailles: "78", "saint-germain-en-laye": "78", "mantes-la-jolie": "78", poissy: "78",
  evry: "91", "evry-courcouronnes": "91", "corbeil-essonnes": "91", massy: "91",
  palaiseau: "91", "savigny-sur-orge": "91",
  meaux: "77", melun: "77", chelles: "77", "pontault-combault": "77",
  // Hauts-de-France
  lille: "59", roubaix: "59", tourcoing: "59", dunkerque: "59", "villeneuve-d-ascq": "59",
  valenciennes: "59", douai: "59", cambrai: "59", maubeuge: "59",
  amiens: "80", arras: "62", calais: "62", lens: "62", "boulogne-sur-mer": "62", bethune: "62",
  beauvais: "60", compiegne: "60", creil: "60",
  "saint-quentin": "2", laon: "2", soissons: "2",
  // Grand Est
  strasbourg: "67", haguenau: "67", schiltigheim: "67",
  colmar: "68", mulhouse: "68", "saint-louis": "68",
  metz: "57", thionville: "57", forbach: "57", sarreguemines: "57",
  nancy: "54", "vand-uvre-les-nancy": "54", "vandoeuvre-les-nancy": "54", "luneville": "54",
  reims: "51", "chalons-en-champagne": "51", epernay: "51",
  troyes: "10", chaumont: "52", "saint-dizier": "52", epinal: "88", "saint-die-des-vosges": "88",
  "bar-le-duc": "55", verdun: "55",
  // Normandie
  rouen: "76", "le-havre": "76", dieppe: "76", "sotteville-les-rouen": "76",
  caen: "14", lisieux: "14", bayeux: "14",
  evreux: "27", vernon: "27", alencon: "61", flers: "61",
  "saint-lo": "50", cherbourg: "50", "cherbourg-en-cotentin": "50", avranches: "50",
  // Bretagne / Pays de la Loire
  rennes: "35", "saint-malo": "35", fougeres: "35", bruz: "35",
  brest: "29", quimper: "29", morlaix: "29", "concarneau": "29",
  "saint-brieuc": "22", lannion: "22", guingamp: "22", dinan: "22",
  vannes: "56", lorient: "56", pontivy: "56", auray: "56",
  nantes: "44", "saint-nazaire": "44", reze: "44", vertou: "44", orvault: "44",
  angers: "49", cholet: "49", saumur: "49",
  "le-mans": "72", laval: "53", "la-roche-sur-yon": "85", "les-sables-d-olonne": "85",
  // Centre-Val de Loire
  orleans: "45", tours: "37", "joue-les-tours": "37", blois: "41", chartres: "28",
  bourges: "18", vierzon: "18", chateauroux: "36", "saint-amand-montrond": "18",
  // Occitanie
  toulouse: "31", blagnac: "31", colomiers: "31", muret: "31",
  montpellier: "34", beziers: "34", sete: "34", lattes: "34", agde: "34",
  nimes: "30", ales: "30", "bagnols-sur-ceze": "30", beaucaire: "30",
  perpignan: "66", "canet-en-roussillon": "66",
  narbonne: "11", carcassonne: "11",
  montauban: "82", albi: "81", castres: "81", rodez: "12", millau: "12",
  auch: "32", tarbes: "65", lourdes: "65", foix: "9", pamiers: "9", cahors: "46",
  // Nouvelle-Aquitaine
  bordeaux: "33", merignac: "33", pessac: "33", talence: "33", begles: "33", arcachon: "33",
  "mont-de-marsan": "40", dax: "40", capbreton: "40",
  pau: "64", bayonne: "64", biarritz: "64", anglet: "64", oloron: "64",
  agen: "47", marmande: "47", "villeneuve-sur-lot": "47",
  perigueux: "24", bergerac: "24", angouleme: "16", cognac: "16",
  "la-rochelle": "17", rochefort: "17", royan: "17", saintes: "17",
  niort: "79", bressuire: "79", thouars: "79",
  poitiers: "86", chatellerault: "86", limoges: "87",
  brive: "19", "brive-la-gaillarde": "19", tulle: "19", gueret: "23",
  // Auvergne-Rhône-Alpes
  lyon: "69", villeurbanne: "69", venissieux: "69", bron: "69", meyzieu: "69", caluire: "69",
  "saint-etienne": "42", roanne: "42", montbrison: "42",
  "clermont-ferrand": "63", montlucon: "3", vichy: "3", aurillac: "15", moulins: "3",
  "le-puy-en-velay": "43", brioude: "43",
  grenoble: "38", "saint-martin-d-heres": "38", echirolles: "38", vienne: "38", "bourgoin-jallieu": "38",
  valence: "26", montelimar: "26", romans: "26",
  chambery: "73", "aix-les-bains": "73", albertville: "73",
  annecy: "74", "annecy-le-vieux": "74", thonon: "74", "thonon-les-bains": "74", cluses: "74",
  "bourg-en-bresse": "1", macon: "71", "chalon-sur-saone": "71", "le-creusot": "71",
  // Bourgogne-Franche-Comté
  dijon: "21", beaune: "21", besancon: "25", montbeliard: "25", belfort: "90",
  "lons-le-saunier": "39", dole: "39", vesoul: "70", auxerre: "89", sens: "89", nevers: "58",
  // Provence-Alpes-Côte d'Azur / Corse
  marseille: "13", "aix-en-provence": "13", arles: "13", aubagne: "13", "la-ciotat": "13", martigues: "13",
  toulon: "83", "la-seyne-sur-mer": "83", hyeres: "83", frejus: "83", "saint-raphael": "83",
  draguignan: "83", brignoles: "83",
  nice: "6", cannes: "6", antibes: "6", grasse: "6", "cagnes-sur-mer": "6", menton: "6",
  avignon: "84", orange: "84", carpentras: "84", cavaillon: "84", apt: "84",
  gap: "5", briancon: "5", digne: "4", "digne-les-bains": "4", manosque: "4", sisteron: "4",
  ajaccio: "2A", bastia: "2B", "porto-vecchio": "2A", bonifacio: "2A", corte: "2B",
  // Outre-mer
  "basse-terre": "971", "pointe-a-pitre": "971", "les-abymes": "971",
  "fort-de-france": "972", "le-lamentin": "972",
  cayenne: "973", kourou: "973",
  "saint-pierre": "974", "saint-paul": "974", "saint-andre": "974",
  mamoudzou: "976",
};

function normalizeCityKey(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "-")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Département (code BOAMP sans zéro de tête) associé à une ville française connue. */
export function lookupDepartmentForCity(ville: string): string | null {
  const key = normalizeCityKey(ville);
  if (!key) return null;
  if (CITY_DEPARTMENTS[key]) return CITY_DEPARTMENTS[key];
  // « Paris 15e », « Lyon 3 », « Marseille 8ème » → on retire l'arrondissement.
  const withoutArrondissement = key.replace(/-(?:\d{1,2}|1er|ieme|eme)(?:e|er|eme)?$/i, "");
  if (withoutArrondissement !== key && CITY_DEPARTMENTS[withoutArrondissement]) {
    return CITY_DEPARTMENTS[withoutArrondissement];
  }
  // « Lyon cedex 07 » → « lyon »
  const withoutCedex = key.replace(/-cedex(?:-\d+)?$/i, "");
  if (withoutCedex !== key && CITY_DEPARTMENTS[withoutCedex]) {
    return CITY_DEPARTMENTS[withoutCedex];
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/*  Construction de la requête ODSQL                                         */
/* -------------------------------------------------------------------------- */

function cleanInput(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

/** Littéral ODSQL entre guillemets doubles (gère apostrophes et accents). */
function q(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export type BoampWhere = {
  where: string;
  /** Département utilisé pour élargir la recherche de ville, ou null. */
  department: string | null;
};

export function buildBoampWhere(domaine: string, ville: string): BoampWhere {
  const d = cleanInput(domaine).slice(0, 80);
  const v = cleanInput(ville).slice(0, 60);
  const clauses: string[] = [
    "datelimitereponse >= now()",
    "etat IN ('INITIAL','RECTIFICATIF')",
  ];
  if (d) {
    clauses.push(`(search(objet,${q(d)}) OR search(descripteur_libelle,${q(d)}))`);
  }
  let department: string | null = null;
  if (v) {
    department = lookupDepartmentForCity(v);
    const parts = [`search(objet,${q(v)})`, `search(nomacheteur,${q(v)})`];
    if (department) parts.push(`code_departement=${q(department)}`);
    clauses.push(`(${parts.join(" OR ")})`);
  }
  return { where: clauses.join(" AND "), department };
}

/* -------------------------------------------------------------------------- */
/*  Utilitaires d'extraction                                                  */
/* -------------------------------------------------------------------------- */

const MONTH_NAMES_FR = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

function asArray<T>(value: T | T[] | null | undefined): T[] {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function cleanText(value: unknown, maxLen = 400): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  let text = String(value)
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;
  if (text.length > maxLen) text = text.slice(0, maxLen - 1).trimEnd() + "…";
  return text;
}

/** Texte d'un nœud JSON BOAMP (chaîne, nombre, ou objet `{ "#text": … }`). */
function textOf(node: unknown, maxLen = 400): string | null {
  if (typeof node === "string" || typeof node === "number") return cleanText(node, maxLen);
  if (Array.isArray(node)) {
    for (const item of node) {
      const text = textOf(item, maxLen);
      if (text) return text;
    }
    return null;
  }
  if (node && typeof node === "object") {
    const rec = node as Record<string, unknown>;
    if ("#text" in rec) return textOf(rec["#text"], maxLen);
  }
  return null;
}

type DeepMatch = { key: string; value: unknown };

/** Parcours récursif : renvoie toutes les valeurs dont la clé satisfait `keyTest`. */
function deepFind(node: unknown, keyTest: (key: string) => boolean, depth = 0, out: DeepMatch[] = []): DeepMatch[] {
  if (depth > 24 || node === null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) deepFind(item, keyTest, depth + 1, out);
    return out;
  }
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (keyTest(key)) out.push({ key, value });
    deepFind(value, keyTest, depth + 1, out);
  }
  return out;
}

function leafIs(name: string): (key: string) => boolean {
  const re = new RegExp(`(?:^|:)${name}$`);
  return (key) => re.test(key);
}

function hasContent(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.some(hasContent);
  if (typeof value === "object") return Object.keys(value as Record<string, unknown>).length > 0;
  return true;
}

function parseNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? raw : null;
  if (typeof raw !== "string") return null;
  const normalized = raw.replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function formatAmount(value: number, currency: string | null): string {
  const formatted = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(value);
  if (!currency) return formatted;
  const code = currency.trim().toUpperCase();
  return code === "EUR" ? `${formatted} €` : `${formatted} ${code}`;
}

function currencyOf(rec: Record<string, unknown>): string | null {
  const raw = rec["@currencyID"] ?? rec["@devise"] ?? rec.currency ?? rec.devise;
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

/** Montant simple ou fourchette à partir d'un nœud `{ valeur }` / `{ #text }` / `{ fourchette }`. */
function estimationText(node: unknown): string | null {
  for (const item of asArray(node)) {
    if (typeof item === "string" || typeof item === "number") {
      const value = parseNumber(item);
      if (value !== null) return formatAmount(value, null);
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const currency = currencyOf(rec);
    const value = parseNumber(rec.valeur ?? rec["#text"] ?? rec.value ?? rec.montant);
    if (value !== null) return formatAmount(value, currency);

    const fourchette = rec.fourchette;
    if (fourchette && typeof fourchette === "object") {
      const frec = fourchette as Record<string, unknown>;
      const basNode = frec.valeurBasse ?? frec.valeurMin ?? frec.min;
      const hautNode = frec.valeurHaute ?? frec.valeurMax ?? frec.max;
      const inner = (n: unknown): number | null => {
        if (n && typeof n === "object") {
          const nrec = n as Record<string, unknown>;
          return parseNumber(nrec.valeur ?? nrec["#text"] ?? nrec.value);
        }
        return parseNumber(n);
      };
      const bas = inner(basNode);
      const haut = inner(hautNode);
      if (bas !== null && haut !== null) {
        return `entre ${formatAmount(bas, currency)} et ${formatAmount(haut, currency)}`;
      }
      if (bas !== null) return `à partir de ${formatAmount(bas, currency)}`;
      if (haut !== null) return `jusqu'à ${formatAmount(haut, currency)}`;
    }
  }
  return null;
}

function uniqueStrings(values: (string | null | undefined)[], max = 30, maxLen = 400): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    if (!raw) continue;
    const text = cleanText(raw, maxLen);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= max) break;
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  Budget                                                                    */
/* -------------------------------------------------------------------------- */

function budgetFromAmounts(amounts: string[], kind: "global" | "lots" | "mixed"): string | null {
  const list = uniqueStrings(amounts, 4, 80);
  if (list.length === 0) return null;
  if (list.length === 1) {
    return kind === "lots" ? `Montant estimé par lot : ${list[0]}` : `Montant estimé : ${list[0]}`;
  }
  const suffix = amounts.length > list.length ? "…" : "";
  const joined = list.join(" ; ") + suffix;
  return kind === "lots" || kind === "mixed"
    ? `Montants indiqués dans l'avis (par lot) : ${joined}`
    : `Montants indiqués dans l'avis : ${joined}`;
}

function extractBudget(famille: string, data: Record<string, unknown>): string | null {
  if (famille === "FNS") {
    const fns = data.FNSimple as Record<string, unknown> | undefined;
    const initial = fns?.initial as Record<string, unknown> | undefined;
    const nature = initial?.natureMarche as Record<string, unknown> | undefined;
    const globalEst = estimationText(nature?.valeurEstimee);
    if (globalEst) return `Montant estimé : ${globalEst}`;

    const lotsNode = initial?.lots as Record<string, unknown> | undefined;
    const lots = asArray(lotsNode?.lot as unknown);
    const lotAmounts: string[] = [];
    for (const lot of lots) {
      if (!lot || typeof lot !== "object") continue;
      const est = estimationText((lot as Record<string, unknown>).estimationValeur);
      if (est) lotAmounts.push(est);
    }
    return budgetFromAmounts(lotAmounts, "lots");
  }

  if (famille === "JOUE") {
    const root = (data.EFORMS as Record<string, unknown> | undefined) ?? data;
    const overall = deepFind(root, leafIs("EstimatedOverallContractAmount"))
      .map((m) => estimationText(m.value))
      .filter((v): v is string => Boolean(v));
    if (overall.length > 0) return budgetFromAmounts(overall, "global");

    const framework = deepFind(root, leafIs("FrameworkMaximumAmount"))
      .map((m) => estimationText(m.value))
      .filter((v): v is string => Boolean(v));
    if (framework.length > 0) return budgetFromAmounts(framework, "mixed");
    return null;
  }

  if (famille === "DSP") {
    const dsp = data.DSP as Record<string, unknown> | undefined;
    const initial = dsp?.initial as Record<string, unknown> | undefined;
    const description = initial?.descriptionMarche as Record<string, unknown> | undefined;
    const total = estimationText(description?.estimationValeurTotal);
    if (total) return `Montant estimé : ${total}`;

    const lots = asArray(description?.lot);
    const lotAmounts: string[] = [];
    for (const lot of lots) {
      if (!lot || typeof lot !== "object") continue;
      const rec = lot as Record<string, unknown>;
      const est = estimationText(rec.estimationValeur);
      if (est) lotAmounts.push(est);
    }
    return budgetFromAmounts(lotAmounts, "lots");
  }

  // MAPA, DIVERS : aucun montant dans le schéma BOAMP.
  return null;
}

/* -------------------------------------------------------------------------- */
/*  Pièces demandées                                                          */
/* -------------------------------------------------------------------------- */

const MAPA_PIECE_LABELS: Record<string, string> = {
  justificationAutre: "Autre justification (voir texte)",
  chiffresAffaires: "Chiffre d'affaires",
  DC1: "DC1 — lettre de candidature",
  DC2: "DC2 — déclaration du candidat",
  DC3: "DC3 — valeur professionnelle",
  DC4: "DC4 — déclaration concernant les sous-traitants",
  effectifs: "Effectifs moyens annuels",
  redressementJudiciaire: "Redressement judiciaire",
  attestationObligationsFiscales: "Attestation d'obligations fiscales",
  article2141: "Article 2141 CCP",
  articlesD8222: "Article D8222",
  listeFournituresServices: "Liste des fournitures/services",
  articlesL5212: "Article L5212",
  risquesProfessionels: "Assurance risques professionnels",
  documentsAutreOperateur: "Documents d'un autre opérateur",
  traductionFrancaiseAttributaire: "Traduction FR (attributaire)",
  traductionFrancaiseCandidat: "Traduction FR (candidat)",
  "articlesL1221-L3243": "Article L1221 / L3243",
  certificatPaysOrigine: "Certificat du pays d'origine",
  equipementTechnique: "Équipement technique",
  justificationComment: "Texte libre",
  articleL3243: "Article L3243",
  bilans: "Bilans / extraits de bilans",
  indicationTitresOperateur: "Titres de l'opérateur",
  listeTravaux: "Liste des travaux",
  qualificationsProfessionnelles: "Qualifications professionnelles",
  equipementFournituresServices: "Équipements fournitures/services",
  indicationTitresCadres: "Titres des cadres",
  detailFournitures: "Détail des fournitures",
  defenseNationaliteCandidat: "Défense / nationalité (candidat)",
  defenseHabilitationSecret: "Habilitation secret",
  autorisationSpecifique: "Autorisation spécifique",
  conformiteFournitures: "Conformité des fournitures",
};

function humanizeCode(code: string): string {
  const words = code
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function extractPieces(famille: string, data: Record<string, unknown>): string[] | null {
  const pieces: string[] = [];

  if (famille === "FNS") {
    const fns = data.FNSimple as Record<string, unknown> | undefined;
    const initial = fns?.initial as Record<string, unknown> | undefined;
    const procedure = initial?.procedure as Record<string, unknown> | undefined;
    for (const key of ["capaciteExercice", "capaciteEcoFin", "capaciteTech"]) {
      const text = textOf(procedure?.[key], 450);
      if (text) pieces.push(text);
    }
    const result = uniqueStrings(pieces, 6, 450);
    return result.length > 0 ? result : null;
  }

  if (famille === "MAPA") {
    const mapa = data.MAPA as Record<string, unknown> | undefined;
    const initial = mapa?.initial as Record<string, unknown> | undefined;
    const justifications = initial?.justifications as Record<string, unknown> | undefined;
    if (justifications && typeof justifications === "object" && !Array.isArray(justifications)) {
      for (const [code, raw] of Object.entries(justifications)) {
        if (raw === null || raw === undefined || raw === false) continue;
        const label = MAPA_PIECE_LABELS[code] ?? humanizeCode(code);
        if (typeof raw === "string") {
          const text = cleanText(raw, 320);
          pieces.push(text ?? label);
        } else if (typeof raw === "object" && !Array.isArray(raw)) {
          const rec = raw as Record<string, unknown>;
          const keys = Object.keys(rec);
          if (keys.length === 0 || keys.includes("non")) continue;
          const text =
            textOf(rec.precisions, 320) ??
            textOf(rec.commentaire, 320) ??
            textOf(rec["#text"], 320);
          pieces.push(text ?? label);
        }
      }
    }
    const result = uniqueStrings(pieces, 25, 320);
    return result.length > 0 ? result : null;
  }

  if (famille === "JOUE") {
    const root = (data.EFORMS as Record<string, unknown> | undefined) ?? data;
    for (const criterion of deepFind(root, leafIs("SelectionCriteria"))) {
      for (const description of deepFind(criterion.value, leafIs("Description"))) {
        const text = textOf(description.value, 400);
        if (text && text.replace(/\W/g, "").length >= 8) pieces.push(text);
      }
    }
    const result = uniqueStrings(pieces, 15, 400);
    return result.length > 0 ? result : null;
  }

  if (famille === "DSP") {
    const dsp = data.DSP as Record<string, unknown> | undefined;
    const initial = dsp?.initial as Record<string, unknown> | undefined;
    const situation = initial?.situation as Record<string, unknown> | undefined;
    if (hasContent(situation?.capaEcoFiDoc)) {
      pieces.push("Documents de capacité économique et financière demandés (détail dans le DCE)");
    }
    if (hasContent(situation?.capaTechDoc)) {
      pieces.push("Documents de capacité technique demandés (détail dans le DCE)");
    }
    return pieces.length > 0 ? pieces : null;
  }

  return null;
}

/* -------------------------------------------------------------------------- */
/*  Caution                                                                   */
/* -------------------------------------------------------------------------- */

function extractCaution(famille: string, data: Record<string, unknown>): string | null {
  if (famille === "JOUE") {
    const root = (data.EFORMS as Record<string, unknown> | undefined) ?? data;
    const guarantees = deepFind(root, leafIs("RequiredFinancialGuarantee"));
    let required = false;
    for (const guarantee of guarantees) {
      const description = deepFind(guarantee.value, leafIs("Description"))
        .map((m) => textOf(m.value, 320))
        .find((text): text is string => Boolean(text));
      if (description) return description;
      for (const code of deepFind(guarantee.value, leafIs("GuaranteeTypeCode"))) {
        if ((textOf(code.value) ?? "").toLowerCase() === "true") required = true;
      }
    }
    return required ? "Caution ou garantie financière exigée (montant non précisé dans l'avis)" : null;
  }

  if (famille === "MAPA") {
    const mapa = data.MAPA as Record<string, unknown> | undefined;
    const initial = mapa?.initial as Record<string, unknown> | undefined;
    const conditions = initial?.conditions as Record<string, unknown> | undefined;
    return textOf(conditions?.garanties, 320);
  }

  // FNS, DSP, DIVERS : pas de champ structuré exploitable sans risque de faux positif.
  return null;
}

/* -------------------------------------------------------------------------- */
/*  Date limite                                                               */
/* -------------------------------------------------------------------------- */

/** Convertit un instant UTC en heure locale de Paris, au format ISO sans décalage (ex. 2026-12-22T11:00:00). */
function utcToParisNaive(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Paris",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
    const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
    const year = pick("year");
    const month = pick("month");
    const day = pick("day");
    const hour = pick("hour") === "24" ? "00" : pick("hour");
    const minute = pick("minute");
    const second = pick("second");
    if (!year || !month || !day || !hour || !minute) return null;
    return `${year}-${month}-${day}T${hour}:${minute}:${second || "00"}`;
  } catch {
    return null;
  }
}

/**
 * Date limite affichable, en heure de Paris, au format ISO local `AAAA-MM-JJTHH:mm:ss`.
 * - JOUE : `datelimitereponse` est un vrai UTC → conversion vers Europe/Paris.
 * - FNS, MAPA, DSP, DIVERS : `datelimitereponse` contient déjà l'heure de Paris « déguisée en UTC » → sans conversion.
 */
export function normalizeDeadline(raw: unknown, famille: string): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value) return null;

  const full = value.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/i);
  if (!full) {
    const dateOnly = value.match(/^(\d{4}-\d{2}-\d{2})$/);
    return dateOnly ? dateOnly[1] : value;
  }
  const [, day, hour, minute, second, zone] = full;

  if (famille === "JOUE" && zone) {
    const normalizedZone = zone.toUpperCase() === "Z" ? "+00:00" : zone.includes(":") ? zone : `${zone.slice(0, 3)}:${zone.slice(3)}`;
    const paris = utcToParisNaive(`${day}T${hour}:${minute}:${second ?? "00"}${normalizedZone}`);
    if (paris) return paris;
  }
  // Heure locale de Paris telle quelle (ou fuseau inconnu).
  return `${day}T${hour}:${minute}:${second ?? "00"}`;
}

/* -------------------------------------------------------------------------- */
/*  Autres champs de contexte                                                 */
/* -------------------------------------------------------------------------- */

const DEPARTMENT_NAMES: Record<string, string> = {
  "1": "Ain", "2": "Aisne", "3": "Allier", "4": "Alpes-de-Haute-Provence", "5": "Hautes-Alpes",
  "6": "Alpes-Maritimes", "7": "Ardèche", "8": "Ardennes", "9": "Ariège", "10": "Aube",
  "11": "Aude", "12": "Aveyron", "13": "Bouches-du-Rhône", "14": "Calvados", "15": "Cantal",
  "16": "Charente", "17": "Charente-Maritime", "18": "Cher", "19": "Corrèze", "2A": "Corse-du-Sud",
  "2B": "Haute-Corse", "21": "Côte-d'Or", "22": "Côtes-d'Armor", "23": "Creuse", "24": "Dordogne",
  "25": "Doubs", "26": "Drôme", "27": "Eure", "28": "Eure-et-Loir", "29": "Finistère",
  "30": "Gard", "31": "Haute-Garonne", "32": "Gers", "33": "Gironde", "34": "Hérault",
  "35": "Ille-et-Vilaine", "36": "Indre", "37": "Indre-et-Loire", "38": "Isère", "39": "Jura",
  "40": "Landes", "41": "Loir-et-Cher", "42": "Loire", "43": "Haute-Loire", "44": "Loire-Atlantique",
  "45": "Loiret", "46": "Lot", "47": "Lot-et-Garonne", "48": "Lozère", "49": "Maine-et-Loire",
  "50": "Manche", "51": "Marne", "52": "Haute-Marne", "53": "Mayenne", "54": "Meurthe-et-Moselle",
  "55": "Meuse", "56": "Morbihan", "57": "Moselle", "58": "Nièvre", "59": "Nord",
  "60": "Oise", "61": "Orne", "62": "Pas-de-Calais", "63": "Puy-de-Dôme", "64": "Pyrénées-Atlantiques",
  "65": "Hautes-Pyrénées", "66": "Pyrénées-Orientales", "67": "Bas-Rhin", "68": "Haut-Rhin",
  "69": "Rhône", "70": "Haute-Saône", "71": "Saône-et-Loire", "72": "Sarthe", "73": "Savoie",
  "74": "Haute-Savoie", "75": "Paris", "76": "Seine-Maritime", "77": "Seine-et-Marne", "78": "Yvelines",
  "79": "Deux-Sèvres", "80": "Somme", "81": "Tarn", "82": "Tarn-et-Garonne", "83": "Var",
  "84": "Vaucluse", "85": "Vendée", "86": "Vienne", "87": "Haute-Vienne", "88": "Vosges",
  "89": "Yonne", "90": "Territoire de Belfort", "91": "Essonne", "92": "Hauts-de-Seine",
  "93": "Seine-Saint-Denis", "94": "Val-de-Marne", "95": "Val-d'Oise", "971": "Guadeloupe",
  "972": "Martinique", "973": "Guyane", "974": "La Réunion", "976": "Mayotte",
};

function formatCityName(raw: string): string {
  let city = raw.replace(/\s+/g, " ").trim();
  city = city.replace(/\s+CEDEX(?:\s+\d+)?$/i, "");
  if (!city) return raw;
  if (city === city.toUpperCase()) {
    const smallWords = new Set(["de", "du", "des", "d", "l", "le", "la", "les", "en", "sur", "sous", "au", "aux", "et", "a"]);
    city = city
      .toLowerCase()
      .split(" ")
      .map((word) => {
        const sub = word.split("-").map((part, index) => {
          if (index > 0 && smallWords.has(part)) return part;
          if (part === "d" || part === "l") return part + "'";
          return part.charAt(0).toUpperCase() + part.slice(1);
        }).join("-");
        return sub;
      })
      .join(" ")
      .replace(/D' /g, "D'")
      .replace(/L' /g, "L'");
  }
  return city;
}

function extractCity(famille: string, data: Record<string, unknown>): string | null {
  let raw: unknown;
  if (famille === "FNS") {
    const fns = data.FNSimple as Record<string, unknown> | undefined;
    raw = (fns?.organisme as Record<string, unknown> | undefined)?.ville;
  } else if (famille === "MAPA") {
    const mapa = data.MAPA as Record<string, unknown> | undefined;
    raw = ((mapa?.organisme as Record<string, unknown> | undefined)?.adr as Record<string, unknown> | undefined)?.ville;
  } else if (famille === "DSP") {
    const dsp = data.DSP as Record<string, unknown> | undefined;
    raw = ((dsp?.organisme as Record<string, unknown> | undefined)?.adr as Record<string, unknown> | undefined)?.ville;
  } else if (famille === "DIVERS") {
    const divers = data.DIVERS as Record<string, unknown> | undefined;
    raw = ((divers?.organisme as Record<string, unknown> | undefined)?.adr as Record<string, unknown> | undefined)?.ville;
  }
  const text = textOf(raw, 120);
  return text ? formatCityName(text) : null;
}

const TYPE_MARCHE_LABELS: Record<string, string> = {
  TRAVAUX: "Travaux",
  SERVICES: "Services",
  FOURNITURES: "Fournitures",
};

function extractTypeMarche(raw: unknown): string | null {
  const values = asArray(raw)
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean)
    .map((value) => TYPE_MARCHE_LABELS[value.toUpperCase()] ?? value);
  const unique = Array.from(new Set(values));
  return unique.length > 0 ? unique.join(" / ") : null;
}

function extractDepartement(raw: unknown): string | null {
  const codes = asArray(raw)
    .map((item) => (typeof item === "string" ? item.trim() : typeof item === "number" ? String(item) : ""))
    .filter(Boolean);
  const unique = Array.from(new Set(codes));
  if (unique.length === 0) return null;
  return unique
    .slice(0, 3)
    .map((code) => {
      const name = DEPARTMENT_NAMES[code.toUpperCase()];
      return name ? `${name} (${code})` : `Dép. ${code}`;
    })
    .join(", ");
}

/* -------------------------------------------------------------------------- */
/*  Mapping d'un enregistrement BOAMP → TenderNotice                          */
/* -------------------------------------------------------------------------- */

export type BoampRecord = {
  idweb?: unknown;
  famille?: unknown;
  famille_libelle?: unknown;
  objet?: unknown;
  nomacheteur?: unknown;
  datelimitereponse?: unknown;
  dateparution?: unknown;
  url_avis?: unknown;
  code_departement?: unknown;
  type_marche?: unknown;
  procedure_libelle?: unknown;
  donnees?: unknown;
};

export function mapBoampRecord(record: BoampRecord): TenderNotice {
  const id = typeof record.idweb === "string" || typeof record.idweb === "number" ? String(record.idweb).trim() : "";
  const famille = typeof record.famille === "string" ? record.famille.trim().toUpperCase() : "";

  let data: Record<string, unknown> = {};
  if (typeof record.donnees === "string" && record.donnees.trim()) {
    try {
      const parsed: unknown = JSON.parse(record.donnees);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      // `donnees` illisible : les champs racine restent exploitables, le reste sera « Non trouvé ».
    }
  }

  const urlRaw = typeof record.url_avis === "string" ? record.url_avis.trim() : "";
  const lienOriginal = /^https?:\/\//i.test(urlRaw) ? urlRaw.slice(0, 600) : null;

  return {
    id,
    objet: textOf(record.objet, 600),
    organisme: textOf(record.nomacheteur, 260),
    dateLimite: normalizeDeadline(record.datelimitereponse, famille),
    budget: extractBudget(famille, data),
    piecesDemandees: extractPieces(famille, data),
    caution: extractCaution(famille, data),
    prixDossier: null, // Jamais présent dans le schéma BOAMP → toujours « Non trouvé ».
    lienOriginal,
    ville: extractCity(famille, data),
    departement: extractDepartement(record.code_departement),
    famille: famille || null,
    familleLibelle: textOf(record.famille_libelle, 120),
    typeMarche: extractTypeMarche(record.type_marche),
    procedure: textOf(record.procedure_libelle, 120),
    dateParution: textOf(record.dateparution, 40),
    source: "BOAMP",
  };
}

/* -------------------------------------------------------------------------- */
/*  Recherche                                                                 */
/* -------------------------------------------------------------------------- */

type CacheEntry = { expiresAt: number; value: TenderSearchResponse };
const cache = new Map<string, CacheEntry>();

function readCache(key: string): TenderSearchResponse | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function writeCache(key: string, value: TenderSearchResponse) {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
}

export type BoampSearchParams = {
  domaine: string;
  ville?: string;
  page: number;
  limit: number;
};

const BASE_WARNING =
  "Le budget, les pièces demandées, la caution et le prix du dossier ne figurent que dans certains avis BOAMP : tout champ absent de l'avis est affiché « Non trouvé ». Le dossier de consultation (DCE) reste la source complète.";

export async function searchBoamp(params: BoampSearchParams): Promise<TenderSearchResponse> {
  const domaine = cleanInput(params.domaine).slice(0, 80);
  const ville = cleanInput(params.ville ?? "").slice(0, 60);
  const page = Math.max(1, Math.floor(params.page));
  const limit = Math.min(50, Math.max(1, Math.floor(params.limit)));
  const offset = (page - 1) * limit;
  if (offset + limit > MAX_OFFSET_PLUS_LIMIT) {
    throw new BoampError(
      "Trop de résultats pour cette recherche : affinez le domaine ou la ville (la source limite l'accès à 10 000 avis).",
    );
  }

  const { where, department } = buildBoampWhere(domaine, ville);
  const searchParams = new URLSearchParams({
    where,
    select: SELECT_FIELDS,
    order_by: "datelimitereponse asc,idweb asc",
    limit: String(limit),
    offset: String(offset),
  });
  const url = `${BOAMP_ENDPOINT}?${searchParams.toString()}`;

  const cacheKey = `${where}|${limit}|${offset}`;
  const cached = readCache(cacheKey);
  if (cached) {
    return {
      ...cached,
      page,
      query: { domaine, ville, pays: "France" },
    };
  }

  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    const name = (error as { name?: string })?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      throw new BoampError("Le service BOAMP n'a pas répondu à temps. Réessayez dans quelques instants.");
    }
    throw new BoampError("Impossible de joindre le service BOAMP. Vérifiez votre connexion Internet puis réessayez.");
  }

  if (!response.ok) {
    let detail = "";
    try {
      const payload = (await response.json()) as { message?: unknown };
      if (typeof payload?.message === "string") detail = payload.message;
    } catch {
      // corps illisible : on garde le message générique
    }
    console.error(`[tenders/boamp] HTTP ${response.status} ${detail}`);
    if (response.status === 429) {
      throw new BoampError("Le service BOAMP limite temporairement les requêtes. Réessayez dans quelques instants.");
    }
    if (response.status >= 400 && response.status < 500) {
      throw new BoampError("La recherche a été refusée par le service BOAMP. Vérifiez les mots-clés saisis.");
    }
    throw new BoampError(`Le service BOAMP est momentanément indisponible (HTTP ${response.status}). Réessayez plus tard.`);
  }

  let payload: { results?: unknown; total_count?: unknown };
  try {
    payload = (await response.json()) as { results?: unknown; total_count?: unknown };
  } catch {
    throw new BoampError("La réponse du service BOAMP est illisible. Réessayez plus tard.");
  }

  const records = Array.isArray(payload.results) ? (payload.results as BoampRecord[]) : [];
  const items = records.map(mapBoampRecord).filter((item) => item.id.length > 0);
  const total = typeof payload.total_count === "number" && Number.isFinite(payload.total_count) ? payload.total_count : items.length;

  const warnings = [BASE_WARNING];
  if (department) {
    warnings.push(
      `La recherche sur « ${ville} » inclut aussi les avis du département ${department} (communes voisines) pour ne pas manquer d'appels d'offres locaux.`,
    );
  }

  const result: TenderSearchResponse = {
    items,
    total,
    page,
    limit,
    source: "BOAMP",
    sourceUrl: BOAMP_SOURCE_URL,
    query: { domaine, ville, pays: "France" },
    warning: warnings.join(" "),
  };
  writeCache(cacheKey, result);
  return result;
}
