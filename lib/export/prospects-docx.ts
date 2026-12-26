import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import {
  DRAFT_SOURCE_LABELS,
  brandName,
  displayValue,
  formatExportDateTime,
  ratingLabel,
  statusSummary,
  type ExportItem,
  type ExportPayload,
} from "./prospects";

const BRAND = "4F46E5";
const INK = "0F172A";
const MUTED = "475569";
const LIGHT = "EEF2FF";

function run(text: string, opts: { bold?: boolean; color?: string; size?: number; italics?: boolean } = {}): TextRun {
  return new TextRun({
    text,
    bold: opts.bold,
    italics: opts.italics,
    color: opts.color ?? INK,
    size: opts.size ?? 19,
    font: "Calibri",
  });
}

function cell(
  text: string,
  opts: { bold?: boolean; header?: boolean; width?: number; color?: string; size?: number; fill?: string } = {},
): TableCell {
  return new TableCell({
    width: opts.width ? { size: opts.width, type: WidthType.PERCENTAGE } : undefined,
    shading: opts.header
      ? { type: ShadingType.CLEAR, fill: BRAND, color: "auto" }
      : opts.fill
        ? { type: ShadingType.CLEAR, fill: opts.fill, color: "auto" }
        : undefined,
    margins: { top: 70, bottom: 70, left: 90, right: 90 },
    children: [
      new Paragraph({
        spacing: { before: 0, after: 0 },
        children: [
          run(text, {
            bold: opts.bold || opts.header,
            color: opts.header ? "FFFFFF" : opts.color,
            size: opts.size ?? 17,
          }),
        ],
      }),
    ],
  });
}

function tableBorders() {
  const border = { style: BorderStyle.SINGLE, size: 4, color: "D6DCE8" };
  return { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border };
}

function draftBlock(item: ExportItem): Paragraph[] {
  const draft = item.draft;
  if (!draft) return [];
  const paragraphs: Paragraph[] = [
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 260, after: 100 },
      children: [run("Message préparé pour ce prospect", { bold: true, color: BRAND, size: 23 })],
    }),
    new Paragraph({
      spacing: { before: 0, after: 80 },
      children: [
        run("Source : ", { bold: true, color: MUTED, size: 17 }),
        run(DRAFT_SOURCE_LABELS[draft.generatedBy], { size: 17 }),
      ],
    }),
  ];
  if (draft.subject.trim()) {
    paragraphs.push(
      new Paragraph({
        spacing: { before: 100, after: 40 },
        children: [run("Objet de l'email", { bold: true, color: MUTED, size: 17 })],
      }),
      new Paragraph({
        spacing: { before: 0, after: 100 },
        children: [run(draft.subject, { bold: true, size: 20 })],
      }),
    );
  }
  if (draft.emailBody.trim()) {
    paragraphs.push(
      new Paragraph({
        spacing: { before: 100, after: 40 },
        children: [run("Email", { bold: true, color: MUTED, size: 17 })],
      }),
    );
    for (const line of draft.emailBody.split(/\r?\n/)) {
      paragraphs.push(
        new Paragraph({
          spacing: { before: 0, after: 40, line: 276 },
          children: [run(line || " ", { size: 19 })],
        }),
      );
    }
  }
  if (draft.whatsappMessage.trim()) {
    paragraphs.push(
      new Paragraph({
        spacing: { before: 140, after: 40 },
        children: [run("Message WhatsApp", { bold: true, color: MUTED, size: 17 })],
      }),
      new Paragraph({
        spacing: { before: 0, after: 60, line: 276 },
        children: [run(draft.whatsappMessage, { size: 19 })],
      }),
    );
  }
  return paragraphs;
}

