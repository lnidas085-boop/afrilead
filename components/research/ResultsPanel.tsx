"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Download,
  ExternalLink,
  Filter,
  Globe,
  Link2,
  LoaderCircle,
  Mail,
  MapPin,
  Phone,
  Search,
  Star,
  Users,
  XCircle,
} from "lucide-react";
import { Alert, Badge, EmptyState, SectionHeading, Spinner, cx } from "@/components/ui";
import { btnGhost, btnPrimary, btnSecondary, btnSmall, inputBase, selectBase } from "@/lib/ui";
import {
  RESEARCH_SOURCES,
  RESEARCH_SOURCE_LABELS,
  type ResearchCandidate,
  type ResearchCandidateLevel,
  type ResearchImportResponse,
  type ResearchRunDetail,
} from "@/lib/types";

const LEVEL_LABELS: Record<ResearchCandidateLevel, string> = {
  qualified: "Qualifié",
  review: "À vérifier",
  low: "Faible",
};

const LEVEL_TONES: Record<ResearchCandidateLevel, "emerald" | "amber" | "slate"> = {
  qualified: "emerald",
  review: "amber",
  low: "slate",
};

function formatCount(value: number | null): string {
  if (value === null) return "";
  return new Intl.NumberFormat("fr-FR").format(value);
}

function ContactLink({
  href,
  icon: Icon,
  label,
  title,
}: {
  href: string;
  icon: typeof Mail;
  label: string;
  title?: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={title ?? label}
      className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11.5px] font-medium text-slate-700 ring-1 ring-slate-200 transition-colors hover:bg-white hover:text-brand-700 hover:ring-brand-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
    >
      <Icon className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
      <span className="truncate">{label}</span>
    </a>
  );
}

