"use client";

import {
  Building2,
  CalendarClock,
  CalendarDays,
  Database,
  ExternalLink,
  Hash,
  Layers,
  MapPin,
  Sparkles,
  Tag,
} from "lucide-react";
import type { TenderNotice } from "@/lib/tenders/types";
import { btnPrimary, btnSecondary, btnSmall, cardBase } from "@/lib/ui";
import { cx } from "@/components/ui";
import {
  Badge,
  ExtractionGrid,
  formatDeadline,
  formatLooseDate,
  NotFound,
  scrollToPreparation,
} from "./shared";

function contextLocation(notice: TenderNotice): string | null {
  const parts = [notice.ville?.trim(), notice.departement?.trim()].filter(
    (part): part is string => Boolean(part && part.length > 0),
  );
  return parts.length > 0 ? parts.join(" — ") : null;
}

export default function TenderCard({ notice }: { notice: TenderNotice }) {
  const location = contextLocation(notice);
  const parution = formatLooseDate(notice.dateParution);
  const deadline = formatDeadline(notice.dateLimite);
  const objet = notice.objet?.trim();
  const organisme = notice.organisme?.trim();
  const lien = notice.lienOriginal?.trim();

  return (
    <article
      className={cx(
        cardBase,
        "@container group relative overflow-hidden transition-shadow duration-300 hover:shadow-lift print:break-inside-avoid",
      )}
    >
      {/* Liseré de marque, révélé au survol */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-brand-500 via-violet-500 to-fuchsia-500 opacity-50 transition-opacity duration-300 group-hover:opacity-100"
      />

      <div className="p-5 sm:p-6">
        {/* En-tête : objet + organisme à gauche, date limite mise en avant à droite */}
        <div className="flex flex-col gap-4 @lg:flex-row @lg:items-start @lg:justify-between @lg:gap-6">
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-[15px] font-bold leading-snug tracking-tight text-slate-900 sm:text-base">
              {objet ? objet : <NotFound />}
            </h3>
            <p className="mt-1.5 flex items-start gap-1.5 text-[13px] leading-relaxed text-slate-600">
              <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span className="min-w-0">
                <span className="font-medium text-slate-500">Organisme : </span>
                {organisme ? organisme : <NotFound />}
              </span>
            </p>
          </div>

          <div className="shrink-0 rounded-xl bg-gradient-to-br from-amber-50 to-orange-50/70 px-3.5 py-3 ring-1 ring-inset ring-amber-200/90 @lg:w-60">
            <p className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase leading-none tracking-[0.14em] text-amber-700">
              <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Date limite
            </p>
            <p className="mt-1.5 font-display text-[13.5px] font-bold leading-snug tracking-tight text-amber-950">
              {deadline ? <span className="tabular-nums">{deadline}</span> : <NotFound />}
            </p>
          </div>
        </div>

        {/* Badges de contexte */}
        <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
          {notice.typeMarche?.trim() ? (
            <Badge tone="brand" icon={Tag}>
              {notice.typeMarche}
            </Badge>
          ) : null}
          {notice.procedure?.trim() ? (
            <Badge tone="violet" icon={Layers}>
              {notice.procedure}
            </Badge>
          ) : null}
          {notice.familleLibelle?.trim() ? (
            <Badge tone="fuchsia" icon={Hash}>
              {notice.familleLibelle}
            </Badge>
          ) : null}
          {location ? (
            <Badge tone="emerald" icon={MapPin}>
              {location}
            </Badge>
          ) : null}
          {parution ? (
            <Badge tone="slate" icon={CalendarDays}>
              Paru le {parution}
            </Badge>
          ) : null}
          <Badge tone="ink" icon={Database}>
            {notice.source === "WORLD_BANK"
              ? "Banque mondiale"
              : notice.source === "J360"
                ? "J360"
                : notice.source === "FACEBOOK"
                  ? "Facebook public"
                  : notice.source === "LINKEDIN"
                    ? "LinkedIn public"
                    : "BOAMP"}
          </Badge>
          {notice.source === "FACEBOOK" || notice.source === "LINKEDIN" ? (
            <Badge tone="amber">
              Publication sociale non officielle
            </Badge>
          ) : null}
        </div>

        {/* Fiche détaillée : les 8 informations demandées */}
        <div className="mt-4 border-t border-slate-100 pt-4">
          <p className="mb-3 text-[10.5px] font-bold uppercase tracking-[0.14em] text-slate-400">
            Fiche de l&apos;avis
          </p>
          <ExtractionGrid data={notice} />
        </div>

        {/* Actions + numéro d'avis */}
        <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <span
            className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-slate-400"
            title={notice.id}
          >
            <Hash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">Avis n° {notice.id || <NotFound />}</span>
          </span>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {lien ? (
              <a
                href={lien}
                target="_blank"
                rel="noopener noreferrer"
                className={cx(btnSecondary, btnSmall, "justify-center")}
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Voir l&apos;avis original
                <span className="sr-only"> (nouvelle fenêtre)</span>
              </a>
            ) : null}
            <button
              type="button"
              onClick={scrollToPreparation}
              className={cx(btnPrimary, btnSmall, "justify-center")}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Analyser le PDF de ce dossier
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