export async function buildProspectsDocx(payload: ExportPayload): Promise<Buffer> {
  const { profile, items, details, generatedAt } = payload;
  const brand = brandName(profile);
  const summary = statusSummary(items);
  const children: (Paragraph | Table)[] = [];

  /* ------------------------------- En-tête -------------------------------- */
  children.push(
    new Paragraph({
      spacing: { before: 0, after: 20 },
      children: [run("AFRILEAD", { bold: true, color: BRAND, size: 44 })],
    }),
    new Paragraph({
      spacing: { before: 0, after: 60 },
      children: [
        run(details ? "Fiches prospects détaillées" : "Rapport de prospection", {
          bold: true,
          color: INK,
          size: 34,
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 0, after: 220 },
      children: [
        run(
          `Édité par ${brand}${profile.activity.trim() ? ` — ${profile.activity.trim()}` : ""}`,
          { color: MUTED, size: 18 },
        ),
      ],
    }),
  );

  const metaRows: [string, string, string, string][] = [
    ["Date d'export", formatExportDateTime(generatedAt), "Prospects", String(items.length)],
    [
      "Entreprise",
      brand,
      "Mode",
      details ? "Fiches détaillées" : "Liste récapitulative",
    ],
  ];
  for (const [l1, v1, l2, v2] of metaRows) {
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: tableBorders(),
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: 28, type: WidthType.PERCENTAGE },
                shading: { type: ShadingType.CLEAR, fill: LIGHT, color: "auto" },
                margins: { top: 80, bottom: 80, left: 100, right: 100 },
                children: [
                  new Paragraph({
                    spacing: { before: 0, after: 0 },
                    children: [run(l1, { bold: true, color: MUTED, size: 15 })],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 22, type: WidthType.PERCENTAGE },
                margins: { top: 80, bottom: 80, left: 100, right: 100 },
                children: [
                  new Paragraph({
                    spacing: { before: 0, after: 0 },
                    children: [run(v1, { bold: true, size: 18 })],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 28, type: WidthType.PERCENTAGE },
                shading: { type: ShadingType.CLEAR, fill: LIGHT, color: "auto" },
                margins: { top: 80, bottom: 80, left: 100, right: 100 },
                children: [
                  new Paragraph({
                    spacing: { before: 0, after: 0 },
                    children: [run(l2, { bold: true, color: MUTED, size: 15 })],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 22, type: WidthType.PERCENTAGE },
                margins: { top: 80, bottom: 80, left: 100, right: 100 },
                children: [
                  new Paragraph({
                    spacing: { before: 0, after: 0 },
                    children: [run(v2, { bold: true, size: 18 })],
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    );
    children.push(new Paragraph({ spacing: { before: 0, after: 80 }, children: [] }));
  }

  /* ------------------------------- Synthèse -------------------------------- */
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 240, after: 120 },
      children: [run("Synthèse par statut", { bold: true, color: BRAND, size: 26 })],
    }),
  );
  const summaryRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      children: [
        cell("Statut", { header: true, width: 50 }),
        cell("Nombre", { header: true, width: 20 }),
        cell("Part", { header: true, width: 30 }),
      ],
    }),
  ];
  for (const line of summary) {
    const part = items.length > 0 ? `${Math.round((line.count / items.length) * 100)} %` : "—";
    summaryRows.push(
      new TableRow({
        children: [cell(line.status, { bold: true }), cell(String(line.count)), cell(part)],
      }),
    );
  }
  summaryRows.push(
    new TableRow({
      children: [
        cell("Total", { bold: true, fill: LIGHT }),
        cell(String(items.length), { bold: true, fill: LIGHT }),
        cell("100 %", { bold: true, fill: LIGHT }),
      ],
    }),
  );
  children.push(
    new Table({
      width: { size: 60, type: WidthType.PERCENTAGE },
      borders: tableBorders(),
      rows: summaryRows,
    }),
  );

  /* --------------------------- Tableau des leads --------------------------- */
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 300, after: 120 },
      children: [run("Liste des prospects", { bold: true, color: BRAND, size: 26 })],
    }),
  );

  const headers = ["Nom", "Secteur", "Ville", "Email", "Téléphone", "Source", "Note", "Statut"];
  const widths = [19, 11, 10, 19, 12, 10, 7, 12];
  const listRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      children: headers.map((h, i) => cell(h, { header: true, width: widths[i], size: 15 })),
    }),
  ];
  for (const item of items) {
    const p = item.prospect;
    const values = [
      p.name,
      displayValue(p.sector, "—"),
      displayValue(p.city, "—"),
      displayValue(p.email, "—"),
      displayValue(p.phone, "—"),
      displayValue(p.source, "—"),
      ratingLabel(p.rating),
      p.status,
    ];
    listRows.push(
      new TableRow({
        children: values.map((value, i) => cell(value, { bold: i === 0, width: widths[i], size: 16 })),
      }),
    );
  }
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: tableBorders(),
      rows: listRows,
    }),
  );

  /* ------------------------- Fiches détaillées ----------------------------- */
  if (details) {
    for (const item of items) {
      const p = item.prospect;
      children.push(new Paragraph({ children: [new PageBreak()] }));
      children.push(
        new Paragraph({
          spacing: { before: 0, after: 40 },
          children: [run("FICHE PROSPECT", { bold: true, color: MUTED, size: 15 })],
        }),
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 0, after: 60 },
          children: [run(p.name, { bold: true, color: INK, size: 32 })],
        }),
        new Paragraph({
          spacing: { before: 0, after: 180 },
          children: [
            run(
              [p.status, p.sector, p.city].filter((v) => v && v.trim()).join(" · "),
              { color: BRAND, bold: true, size: 19 },
            ),
          ],
        }),
      );

      const fields: [string, string][] = [
        ["Statut", p.status],
        ["Secteur", displayValue(p.sector)],
        ["Ville", displayValue(p.city)],
        ["Email", displayValue(p.email)],
        ["Téléphone", displayValue(p.phone)],
        ["Source", displayValue(p.source)],
        ["Description / activités (web)", displayValue(p.description)],
        ["Note", ratingLabel(p.rating)],
        ["Ajouté le", p.createdAt ? new Date(p.createdAt).toLocaleDateString("fr-FR") : "—"],
      ];
      const fieldRows: TableRow[] = fields.map(
        ([label, value]) =>
          new TableRow({
            children: [
              new TableCell({
                width: { size: 28, type: WidthType.PERCENTAGE },
                shading: { type: ShadingType.CLEAR, fill: LIGHT, color: "auto" },
                margins: { top: 70, bottom: 70, left: 100, right: 100 },
                children: [
                  new Paragraph({
                    spacing: { before: 0, after: 0 },
                    children: [run(label, { bold: true, color: MUTED, size: 16 })],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 72, type: WidthType.PERCENTAGE },
                margins: { top: 70, bottom: 70, left: 100, right: 100 },
                children: [
                  new Paragraph({
                    spacing: { before: 0, after: 0 },
                    children: [run(value, { size: 18 })],
                  }),
                ],
              }),
            ],
          }),
      );
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: tableBorders(),
          rows: fieldRows,
        }),
      );
      children.push(...draftBlock(item));
    }
  }

  const nowLabel = formatExportDateTime(generatedAt);
  const doc = new Document({
    creator: "AfriLead",
    title: details ? "Fiches prospects — AfriLead" : "Rapport de prospection — AfriLead",
    description: `Export généré par AfriLead le ${nowLabel}`,
    styles: {
      default: {
        document: {
          run: { font: "Calibri", size: 19, color: INK },
          paragraph: { spacing: { line: 276 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            margin: { top: 850, right: 850, bottom: 850, left: 850 },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { after: 0 },
                children: [run("AFRILEAD — PROSPECTION ASSISTÉE PAR IA", { bold: true, color: BRAND, size: 14 })],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0 },
                children: [
                  run(`Généré avec AfriLead le ${nowLabel}  ·  Page `, { color: MUTED, size: 14 }),
                  new TextRun({ children: [PageNumber.CURRENT], color: MUTED, size: 14, font: "Calibri" }),
                  run(" sur ", { color: MUTED, size: 14 }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], color: MUTED, size: 14, font: "Calibri" }),
                ],
              }),
            ],
          }),
        },
        children: children.length > 0 ? children : [new Paragraph({ children: [run("Aucun prospect à exporter.")] })],
      },
    ],
  });

  return Packer.toBuffer(doc);
}