function CandidateCard({
  candidate,
  checked,
  onToggle,
}: {
  candidate: ResearchCandidate;
  checked: boolean;
  onToggle: () => void;
}) {
  const locked = Boolean(candidate.existingProspectId || candidate.importedProspectId);
  const location = [candidate.sector, candidate.city, candidate.address].filter(Boolean).join(" · ");
  const stats: string[] = [];
  if (candidate.rating !== null) stats.push(`Note ${candidate.rating.toFixed(1)}/5`);
  if (candidate.reviewsCount !== null) stats.push(`${formatCount(candidate.reviewsCount)} avis`);
  if (candidate.followers !== null) stats.push(`${formatCount(candidate.followers)} abonnés`);
  const tel = candidate.phone.replace(/[^\d+]/g, "");
  const enrichment = candidate.enrichment;
  const emailVerified =
    enrichment?.emailStatus === "valid" || enrichment?.emailStatus === "role";
  const phoneVerified = enrichment?.phoneStatus === "valid";
  const siteActive = enrichment?.siteStatus === "active";
  const breakdown = candidate.scoreBreakdown;
  const criteria = breakdown?.criteria ?? [];

  return (
    <article
      className={cx(
        "rounded-2xl p-4 ring-1 transition-colors",
        checked ? "bg-brand-50/50 ring-brand-300" : "bg-white ring-slate-200/80 hover:ring-slate-300",
        locked && "bg-slate-50/70 ring-slate-200/70",
      )}
    >
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={checked}
          disabled={locked}
          onChange={onToggle}
          aria-label={`Sélectionner ${candidate.name}`}
          className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-brand-600 accent-brand-600 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="break-words text-sm font-bold leading-snug text-slate-900">
                {candidate.name}
              </h3>
              {location ? (
                <p className="mt-1 flex items-start gap-1.5 text-xs leading-relaxed text-slate-500">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                  <span className="break-words">{location}</span>
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <Badge tone={LEVEL_TONES[candidate.level]} icon={candidate.level === "qualified" ? CheckCircle2 : undefined}>
                {LEVEL_LABELS[candidate.level]} · {candidate.score}/100
              </Badge>
              <Badge tone={candidate.scoreBy === "ia" ? "violet" : "slate"}>
                {candidate.scoreBy === "ia" ? "Score enrichi + IA" : "Score enrichi"}
              </Badge>
              <Badge tone="sky">{RESEARCH_SOURCE_LABELS[candidate.source]}</Badge>
            </div>
          </div>

          {enrichment ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {emailVerified ? (
                <Badge tone="emerald">Email vérifié</Badge>
              ) : enrichment.emailStatus === "no_mx" ? (
                <Badge tone="amber">Email sans MX</Badge>
              ) : enrichment.emailStatus === "invalid" ? (
                <Badge tone="rose">Email invalide</Badge>
              ) : null}
              {phoneVerified ? (
                <Badge tone="emerald">Téléphone valide</Badge>
              ) : enrichment.phoneStatus === "invalid" ? (
                <Badge tone="amber">Téléphone à vérifier</Badge>
              ) : null}
              {siteActive ? (
                <Badge tone="emerald">Site actif</Badge>
              ) : enrichment.siteStatus === "unreachable" ? (
                <Badge tone="amber">Site inaccessible</Badge>
              ) : null}
            </div>
          ) : null}

          {candidate.importedProspectId ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge tone="emerald" icon={CheckCircle2}>
                Importé dans Prospects
              </Badge>
              <Link
                href="/prospects"
                className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-brand-700 hover:underline"
              >
                Voir les prospects
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            </div>
          ) : candidate.existingProspectId ? (
            <div className="mt-2">
              <Badge tone="amber" icon={XCircle}>
                Déjà présent dans Prospects — non réimportable
              </Badge>
            </div>
          ) : null}

          {candidate.email ||
          candidate.phone ||
          candidate.website ||
          candidate.facebook ||
          candidate.linkedin ||
          candidate.instagram ||
          candidate.sourceUrl ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {candidate.email ? (
                <ContactLink
                  href={`mailto:${candidate.email}`}
                  icon={Mail}
                  label={candidate.email}
                />
              ) : null}
              {candidate.phone ? (
                <ContactLink href={`tel:${tel}`} icon={Phone} label={candidate.phone} />
              ) : null}
              {candidate.website ? (
                <ContactLink href={candidate.website} icon={Globe} label="Site web" title={candidate.website} />
              ) : null}
              {candidate.facebook ? (
                <ContactLink href={candidate.facebook} icon={Link2} label="Facebook" title={candidate.facebook} />
              ) : null}
              {candidate.linkedin ? (
                <ContactLink href={candidate.linkedin} icon={Link2} label="LinkedIn" title={candidate.linkedin} />
              ) : null}
              {candidate.instagram ? (
                <ContactLink href={candidate.instagram} icon={Link2} label="Instagram" title={candidate.instagram} />
              ) : null}
              {candidate.sourceUrl ? (
                <ContactLink
                  href={candidate.sourceUrl}
                  icon={ExternalLink}
                  label="Voir la source"
                  title={candidate.sourceUrl}
                />
              ) : null}
            </div>
          ) : (
            <p className="mt-2 text-xs italic text-slate-400">
              Aucune coordonnée ni lien détecté dans les données publiques récupérées.
            </p>
          )}

          {stats.length > 0 ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-slate-500">
              {candidate.rating !== null ? (
                <span className="inline-flex items-center gap-1">
                  <Star className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                  {candidate.rating.toFixed(1)}/5
                </span>
              ) : null}
              {candidate.reviewsCount !== null ? (
                <span>{formatCount(candidate.reviewsCount)} avis</span>
              ) : null}
              {candidate.followers !== null ? (
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  {formatCount(candidate.followers)} abonnés
                </span>
              ) : null}
            </div>
          ) : null}

          {candidate.description ? (
            <p className="mt-2 line-clamp-3 whitespace-pre-line break-words text-xs leading-relaxed text-slate-600">
              {candidate.description}
            </p>
          ) : null}

          {criteria.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {criteria.map((criterion) => (
                <span
                  key={criterion.key}
                  title={criterion.detail}
                  className={cx(
                    "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-semibold ring-1",
                    criterion.score === 0
                      ? "bg-slate-50 text-slate-500 ring-slate-200"
                      : criterion.score / criterion.max >= 0.6
                        ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                        : "bg-amber-50 text-amber-700 ring-amber-200",
                  )}
                >
                  {criterion.label}
                  <span className="tabular-nums">
                    {criterion.score}/{criterion.max}
                  </span>
                </span>
              ))}
            </div>
          ) : null}

          <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-[11.5px] leading-relaxed text-slate-600 ring-1 ring-slate-100">
            <span className="font-semibold text-slate-700">Justification : </span>
            {candidate.scoreReason}
            {typeof breakdown?.aiAdjustment === "number" && breakdown.aiAdjustment !== 0 ? (
              <span className="mt-1 block text-[10.5px] font-semibold text-violet-700">
                Ajustement IA : {breakdown.aiAdjustment > 0 ? "+" : ""}
                {breakdown.aiAdjustment} point{Math.abs(breakdown.aiAdjustment) > 1 ? "s" : ""}
              </span>
            ) : null}
          </p>
        </div>
      </div>
    </article>
  );
}

