import type { ChecklistCategory, ChecklistItem, PdfAnalysis, PdfExtraction } from "./types";

/**
 * Extraction locale (sans IA) des informations d'un PDF d'appel d'offres.
 * Heuristique par mots-clés : chaque valeur retournée est un extrait littéral du
 * document ; si rien n'est trouvé, le champ reste null (« Non trouvé »).
 */

type PieceDef = { label: string; re: RegExp; categorie: ChecklistCategory };

const PIECES: PieceDef[] = [
  {
    label: "DUME (Document unique de marché européen)",
    re: /\bDUME\b|document unique de march[ée] europ[ée]en/i,
    categorie: "Administratif",
  },
  {
    label: "DC1 (lettre de candidature)",
    re: /\bDC1\b|lettre de candidature/i,
    categorie: "Administratif",
  },
  {
    label: "DC2 (déclaration du candidat)",
    re: /\bDC2\b|d[ée]claration du candidat/i,
    categorie: "Administratif",
  },
  {
    label: "Extrait Kbis ou justificatif d'immatriculation",
    re: /\bKbis\b|extrait d'immatriculation|justificatif d'immatriculation|extrait du registre (?:du commerce|des soci[ée]t[ée]s)/i,
    categorie: "Administratif",
  },
  {
    label: "Attestation fiscale et sociale",
    re: /attestation fiscale|attestation de vigilance|attestation sociale|attestations? de r[ée]gularit[ée] fiscale/i,
    categorie: "Administratif",
  },
  {
    label: "Relevé d'identité bancaire (RIB)",
    re: /\bRIB\b|relev[ée] d'identit[ée] bancaire/i,
    categorie: "Financier",
  },
  {
    label: "Attestation d'assurance",
    re: /attestation d'assurance|assurance\s+responsabilit[ée]\s+civile|responsabilit[ée] civile professionnelle/i,
    categorie: "Financier",
  },
  {
    label: "Certificats de qualification professionnelle (Qualibat, Qualifelec…)",
    re: /\bQualibat\b|\bQualifelec\b|\bQualiPAC\b|certificats?\s+de\s+qualification|qualifications?\s+professionnelles?/i,
    categorie: "Technique",
  },
  {
    label: "Statuts de la société",
    re: /\bstatuts\b/i,
    categorie: "Administratif",
  },
  {
    label: "Comptes annuels ou bilans",
    re: /comptes annuels|derniers bilans?|bilans? et comptes/i,
    categorie: "Financier",
  },
  {
    label: "Références professionnelles",
    re: /r[ée]f[ée]rences? (?:professionnelles?|similaires?)|fiches? de r[ée]f[ée]rence/i,
    categorie: "Technique",
  },
  {
    label: "Moyens humains et matériels",
    re: /moyens humains|moyens mat[ée]riels|d[ée]claration des moyens/i,
    categorie: "Technique",
  },
  {
    label: "Déclaration sur l'honneur",
    re: /d[ée]claration sur l'honneur/i,
    categorie: "Administratif",
  },
  {
    label: "Pouvoirs ou habilitation du signataire",
    re: /pouvoirs? de signature|habilitation (?:du|de) signataire|d[ée]l[ée]gation de signature/i,
    categorie: "Administratif",
  },
];

const DATE_SRC =
  "\\d{1,2}\\s*[/.]\\s*\\d{1,2}\\s*[/.]\\s{0,3}\\d{2,4}|\\d{1,2}(?:er)?\\s+(?:janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[ûu]t|septembre|octobre|novembre|d[ée]cembre)\\s+\\d{4}";

const LOOKS_LIKE_LABEL =
  /^(?:objet|organisme|pouvoir adjudicateur|acheteur|entit[ée] adjudicatrice|autorit[ée] contractante|date|budget|montant|pi[èe]ces?|caution|garantie|prix|co[ûu]t|proc[ée]dure|r[ée]f[ée]rence|t[ée]l[ée]phone|adresse|e-?mail|courriel|crit[èe]res?|visite|r[ée]union|modalit[ée]s)\b[^.]{0,60}:$/i;

