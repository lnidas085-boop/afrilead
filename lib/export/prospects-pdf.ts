import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import {
  DRAFT_SOURCE_LABELS,
  brandName,
  displayValue,
  formatExportDateTime,
  ratingLabel,
  statusSummary,
  type ExportPayload,
} from "./prospects";

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 40;
const CONTENT_W = PAGE_W - MARGIN * 2;
const BOTTOM_LIMIT = MARGIN + 26;

const COLOR_BRAND: RGB = rgb(0.31, 0.275, 0.898);
const COLOR_INK: RGB = rgb(0.059, 0.09, 0.165);
const COLOR_MUTED: RGB = rgb(0.32, 0.38, 0.46);
const COLOR_LIGHT: RGB = rgb(0.933, 0.949, 1);
const COLOR_BORDER: RGB = rgb(0.84, 0.86, 0.91);
const COLOR_WHITE: RGB = rgb(1, 1, 1);

/** Remplace les caractères non supportés par les polices standard PDF (WinAnsi). */
function clean(text: string): string {
  return text
    .replace(/\u00A0|\u202F|\t/g, " ")
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u2022/g, "-")
    .replace(/\r\n|\r/g, "\n")
    .replace(/[^\u0000-\u00FF\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u0192\u02C6\u02DC\u2020-\u2022\u2026\u2030\u2039\u203A\u20AC\u2122]/g, "");
}

type TextOpts = {
  size?: number;
  bold?: boolean;
  color?: RGB;
  lineHeight?: number;
  after?: number;
  align?: "left" | "right" | "center";
};

class PdfBuilder {
  private readonly doc: PDFDocument;
  private readonly regular: PDFFont;
  private readonly bold: PDFFont;
  private page!: PDFPage;
  private y = 0;
  private readonly pages: PDFPage[] = [];

  constructor(doc: PDFDocument, regular: PDFFont, bold: PDFFont) {
    this.doc = doc;
    this.regular = regular;
    this.bold = bold;
    this.addPage();
  }

  get contentWidth(): number {
    return CONTENT_W;
  }

  private addPage(): void {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.pages.push(this.page);
    this.y = PAGE_H - MARGIN;
  }

  private font(bold: boolean): PDFFont {
    return bold ? this.bold : this.regular;
  }

  widthOf(text: string, size: number, bold = false): number {
    return this.font(bold).widthOfTextAtSize(clean(text), size);
  }

  /** Retourne à la ligne suivante si la hauteur demandée dépasse la page. */
  ensure(height: number): void {
    if (this.y - height < BOTTOM_LIMIT) this.addPage();
  }

  newPage(): void {
    this.addPage();
  }

  space(height: number): void {
    this.y -= height;
  }

