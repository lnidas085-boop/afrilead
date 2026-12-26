import type { ReactNode } from "react";
import { ExternalLink, type LucideIcon } from "lucide-react";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  Badge as UiBadge,
  cx,
  Spinner as UiSpinner,
  type BadgeTone as UiBadgeTone,
} from "@/components/ui";

/** Identifiant de la section d'analyse PDF, utilisé pour le défilement depuis une carte d'avis. */
export const PREPARATION_ID = "preparation-pdf";

/** Champs communs à un avis BOAMP et à une extraction de PDF. */
export type ExtractedFields = {
  objet: string | null;
  organisme: string | null;
  dateLimite: string | null;
  budget: string | null;
  piecesDemandees: string[] | null;
  caution: string | null;
  prixDossier: string | null;
  lienOriginal: string | null;
};

/** Tons du design system + l'alias historique « blue » (conservé pour les catégories de checklist). */
export type BadgeTone = UiBadgeTone | "blue";

const TONE_ALIASES: Partial<Record<BadgeTone, UiBadgeTone>> = {
  blue: "brand",
};

/** Badge local : délègue au composant du design system pour rester cohérent avec le reste de l'app. */
export function Badge({
  children,
  tone = "slate",
  icon,
  className = "",
}: {
  children: ReactNode;
  tone?: BadgeTone;
  icon?: LucideIcon;
  className?: string;
}) {
  const resolved: UiBadgeTone = TONE_ALIASES[tone] ?? (tone as UiBadgeTone);
  return (
    <UiBadge tone={resolved} icon={icon} className={className}>
      {children}
    </UiBadge>
  );
}

export function Spinner({ className = "h-5 w-5" }: { className?: string }) {
  return <UiSpinner className={className} />;
}

/** Valeur absente : jamais inventée, toujours « Non trouvé ». */
export function NotFound() {
  return <span className="italic text-slate-500">Non trouvé</span>;
}

/**
 * Formate une date limite : date ISO 8601 → français (« 28 déc. 2026 à 10:00 »),
 * sinon le texte brut de l'avis est renvoyé tel quel.
 */
export function formatDeadline(value: string | null): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const formatted = formatDate(raw);
    if (formatted) return formatted;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    const formatted = formatDateTime(raw);
    if (formatted) return formatted;
  }
  return raw;
}

/** Formate une date de parution si elle est ISO, sinon renvoie le texte brut. */
export function formatLooseDate(value: string | null): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    const formatted = formatDate(raw);
    if (formatted) return formatted;
  }
  return raw;
}

export function InfoCell({
  label,
  children,
  className = "",
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("min-w-0", className)}>
      <dt className="text-[10.5px] font-bold uppercase leading-none tracking-[0.14em] text-slate-500">
        {label}
      </dt>
      <dd className="mt-1.5 break-words text-[13.5px] leading-relaxed text-slate-800">{children}</dd>
    </div>
  );
}

function TextValue({ value }: { value: string | null }) {
  const text = value?.trim();
  if (!text) return <NotFound />;
  return <>{text}</>;
}

/** Cellules larges (objet, organisme, pièces) : pleine largeur dès que la grille passe sur 2 colonnes. */
const WIDE_CELL = "@md:col-span-2";

/**
 * Grille des 8 informations demandées, partagée entre les avis et les PDF.
 * Les colonnes s'adaptent à la LARGEUR DU CONTENEUR (container query) : une seule
 * colonne dans la barre latérale de préparation, deux dans les cartes d'avis.
 */
export function ExtractionGrid({
  data,
  className = "",
}: {
  data: ExtractedFields;
  className?: string;
}) {
  const deadline = formatDeadline(data.dateLimite);
  const lien = data.lienOriginal?.trim();
  const pieces = data.piecesDemandees?.filter((piece) => piece.trim().length > 0) ?? [];

  return (
    <dl className={cx("@container grid grid-cols-1 gap-x-6 gap-y-5 @md:grid-cols-2", className)}>
      <InfoCell label="Objet" className={WIDE_CELL}>
        <TextValue value={data.objet} />
      </InfoCell>
      <InfoCell label="Organisme" className={WIDE_CELL}>
        <TextValue value={data.organisme} />
      </InfoCell>
      <InfoCell label="Date limite">
        {deadline ? <span className="tabular-nums">{deadline}</span> : <NotFound />}
      </InfoCell>
      <InfoCell label="Budget">
        <TextValue value={data.budget} />
      </InfoCell>
      <InfoCell label="Pièces demandées" className={WIDE_CELL}>
        {pieces.length > 0 ? (
          <ul className="list-disc space-y-1 pl-4 marker:text-slate-400">
            {pieces.map((piece, index) => (
              <li key={index}>{piece}</li>
            ))}
          </ul>
        ) : (
          <NotFound />
        )}
      </InfoCell>
      <InfoCell label="Caution">
        <TextValue value={data.caution} />
      </InfoCell>
      <InfoCell label="Prix du dossier">
        <TextValue value={data.prixDossier} />
      </InfoCell>
      <InfoCell label="Lien original">
        {lien ? (
          <a
            href={lien}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded font-semibold text-brand-700 underline-offset-4 transition hover:text-brand-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
          >
            Voir l&apos;avis original
            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="sr-only"> (nouvelle fenêtre)</span>
          </a>
        ) : (
          <NotFound />
        )}
      </InfoCell>
    </dl>
  );
}

/** Récupère le message d'erreur français renvoyé par l'API, sinon le message de repli. */
export function errorMessage(data: unknown, fallback: string): string {
  if (data && typeof data === "object" && "error" in data) {
    const value = (data as { error?: unknown }).error;
    if (typeof value === "string" && value.trim()) return value;
  }
  return fallback;
}

/** Fait défiler jusqu'à la section « Préparer un dossier ». */
export function scrollToPreparation() {
  const target = document.getElementById(PREPARATION_ID);
  if (!target) return;
  target.scrollIntoView({ behavior: "smooth", block: "start" });
  target.focus({ preventScroll: true });
}