export default function ResultsPanel({
  run,
  onImport,
}: {
  run: ResearchRunDetail;
  onImport: (candidateIds: number[]) => Promise<{
    ok: boolean;
    result?: ResearchImportResponse;
    error?: string;
  }>;
}) {
  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [levelFilter, setLevelFilter] = useState<string>("all");
  const [hideLocked, setHideLocked] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [limit, setLimit] = useState(60);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSummary, setImportSummary] = useState<ResearchImportResponse | null>(null);

  useEffect(() => {
    setSelected(new Set());
    setQuery("");
    setSourceFilter("all");
    setLevelFilter("all");
    setHideLocked(false);
    setLimit(60);
    setImportError(null);
    setImportSummary(null);
  }, [run.id]);

  useEffect(() => {
    const importable = new Set(
      run.candidates
        .filter((candidate) => !candidate.existingProspectId && !candidate.importedProspectId)
        .map((candidate) => candidate.id),
    );
    setSelected((previous) => {
      const next = new Set([...previous].filter((id) => importable.has(id)));
      return next.size === previous.size ? previous : next;
    });
  }, [run.candidates]);

  useEffect(() => {
    setLimit(60);
  }, [query, sourceFilter, levelFilter, hideLocked]);

  const visible = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return run.candidates.filter((candidate) => {
      if (sourceFilter !== "all" && candidate.source !== sourceFilter) return false;
      if (levelFilter !== "all" && candidate.level !== levelFilter) return false;
      if (hideLocked && (candidate.existingProspectId || candidate.importedProspectId)) return false;
      if (terms.length > 1 || (terms.length === 1 && terms[0])) {
        const haystack = [
          candidate.name,
          candidate.sector,
          candidate.city,
          candidate.address,
          candidate.email,
          candidate.phone,
          candidate.website,
          candidate.description,
          candidate.scoreReason,
        ]
          .join(" ")
          .toLowerCase();
        if (!terms.every((term) => haystack.includes(term))) return false;
      }
      return true;
    });
  }, [run.candidates, query, sourceFilter, levelFilter, hideLocked]);

  const importableVisible = useMemo(
    () => visible.filter((candidate) => !candidate.existingProspectId && !candidate.importedProspectId),
    [visible],
  );
  const allVisibleSelected =
    importableVisible.length > 0 && importableVisible.every((candidate) => selected.has(candidate.id));

  const toggleCandidate = (id: number) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllVisible = () => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (allVisibleSelected) {
        for (const candidate of importableVisible) next.delete(candidate.id);
      } else {
        for (const candidate of importableVisible) next.add(candidate.id);
      }
      return next;
    });
  };

  const shown = visible.slice(0, limit);
  const remaining = visible.length - shown.length;

  const handleImport = async () => {
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    setImporting(true);
    setImportError(null);
    setImportSummary(null);
    const outcome = await onImport(ids);
    if (outcome.ok && outcome.result) {
      setImportSummary(outcome.result);
      setSelected(new Set());
    } else {
      setImportError(outcome.error ?? "L'import des candidats a échoué.");
    }
    setImporting(false);
  };

  const availableSources = RESEARCH_SOURCES.filter((source) =>
    run.candidates.some((candidate) => candidate.source === source),
  );
  const qualifiedCount = run.candidates.filter((candidate) => candidate.level === "qualified").length;

  return (
    <section className="min-w-0 rounded-2xl bg-white shadow-card ring-1 ring-slate-900/[0.06]" aria-labelledby="results-title">
      <div className="border-b border-slate-900/[0.06] px-5 py-4 sm:px-6">
        <SectionHeading
          id="results-title"
          icon={Filter}
          title={`Candidats (${run.candidates.length})`}
          description={`${qualifiedCount} qualifié${qualifiedCount > 1 ? "s" : ""} · ${run.candidates.length - qualifiedCount} à vérifier ou faible${run.candidates.length - qualifiedCount > 1 ? "s" : ""}. Vérifiez puis sélectionnez manuellement avant import.`}
          action={
            run.qualification === "pending" ? (
              <Badge tone="brand" icon={LoaderCircle} className="[&>svg]:animate-spin">
                Enrichissement et qualification en cours…
              </Badge>
            ) : run.qualification === "done" ? (
              <Badge tone={run.qualificationBy === "ia" ? "violet" : "slate"}>
                {run.qualificationBy === "ia" ? "Enrichi + IA" : "Enrichi par règles"}
              </Badge>
            ) : null
          }
        />
      </div>

      <div className="space-y-4 px-5 py-4 sm:px-6">
        {run.qualificationNotice ? (
          <Alert tone="warning" title="Qualification">
            {run.qualificationNotice}
          </Alert>
        ) : null}

        {importSummary ? (
          <Alert
            tone={importSummary.imported > 0 ? "success" : "warning"}
            title={
              importSummary.imported > 0
                ? `${importSummary.imported} prospect${importSummary.imported > 1 ? "s" : ""} importé${importSummary.imported > 1 ? "s" : ""}`
                : "Aucun nouveau prospect importé"
            }
            action={
              importSummary.imported > 0 ? (
                <Link href="/prospects" className={cx(btnPrimary, btnSmall)}>
                  Voir les prospects
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              ) : undefined
            }
          >
            {importSummary.skipped > 0
              ? `${importSummary.skipped} candidat${importSummary.skipped > 1 ? "s" : ""} ignoré${importSummary.skipped > 1 ? "s" : ""} car déjà présent${importSummary.skipped > 1 ? "s" : ""} ou déjà importé${importSummary.skipped > 1 ? "s" : ""}.`
              : "Les candidats sélectionnés ont été ajoutés à vos prospects avec le statut « Nouveau »."}
          </Alert>
        ) : null}

        {importError ? (
          <Alert tone="danger" title="Import impossible">
            {importError}
          </Alert>
        ) : null}

        {run.candidates.length === 0 ? (
          <EmptyState
            icon={Search}
            title="Aucun candidat pour le moment"
            description="Les candidats apparaîtront ici dès qu'une source Apify aura terminé et renvoyé des résultats exploitables."
          />
        ) : (
          <>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Rechercher un nom, une ville, un email…"
                  aria-label="Filtrer les candidats"
                  className={cx(inputBase, "pl-9")}
                />
              </div>
              <select
                value={sourceFilter}
                onChange={(event) => setSourceFilter(event.target.value)}
                aria-label="Filtrer par source"
                className={selectBase}
              >
                <option value="all">Toutes les sources</option>
                {RESEARCH_SOURCES.map((source) => (
                  <option key={source} value={source} disabled={!availableSources.includes(source)}>
                    {RESEARCH_SOURCE_LABELS[source]}
                  </option>
                ))}
              </select>
              <select
                value={levelFilter}
                onChange={(event) => setLevelFilter(event.target.value)}
                aria-label="Filtrer par niveau"
                className={selectBase}
              >
                <option value="all">Tous les niveaux</option>
                <option value="qualified">Qualifiés</option>
                <option value="review">À vérifier</option>
                <option value="low">Faibles</option>
              </select>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">
                <input
                  type="checkbox"
                  checked={hideLocked}
                  onChange={(event) => setHideLocked(event.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600 accent-brand-600 focus:ring-brand-500"
                />
                Masquer les doublons
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-slate-50/80 px-3.5 py-3 ring-1 ring-slate-200/70">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    disabled={importableVisible.length === 0}
                    onChange={toggleAllVisible}
                    className="h-4 w-4 rounded border-slate-300 text-brand-600 accent-brand-600 focus:ring-brand-500 disabled:opacity-50"
                  />
                  Sélectionner les résultats filtrés ({importableVisible.length})
                </label>
                {selected.size > 0 ? (
                  <button
                    type="button"
                    onClick={() => setSelected(new Set())}
                    className={cx(btnGhost, "px-2.5 py-1.5 text-xs")}
                  >
                    Tout désélectionner
                  </button>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-600 tabular-nums">
                  {selected.size} sélectionné{selected.size > 1 ? "s" : ""}
                </span>
                <button
                  type="button"
                  onClick={handleImport}
                  disabled={selected.size === 0 || importing}
                  className={cx(btnPrimary, btnSmall)}
                >
                  {importing ? (
                    <Spinner className="h-3.5 w-3.5" />
                  ) : (
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {importing ? "Import en cours…" : `Importer la sélection${selected.size > 0 ? ` (${selected.size})` : ""}`}
                </button>
              </div>
            </div>

            <p className="text-xs text-slate-500">
              {visible.length} candidat{visible.length > 1 ? "s" : ""} affiché{visible.length > 1 ? "s" : ""} sur{" "}
              {run.candidates.length}. Les fiches marquées « Déjà présent » ou « Importé » ne peuvent pas être
              réimportées.
            </p>

            {visible.length === 0 ? (
              <EmptyState
                icon={Search}
                title="Aucun candidat ne correspond aux filtres"
                description="Modifiez la recherche ou les filtres pour afficher davantage de candidats."
              />
            ) : (
              <div className="space-y-2.5">
                {shown.map((candidate) => (
                  <CandidateCard
                    key={candidate.id}
                    candidate={candidate}
                    checked={selected.has(candidate.id)}
                    onToggle={() => toggleCandidate(candidate.id)}
                  />
                ))}
              </div>
            )}

            {remaining > 0 ? (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setLimit((current) => current + 60)}
                  className={btnSecondary}
                >
                  Afficher plus de candidats ({remaining} restant{remaining > 1 ? "s" : ""})
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