function normalize(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function cleanValue(raw: string, maxLen = 300): string | null {
  let value = raw
    .replace(/\s+/g, " ")
    .replace(/^[\s:;,.•·▪◦*\-–—]+/, "")
    .replace(/[\s;,]+$/, "")
    .trim();
  if (value.length < 2) return null;
  if (value.length > maxLen) value = value.slice(0, maxLen - 1).trimEnd() + "…";
  return value;
}

function stripBullet(line: string): string {
  return line.replace(/^[\s•·▪◦*\-–—]+/, "").trim();
}

/** Ligne de titre en majuscules (« 5. GARANTIE FINANCIÈRE ET CAUTIONNEMENT », « RÈGLEMENT DE CONSULTATION »). */
function isHeadingLine(line: string): boolean {
  const text = line.trim();
  if (text.length < 5) return false;
  const letters = text.replace(/[^\p{L}]/gu, "");
  if (letters.length < 5) return false;
  const upper = text.replace(/[^\p{L}]/gu, "").replace(/[^\p{Lu}]/gu, "").length;
  if (upper / letters.length < 0.9) return false;
  return text.split(/\s+/).length >= 2;
}

/** Une ligne qui commence par une étiquette courte suivie de « : » (ex. « SIRET : … », « Caution : … »). */
const STARTS_WITH_LABEL = /^[A-ZÀ-ÖØ-Þ][\wÀ-ÿ'’ ()/-]{1,45}\s*:\s*\S/;

/**
 * Concatène les lignes de continuation d'une valeur coupée par le retour à la ligne du PDF.
 * S'arrête à la fin de phrase, au guillemet fermant, à un titre ou à une nouvelle étiquette.
 */
function joinContinuation(lines: string[], start: number, first: string, maxLen: number, maxLines = 6): string {
  let out = first.trim();
  for (let j = start; j < Math.min(lines.length, start + maxLines); j++) {
    const current = out.trim();
    if (!current) {
      out = lines[j];
      continue;
    }
    const quotedOpen = /^[«"]/.test(current);
    if (quotedOpen) {
      if (/[»"]/.test(current.slice(1))) break;
    } else if (/[.!?…][»")\]]?$/.test(current)) {
      break;
    }
    if (current.length >= maxLen) break;

    const next = lines[j];
    if (!next || isHeadingLine(next)) break;
    if (STARTS_WITH_LABEL.test(next) && !/^\d/.test(next)) break;

    if (/[-\u2010\u2011]$/.test(current)) {
      out = current + next;
    } else {
      out = current + " " + next;
    }
  }
  return out;
}

/** Nettoie la valeur assemblée : retire le texte qui suit (guillemet fermant, nouvelle étiquette « … : »). */
function finishValue(raw: string, maxLen: number): string | null {
  let value = raw.replace(/\s+/g, " ").trim();
  if (!value) return null;

  // Retire une étiquette reprise en tête (« Objet : … », « Caution : … »).
  const leadingLabel = value.match(/^[A-ZÀ-ÖØ-Þ][\wÀ-ÿ'’ ()/-]{1,30}\s*:\s+(?=\S)/);
  if (leadingLabel && !/https?$/i.test(leadingLabel[0].replace(/\s*:$/, "").trim())) {
    value = value.slice(leadingLabel[0].length).trim();
  }

  // Valeur entre guillemets : on s'arrête au guillemet fermant.
  if (/^[«"]/.test(value)) {
    const closers = [value.indexOf("»", 1), value.indexOf('"', 1)].filter((index) => index > 0);
    if (closers.length > 0) value = value.slice(0, Math.min(...closers) + 1);
  }
  // Coupe avant une nouvelle étiquette « Libellé : » collée à la phrase suivante.
  const labelBreak = value.slice(20).search(/[.!?]\s+(?=[A-ZÀ-Ý][^:]{0,45}\s*:)/);
  if (labelBreak >= 0) value = value.slice(0, 20 + labelBreak + 1);

  value = value
    .replace(/^[\s:;,.•·▪◦*\-–—]+/, "")
    .replace(/[\s,;:]+$/, "")
    .trim();
  if (value.length < 2) return null;
  if (value.length > maxLen) value = value.slice(0, maxLen - 1).trimEnd() + "…";
  return value;
}

function looksLikeUrlColon(line: string, colonIdx: number): boolean {
  const before = line.slice(Math.max(0, colonIdx - 6), colonIdx);
  return /https?$|ftp$/i.test(before);
}

/**
 * Cherche une ligne contenant le mot-clé et renvoie la valeur qui le suit
 * (après « : », ou dans le paragraphe suivant quand la ligne est un titre).
 */
function lineValue(
  text: string,
  keyword: RegExp,
  maxLen = 280,
  continuation = true,
  preferHeading = false,
): string | null {
  const lines = text
    .split("\n")
    .map((line) => stripBullet(line))
    .filter(Boolean);

  const search = (headingsOnly: boolean): string | null => {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      keyword.lastIndex = 0;
      const match = keyword.exec(line);
      if (!match) continue;
      // Un libellé se trouve en début de ligne : ignore une mention perdue au milieu d'une phrase.
      if (match.index > 48) continue;

      const heading = isHeadingLine(line);
      if (headingsOnly && !heading) continue;

      let inlineValue = "";
      let startsInline = false;

      if (!heading) {
        const colonIdx = line.indexOf(":");
        const urlColon = colonIdx >= 0 && looksLikeUrlColon(line, colonIdx);
        if (colonIdx >= 0 && !urlColon) {
          const gap =
            colonIdx >= match.index
              ? line.slice(match.index + match[0].length, colonIdx)
              : line.slice(0, colonIdx);
          const colonIsLabel =
            colonIdx < match.index
              ? line.slice(0, colonIdx).trim().length <= 60
              : gap.length <= 35 && !/[.!?]/.test(gap);
          if (colonIsLabel) {
            const after = line.slice(colonIdx + 1).trim();
            if (after && !LOOKS_LIKE_LABEL.test(after)) {
              inlineValue = after;
              startsInline = true;
            }
          } else {
            inlineValue = line;
            startsInline = true;
          }
        } else if (colonIdx < 0) {
          const withoutNumber = line.replace(/^\d+(?:\.\d+)*[.)]?\s*/, "").trim();
          const residual = withoutNumber.replace(keyword, " ").replace(/[\s:;,.•·▪◦*\-–—]+/g, "");
          if (residual.length > 0) {
            inlineValue = withoutNumber;
            startsInline = true;
          }
        } else {
          // Deux-points appartenant à une URL : la ligne entière est le paragraphe.
          inlineValue = line;
          startsInline = true;
        }
      }

      let raw = "";
      if (startsInline) {
        raw = continuation ? joinContinuation(lines, i + 1, inlineValue, maxLen) : inlineValue;
      } else {
        // Ligne de titre ou libellé seul : la valeur commence à la ligne suivante.
        let j = i + 1;
        while (j < lines.length && isHeadingLine(lines[j])) j++;
        if (j >= lines.length) continue;
        const next = lines[j];
        if (LOOKS_LIKE_LABEL.test(next)) continue;
        // La ligne suivante est reprise telle quelle (elle peut commencer par « Caution : … »).
        raw = continuation ? joinContinuation(lines, j + 1, next, maxLen) : next;
      }

      const cleaned = finishValue(raw, maxLen);
      if (cleaned) return cleaned;
    }
    return null;
  };

  if (preferHeading) {
    const fromHeading = search(true);
    if (fromHeading) return fromHeading;
  }
  return search(false);
}

function findDateNear(text: string, keyword: RegExp): string | null {
  const global = new RegExp(keyword.source, "gi");
  let match: RegExpExecArray | null;
  while ((match = global.exec(text))) {
    const windowText = text.slice(match.index, match.index + 280).replace(/\n+/g, " ");
    const dateMatch = windowText.match(new RegExp(DATE_SRC, "i"));
    if (!dateMatch || dateMatch.index === undefined) continue;
    const after = windowText.slice(dateMatch.index + dateMatch[0].length);
    const timeMatch = after.match(/^[\s,]*(?:à|a)?\s*(\d{1,2})\s*(?:h|:)\s*(\d{1,2})/i);
    const dateText = dateMatch[0].replace(/\s*[/.]\s*/g, "/").replace(/\s+/g, " ");
    return timeMatch ? `${dateText} à ${timeMatch[1]}h${timeMatch[2]}` : dateText;
  }
  return null;
}

function findAmountNear(text: string, keyword: RegExp): string | null {
  const global = new RegExp(keyword.source, "gi");
  const amountRe =
    /((?:\d{1,3}(?:[ .]\d{3})+|\d+)(?:,\d+)?\s*(?:€|euros?|k€|M€|millions? d['’]euros?)(?:\s*(?:HT|TTC))?)/i;
  let match: RegExpExecArray | null;
  while ((match = global.exec(text))) {
    const windowText = text.slice(match.index, match.index + 200).replace(/\n+/g, " ");
    const amount = windowText.match(amountRe);
    if (amount) return cleanValue(amount[1], 120);
  }
  return null;
}

function findUrl(text: string): string | null {
  const urls = text.match(/https?:\/\/[^\s<>"'»)]+/g) ?? [];
  const cleaned = urls.map((url) => url.replace(/[.,;:]+$/, "")).filter((url) => url.length > 10);
  if (cleaned.length === 0) return null;
  const preferred = cleaned.find((url) =>
    /(boamp|marche|achat|public|aws|demat|plateforme|e-?marche|megalis|klekoon|jointhee|bourgogne|grandlyon|lorient|permis)/i.test(
      url,
    ),
  );
  return (preferred ?? cleaned[0]).slice(0, 600);
}

export function extractFieldsDemo(rawText: string): PdfExtraction {
  const text = normalize(rawText);

  /* Objet */
  const objet = lineValue(
    text,
    /objet(?:\s+du\s+(?:march[ée]|contrat|march[ée] public))?|intitul[ée](?:\s+du\s+march[ée])?|titre\s+du\s+march[ée]|d[ée]signation\s+du\s+march[ée]/i,
    300,
  );

  /* Organisme */
  const organisme = lineValue(
    text,
    /organisme(?:\s+acheteur)?|pouvoir\s+adjudicateur|acheteur(?:\s+public)?|entit[ée]\s+adjudicatrice|autorit[ée]\s+contractante|ma[îi]tre\s+d['’]ouvrage|donneur\s+d['’]ordre/i,
    220,
  );

  /* Date limite */
  const dateLabelRe =
    /date limite|date et heure limites?|limites? de r[ée]ception|date de cl[ôo]ture|cl[ôo]ture des offres|date de remise|date de d[ée]p[ôo]t/i;
  const dateNearRe =
    /date limite|date et heure limites?|limites? de r[ée]ception|limites? de remise|cl[ôo]ture des offres|date de cl[ôo]ture|re[çc]ues? (?:au plus tard|avant)|remise des offres|d[ée]p[ôo]t des offres/i;
  const near = findDateNear(text, dateNearRe);
  const dateLine = lineValue(text, dateLabelRe, 160, false);
  const dateLimite: string | null = near ?? (dateLine && /\d/.test(dateLine) ? dateLine : null);

  /* Budget */
  const budgetRe =
    /budget(?:\s+(?:pr[ée]visionnel|maximum|estim[ée]|allou[ée]))?|montant\s+estim[ée]|montant\s+pr[ée]visionnel|valeur\s+estim[ée]e?|estimation\s+du\s+march[ée]|montant\s+maximum|montant\s+du\s+march[ée]|enveloppe\s+budg[ée]taire/i;
  let budget = findAmountNear(text, budgetRe);
  if (!budget) {
    const line = lineValue(text, budgetRe, 220);
    if (line && /\d/.test(line)) budget = line;
  }

  /* Pièces demandées */
  const pieces = PIECES.filter((piece) => piece.re.test(text)).map((piece) => piece.label);
  const piecesDemandees = pieces.length > 0 ? pieces : null;

  /* Caution */
  const caution = lineValue(
    text,
    /caution(?:nement)?|garantie\s+financi[èe]re|garantie\s+[àa]\s+premi[èe]re\s+demande|garantie\s+de\s+soumission|garantie\s+d['’]ex[ée]cution|retenue\s+de\s+garantie|d[ée]p[ôo]t\s+de\s+garantie/i,
    360,
  );

  /* Prix du dossier */
  const prixRe =
    /prix\s+du\s+dossier|prix\s+des\s+documents|frais\s+de\s+reproduction|co[ûu]t\s+du\s+dossier|prix\s+de\s+retrait|obtention\s+du\s+dossier|dossier\s+gratuit|gratuit[ée]?\s+du\s+dossier|retrait\s+du\s+dossier/i;
  let prixDossier = lineValue(text, prixRe, 240);
  if (!prixDossier) {
    const freeMatch = text.match(
      /[^\n.]{0,80}(?:dossier|documents?|consultation)[^\n.]{0,60}(?:gratuit(?:e)?|sans frais)[^\n.]{0,40}/i,
    );
    if (freeMatch) prixDossier = cleanValue(freeMatch[0], 240);
  }

  /* Lien */
  const lienOriginal = findUrl(text);

  return {
    objet,
    organisme,
    dateLimite,
    budget,
    piecesDemandees,
    caution,
    prixDossier,
    lienOriginal,
  };
}

export function analyzePdfDemo(
  rawText: string,
  meta: { fileName: string; pages: number | null },
): PdfAnalysis {
  const text = normalize(rawText);
  const extraction = extractFieldsDemo(text);

  const items: ChecklistItem[] = [];
  let counter = 0;
  const push = (
    etape: string,
    categorie: ChecklistCategory,
    detail: string | null = null,
    source: string | null = null,
  ) => {
    counter += 1;
    items.push({ id: `demo-${counter}`, etape, categorie, detail, source, fait: false });
  };

  if (extraction.dateLimite) {
    push(
      "Déposer le dossier avant la date limite indiquée",
      "Délais",
      extraction.dateLimite,
      null,
    );
  } else {
    push(
      "Vérifier la date limite de réception des offres dans le document (non détectée automatiquement)",
      "Délais",
    );
  }

  if (extraction.piecesDemandees) {
    for (const piece of extraction.piecesDemandees) {
      const def = PIECES.find((p) => p.label === piece);
      push(`Préparer : ${piece}`, def?.categorie ?? "Administratif");
    }
  } else {
    push(
      "Vérifier la liste des pièces demandées dans le document (non détectée automatiquement)",
      "Administratif",
    );
  }

  if (extraction.caution) {
    push("Constituer la garantie ou la caution demandée", "Financier", extraction.caution);
  }

  if (extraction.prixDossier) {
    push(
      "Prendre connaissance du prix du dossier et des frais éventuels",
      "Administratif",
      extraction.prixDossier,
    );
  }

  const visite = lineValue(
    text,
    /visite[^.\n]{0,50}(?:obligatoire|pr[ée]alable|sur site|sur place|des lieux|du site)|(?:obligatoire|pr[ée]alable)[^.\n]{0,30}visite|r[ée]union obligatoire|r[ée]union d['’]information/i,
    240,
  );
  if (visite) {
    push("Assister à la visite ou à la réunion obligatoire", "Visite", visite);
  }

  const remise =
    lineValue(
      text,
      /modalit[ée]s?[^.\n]{0,25}(?:remise|d[ée]p[ôo]t)|remise (?:des|de vos|de votre) offres?|d[ée]p[ôo]t (?:des|de vos|de votre) offres?|soumission (?:des|de vos) offres?/i,
      300,
      true,
      true,
    ) ??
    lineValue(
      text,
      /plateforme de d[ée]mat[ée]rialisation|d[ée]mat[ée]rialis[ée]e?/i,
      280,
    );
  if (remise) {
    push("Vérifier les modalités et la plateforme de remise des offres", "Remise", remise);
  }

  const criteres = lineValue(
    text,
    /crit[èe]res? d['’]attribution|crit[èe]res? de jugement|crit[èe]res? de s[ée]lection|pond[ée]ration/i,
    260,
  );
  if (criteres) {
    push(
      "Relire les critères d'attribution et structurer l'offre en conséquence",
      "Technique",
      criteres,
    );
  }

  push(
    "Relire le règlement de consultation et vérifier les exigences non détectées",
    "Autre",
    "Liste générée automatiquement à partir du texte du PDF : elle peut être incomplète.",
  );

  const foundCount = [
    extraction.objet,
    extraction.organisme,
    extraction.dateLimite,
    extraction.budget,
    extraction.piecesDemandees,
    extraction.caution,
    extraction.prixDossier,
  ].filter(Boolean).length;

  const avertissements = [
    "Extraction automatique par mots-clés, sans IA : vérifiez chaque information dans le document original.",
  ];
  if (foundCount < 2) {
    avertissements.push(
      "Peu d'informations ont été reconnues automatiquement : le document est peut-être structuré en tableaux, rédigé différemment ou scanné.",
    );
  }

  return {
    fileName: meta.fileName,
    pages: meta.pages,
    mode: "demo",
    extraction,
    checklist: items,
    avertissements,
  };
}