  /** Découpe un texte en lignes tenant dans maxWidth (gère les mots très longs). */
  wrap(text: string, maxWidth: number, size: number, bold = false): string[] {
    const font = this.font(bold);
    const out: string[] = [];
    const paragraphs = clean(text).split("\n");
    for (const paragraph of paragraphs) {
      if (paragraph.trim() === "") {
        out.push("");
        continue;
      }
      const words = paragraph.split(/ +/).filter(Boolean);
      let current = "";
      const pushLongWord = (word: string) => {
        let chunk = "";
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth && chunk) {
            out.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        let rest = chunk;
        while (rest && font.widthOfTextAtSize(rest, size) > maxWidth) {
          let cut = rest.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth) cut -= 1;
          out.push(rest.slice(0, cut));
          rest = rest.slice(cut);
        }
        return rest;
      };
      for (const word of words) {
        const candidate = current ? `${current} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
          current = candidate;
        } else {
          if (current) out.push(current);
          if (font.widthOfTextAtSize(word, size) > maxWidth) {
            current = pushLongWord(word);
          } else {
            current = word;
          }
        }
      }
      const tail = current;
      if (tail || words.length === 0) out.push(tail);
    }
    return out;
  }

  text(text: string, opts: TextOpts = {}): void {
    const size = opts.size ?? 9;
    const bold = opts.bold === true;
    const lineHeight = opts.lineHeight ?? size * 1.4;
    const lines = clean(text).split("\n");
    this.ensure(lines.length * lineHeight);
    const font = this.font(bold);
    for (const line of lines) {
      const width = font.widthOfTextAtSize(line, size);
      let x = MARGIN;
      if (opts.align === "right") x = PAGE_W - MARGIN - width;
      else if (opts.align === "center") x = (PAGE_W - width) / 2;
      this.page.drawText(line, {
        x,
        y: this.y - size,
        size,
        font,
        color: opts.color ?? COLOR_INK,
      });
      this.y -= lineHeight;
    }
    if (opts.after) this.y -= opts.after;
  }

  /** Texte avec retour à la ligne automatique. Retourne la hauteur consommée. */
  paragraph(text: string, opts: TextOpts & { x?: number; maxWidth?: number } = {}): void {
    const size = opts.size ?? 9;
    const bold = opts.bold === true;
    const lineHeight = opts.lineHeight ?? size * 1.42;
    const x = opts.x ?? MARGIN;
    const maxWidth = opts.maxWidth ?? CONTENT_W;
    const lines = this.wrap(text, maxWidth, size, bold);
    const font = this.font(bold);
    for (const line of lines) {
      if (this.y - lineHeight < BOTTOM_LIMIT) {
        this.addPage();
        if (opts.x) this.space(0);
      }
      this.page.drawText(line, {
        x,
        y: this.y - size,
        size,
        font,
        color: opts.color ?? COLOR_INK,
      });
      this.y -= lineHeight;
    }
    if (opts.after) this.y -= opts.after;
  }

  rule(color: RGB = COLOR_BRAND, thickness = 1.5): void {
    this.ensure(thickness + 4);
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: PAGE_W - MARGIN, y: this.y },
      thickness,
      color,
    });
    this.y -= thickness;
  }

  fillRect(x: number, yTop: number, w: number, h: number, color: RGB): void {
    this.page.drawRectangle({
      x,
      y: yTop - h,
      width: w,
      height: h,
      color,
    });
  }

  get remaining(): number {
    return this.y - BOTTOM_LIMIT;
  }

  get currentY(): number {
    return this.y;
  }

  set currentY(value: number) {
    this.y = value;
  }

  finishFooters(label: string): void {
    const total = this.pages.length;
    this.pages.forEach((page, index) => {
      const text = clean(`Genere avec AfriLead le ${label}`);
      page.drawText(label.length ? `Genere avec AfriLead le ${label}` : "", {
        x: MARGIN,
        y: MARGIN - 12,
        size: 7.2,
        font: this.regular,
        color: COLOR_MUTED,
      });
      const pageText = `Page ${index + 1} / ${total}`;
      const w = this.regular.widthOfTextAtSize(pageText, 7.2);
      page.drawText(pageText, {
        x: PAGE_W - MARGIN - w,
        y: MARGIN - 12,
        size: 7.2,
        font: this.regular,
        color: COLOR_MUTED,
      });
      page.drawLine({
        start: { x: MARGIN, y: MARGIN + 2 },
        end: { x: PAGE_W - MARGIN, y: MARGIN + 2 },
        thickness: 0.5,
        color: COLOR_BORDER,
      });
      if (!text) return;
    });
  }
}

function drawKeyValue(builder: PdfBuilder, rows: [string, string][]): void {
  const labelW = 120;
  const valueW = CONTENT_W - labelW - 16;
  for (const [label, value] of rows) {
    const valueLines = builder.wrap(value, valueW, 9, false);
    const rowH = Math.max(16, valueLines.length * 12.4 + 5);
    builder.ensure(rowH);
    const top = builder.currentY;
    builder.fillRect(MARGIN, top, labelW, rowH, COLOR_LIGHT);
    builder.fillRect(MARGIN + labelW, top, 0.5, rowH, COLOR_BORDER);
    builder.fillRect(MARGIN + CONTENT_W - 0.5, top, 0.5, rowH, COLOR_BORDER);
    builder.fillRect(MARGIN, top - rowH + 0.5, CONTENT_W, 0.5, COLOR_BORDER);
    builder.currentY = top - 11;
    builder.paragraph(label, { x: MARGIN + 6, maxWidth: labelW - 12, size: 8.2, bold: true, color: COLOR_MUTED, lineHeight: 11 });
    builder.currentY = top - 11;
    for (const line of valueLines) {
      builder.paragraph(line || " ", { x: MARGIN + labelW + 8, maxWidth: valueW, size: 9, lineHeight: 12.4 });
    }
    builder.currentY = Math.min(top - rowH, top - 11 - valueLines.length * 12.4 - 4);
    builder.space(4);
  }
}

function drawListTable(builder: PdfBuilder, items: ExportPayload["items"]): void {
  const headers = ["Nom", "Secteur", "Ville", "Email", "Téléphone", "Source", "Note", "Statut"];
  const ratios = [0.19, 0.11, 0.1, 0.19, 0.12, 0.1, 0.07, 0.12];
  const widths = ratios.map((r) => r * CONTENT_W);
  const xs: number[] = [];
  widths.reduce((acc, w, i) => {
    xs[i] = acc;
    return acc + w;
  }, MARGIN);

  const drawHeader = () => {
    const h = 18;
    builder.ensure(h + 14);
    builder.fillRect(MARGIN, builder.currentY, CONTENT_W, h, COLOR_BRAND);
    builder.currentY -= 12.5;
    let x = MARGIN;
    headers.forEach((header, i) => {
      builder.paragraph(header, { x: x + 3, maxWidth: widths[i] - 6, size: 7.2, bold: true, color: COLOR_WHITE, lineHeight: 9 });
      x += widths[i];
    });
    builder.currentY = builder.currentY;
    builder.space(1.5);
  };

  drawHeader();
  for (const item of items) {
    const p = item.prospect;
    const values = [
      p.name,
      displayValue(p.sector, "-"),
      displayValue(p.city, "-"),
      displayValue(p.email, "-"),
      displayValue(p.phone, "-"),
      displayValue(p.source, "-"),
      ratingLabel(p.rating),
      p.status,
    ];
    const cellPadding = 3;
    const wrapped = values.map((value, i) => builder.wrap(value, widths[i] - cellPadding * 2, 7.4, i === 0));
    const lineH = 9.4;
    const rowH = Math.max(...wrapped.map((lines) => lines.length)) * lineH + 6;
    if (builder.remaining < rowH + 4) {
      builder.newPage();
      drawHeader();
    }
    const top = builder.currentY;
    let x = MARGIN;
    wrapped.forEach((lines, i) => {
      builder.currentY = top - 3;
      lines.forEach((line) => {
        builder.paragraph(line || " ", {
          x: x + cellPadding,
          maxWidth: widths[i] - cellPadding * 2,
          size: 7.4,
          bold: i === 0,
          lineHeight: lineH,
          color: COLOR_INK,
        });
      });
      x += widths[i];
    });
    const nextTop = top - rowH;
    builder.fillRect(MARGIN, nextTop, CONTENT_W, 0.4, COLOR_BORDER);
    builder.currentY = nextTop;
  }
}

function drawSummaryTable(builder: PdfBuilder, payload: ExportPayload): void {
  const summary = statusSummary(payload.items);
  const rows: [string, string, string][] = summary.map((line) => [
    line.status,
    String(line.count),
    payload.items.length > 0 ? `${Math.round((line.count / payload.items.length) * 100)} %` : "-",
  ]);
  rows.push(["Total", String(payload.items.length), payload.items.length > 0 ? "100 %" : "-"]);

  const colWidths = [220, 90, 90];
  const rowH = 17;
  for (let index = 0; index < rows.length; index += 1) {
    builder.ensure(rowH + 2);
    const isHeader = false;
    const isTotal = index === rows.length - 1;
    const top = builder.currentY;
    if (isTotal) builder.fillRect(MARGIN, top, colWidths[0] + colWidths[1] + colWidths[2], rowH, COLOR_LIGHT);
    let x = MARGIN;
    rows[index].forEach((value, col) => {
      builder.currentY = top - 12;
      builder.paragraph(value, {
        x: x + 5,
        maxWidth: colWidths[col] - 10,
        size: 8.4,
        bold: col === 0 || isTotal,
        lineHeight: 10,
        color: isHeader ? COLOR_WHITE : COLOR_INK,
      });
      builder.fillRect(x, top, 0.5, rowH, COLOR_BORDER);
      x += colWidths[col];
    });
    builder.fillRect(MARGIN, top - rowH, colWidths[0] + colWidths[1] + colWidths[2], 0.5, COLOR_BORDER);
    builder.fillRect(MARGIN + colWidths[0] + colWidths[1] + colWidths[2], top, 0.5, rowH, COLOR_BORDER);
    builder.currentY = top - rowH;
  }
}

function drawDraft(builder: PdfBuilder, item: ExportPayload["items"][number]): void {
  const draft = item.draft;
  if (!draft) return;
  builder.space(10);
  builder.paragraph("Message prepare pour ce prospect", { size: 11, bold: true, color: COLOR_BRAND, after: 2 });
  builder.paragraph(`Source : ${DRAFT_SOURCE_LABELS[draft.generatedBy]}`, { size: 8, color: COLOR_MUTED, after: 4 });
  if (draft.subject.trim()) {
    builder.paragraph("Objet de l'email", { size: 8, bold: true, color: COLOR_MUTED, after: 1 });
    builder.paragraph(draft.subject, { size: 10, bold: true, after: 5 });
  }
  if (draft.emailBody.trim()) {
    builder.paragraph("Email", { size: 8, bold: true, color: COLOR_MUTED, after: 1 });
    for (const line of draft.emailBody.split(/\r?\n/)) {
      builder.paragraph(line || " ", { size: 9, after: 1, lineHeight: 12.6 });
    }
    builder.space(4);
  }
  if (draft.whatsappMessage.trim()) {
    builder.paragraph("Message WhatsApp", { size: 8, bold: true, color: COLOR_MUTED, after: 1 });
    builder.paragraph(draft.whatsappMessage, { size: 9, lineHeight: 12.6, after: 4 });
  }
}

export async function buildProspectsPdf(payload: ExportPayload): Promise<Uint8Array> {
  const { profile, items, details, generatedAt } = payload;
  const doc = await PDFDocument.create();
  doc.setTitle(details ? "Fiches prospects - AfriLead" : "Rapport de prospection - AfriLead");
  doc.setAuthor(brandName(profile));
  doc.setCreator("AfriLead");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const builder = new PdfBuilder(doc, regular, bold);
  const labelDate = formatExportDateTime(generatedAt);

  builder.text("AFRILEAD", { size: 26, bold: true, color: COLOR_BRAND, lineHeight: 30 });
  builder.text(details ? "Fiches prospects détaillées" : "Rapport de prospection", {
    size: 19,
    bold: true,
    lineHeight: 24,
    after: 2,
  });
  builder.text(
    `Édité par ${brandName(profile)}${profile.activity.trim() ? ` - ${profile.activity.trim()}` : ""}`,
    { size: 9.5, color: COLOR_MUTED, after: 4 },
  );
  builder.text(`Date d'export : ${labelDate}  ·  ${items.length} prospect${items.length > 1 ? "s" : ""}`, {
    size: 9,
    color: COLOR_MUTED,
    after: 8,
  });
  builder.rule(COLOR_BRAND, 1.5);
  builder.space(14);

  builder.text("Synthèse par statut", { size: 13, bold: true, color: COLOR_BRAND, lineHeight: 18, after: 4 });
  drawSummaryTable(builder, payload);
  builder.space(16);

  builder.text("Liste des prospects", { size: 13, bold: true, color: COLOR_BRAND, lineHeight: 18, after: 5 });
  drawListTable(builder, items);

  if (details) {
    for (const item of items) {
      const p = item.prospect;
      builder.newPage();
      builder.text("FICHE PROSPECT", { size: 8, bold: true, color: COLOR_MUTED, lineHeight: 11, after: 1 });
      builder.paragraph(p.name, { size: 20, bold: true, lineHeight: 24, after: 2 });
      builder.paragraph(
        [p.status, p.sector, p.city].filter((v) => v && v.trim()).join(" · "),
        { size: 9.5, bold: true, color: COLOR_BRAND, lineHeight: 13, after: 8 },
      );
      drawKeyValue(builder, [
        ["Statut", p.status],
        ["Secteur", displayValue(p.sector)],
        ["Ville", displayValue(p.city)],
        ["Email", displayValue(p.email)],
        ["Téléphone", displayValue(p.phone)],
        ["Source", displayValue(p.source)],
        ["Description / activités (web)", displayValue(p.description)],
        ["Note", ratingLabel(p.rating)],
        ["Ajouté le", p.createdAt ? new Date(p.createdAt).toLocaleDateString("fr-FR") : "-"],
      ]);
      drawDraft(builder, item);
    }
  } else {
    builder.space(14);
    builder.paragraph(
      "Astuce : choisissez l'option « Fiches + brouillons » pour obtenir une page détaillée par prospect avec l'email et le message WhatsApp préparés.",
      { size: 8, color: COLOR_MUTED },
    );
  }

  builder.finishFooters(labelDate);
  return doc.save();
}
