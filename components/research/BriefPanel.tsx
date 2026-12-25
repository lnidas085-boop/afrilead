"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ListChecks,
  Rocket,
  Save,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Alert, Badge, Spinner, cx } from "@/components/ui";
import { btnPrimary, btnSecondary, inputBase, labelBase, textareaBase } from "@/lib/ui";
import { RESEARCH_SOURCES, RESEARCH_SOURCE_LABELS } from "@/lib/types";
import type {
  ResearchBrief,
  ResearchReadiness,
  ResearchRunStatus,
  ResearchSource,
} from "@/lib/types";

function listToText(items: string[]): string {
  return items.join("\n");
}

function textToList(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 20);
}

function FieldLabel({
  htmlFor,
  icon: Icon,
  children,
  required,
}: {
  htmlFor: string;
  icon: LucideIcon;
  children: ReactNode;
  required?: boolean;
}) {
  return (
    <label htmlFor={htmlFor} className={labelBase}>
      <Icon className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
      {children}
      {required ? (
        <span className="text-rose-500" aria-hidden="true">
          *
        </span>
      ) : null}
    </label>
  );
}

export default function BriefPanel({
  brief,
  onChange,
  inputsDisabled,
  saving,
  dirty,
  saved,
  error,
  readiness,
  configured,
  maxResultsCap,
  status,
  onSave,
  onLaunch,
}: {
  brief: ResearchBrief;
  onChange: (brief: ResearchBrief) => void;
  inputsDisabled: boolean;
  saving: boolean;
  dirty: boolean;
  saved: boolean;
  error: string | null;
  readiness: ResearchReadiness;
  configured: boolean;
  maxResultsCap: number;
  status: ResearchRunStatus;
  onSave: () => void;
  onLaunch: () => void;
}) {
  const locked = inputsDisabled;
  const update = (patch: Partial<ResearchBrief>) => onChange({ ...brief, ...patch });

  const [maxText, setMaxText] = useState(String(brief.maxResultsPerSource));
  useEffect(() => {
    setMaxText(String(brief.maxResultsPerSource));
  }, [brief.maxResultsPerSource]);
  const clampMax = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return null;
    return Math.min(maxResultsCap, Math.max(1, Math.round(parsed)));
  };
  const commitMax = () => {
    const value = clampMax(maxText) ?? brief.maxResultsPerSource;
    if (value !== brief.maxResultsPerSource) update({ maxResultsPerSource: value });
    setMaxText(String(value));
  };

  const toggleSource = (source: ResearchSource) => {
    const has = brief.sources.includes(source);
    const sources = has ? brief.sources.filter((item) => item !== source) : [...brief.sources, source];
    update({ sources });
  };

  const canLaunch =
    readiness.ready &&
    configured &&
    !saving &&
    (status === "framing" || status === "ready" || status === "completed" || status === "failed");
  const launchLabel =
    status === "completed" || status === "failed" ? "Relancer la recherche" : "Lancer la recherche";

  return (
    <section
      className="flex min-w-0 flex-col rounded-2xl bg-white shadow-card ring-1 ring-slate-900/[0.06]"
      aria-labelledby="brief-title"
    >
      <div className="border-b border-slate-900/[0.06] px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
              <SlidersHorizontal className="h-[18px] w-[18px]" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 id="brief-title" className="text-base font-bold tracking-tight text-slate-900">
                Brief de recherche
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                Modifiable à la main — l&apos;agent et vous partagez le même brief.
              </p>
            </div>
          </div>
          {saved && !dirty ? (
            <Badge tone="emerald" icon={CheckCircle2}>
              Enregistré
            </Badge>
          ) : dirty ? (
            <Badge tone="amber" icon={AlertCircle}>
              Non enregistré
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="space-y-4 px-5 py-5">
        {locked ? (
          <Alert tone="info">
            {status === "running"
              ? "Recherche en cours : le brief est verrouillé jusqu'à la fin de la recherche."
              : "Cette recherche est terminée. Le brief est en lecture seule ; vous pouvez la relancer telle quelle ou créer une nouvelle recherche."}
          </Alert>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="research-sector" icon={Target} required>
              Secteur ou type d&apos;établissement
            </FieldLabel>
            <input
              id="research-sector"
              type="text"
              value={brief.sector}
              disabled={locked}
              maxLength={200}
              placeholder="ex. boulangeries artisanales"
              onChange={(event) => update({ sector: event.target.value })}
              className={inputBase}
            />
          </div>
          <div>
            <FieldLabel htmlFor="research-location" icon={Search} required>
              Zone géographique
            </FieldLabel>
            <input
              id="research-location"
              type="text"
              value={brief.location}
              disabled={locked}
              maxLength={150}
              placeholder="ex. Lyon, Rhône"
              onChange={(event) => update({ location: event.target.value })}
              className={inputBase}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="research-roles" icon={Users}>
              Fonctions à contacter
            </FieldLabel>
            <textarea
              id="research-roles"
              value={listToText(brief.targetRoles)}
              disabled={locked}
              rows={2}
              placeholder={"Une par ligne — ex. gérant, responsable marketing"}
              onChange={(event) => update({ targetRoles: textToList(event.target.value) })}
              className={cx(textareaBase, "min-h-[70px] text-[13px]")}
            />
          </div>
          <div>
            <FieldLabel htmlFor="research-keywords" icon={ListChecks}>
              Mots-clés additionnels
            </FieldLabel>
            <textarea
              id="research-keywords"
              value={listToText(brief.keywords)}
              disabled={locked}
              rows={2}
              placeholder={"Une par ligne — ex. bio, sans gluten"}
              onChange={(event) => update({ keywords: textToList(event.target.value) })}
              className={cx(textareaBase, "min-h-[70px] text-[13px]")}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="research-criteria" icon={CheckCircle2}>
              Critères de qualification
            </FieldLabel>
            <textarea
              id="research-criteria"
              value={listToText(brief.criteria)}
              disabled={locked}
              rows={3}
              placeholder={"Un critère par ligne"}
              onChange={(event) => update({ criteria: textToList(event.target.value) })}
              className={cx(textareaBase, "min-h-[88px] text-[13px]")}
            />
          </div>
          <div>
            <FieldLabel htmlFor="research-exclusions" icon={AlertCircle}>
              Exclusions
            </FieldLabel>
            <textarea
              id="research-exclusions"
              value={listToText(brief.exclusions)}
              disabled={locked}
              rows={3}
              placeholder={"Une exclusion par ligne — ex. franchisés, chaînes"}
              onChange={(event) => update({ exclusions: textToList(event.target.value) })}
              className={cx(textareaBase, "min-h-[88px] text-[13px]")}
            />
          </div>
        </div>

        <fieldset>
          <legend className={labelBase}>
            <ShieldCheck className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
            Sources interrogées via Apify
          </legend>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            {RESEARCH_SOURCES.map((source) => {
              const checked = brief.sources.includes(source);
              return (
                <label
                  key={source}
                  className={cx(
                    "flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-semibold ring-1 transition-colors",
                    checked
                      ? "bg-brand-50/70 text-brand-800 ring-brand-200"
                      : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50",
                    locked && "cursor-not-allowed opacity-60",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={locked}
                    onChange={() => toggleSource(source)}
                    className="h-4 w-4 rounded border-slate-300 text-brand-600 accent-brand-600 focus:ring-brand-500"
                  />
                  {RESEARCH_SOURCE_LABELS[source]}
                </label>
              );
            })}
          </div>
        </fieldset>

        <div>
          <FieldLabel htmlFor="research-max" icon={SlidersHorizontal}>
            Résultats maximum par source
          </FieldLabel>
          <div className="flex items-center gap-3">
            <input
              id="research-max"
              type="number"
              min={1}
              max={maxResultsCap}
              step={1}
              value={maxText}
              disabled={locked}
              onChange={(event) => {
                const raw = event.target.value;
                setMaxText(raw);
                const value = clampMax(raw);
                if (value !== null && value !== brief.maxResultsPerSource) {
                  update({ maxResultsPerSource: value });
                }
              }}
              onBlur={commitMax}
              className={cx(inputBase, "max-w-[120px]")}
            />
            <span className="text-xs leading-relaxed text-slate-500">
              1 à {maxResultsCap} par source. Chaque résultat peut consommer des crédits Apify.
            </span>
          </div>
        </div>

        {!readiness.ready ? (
          <Alert tone="warning" title="Brief incomplet">
            Il manque : {readiness.missing.join(", ")}.
          </Alert>
        ) : (
          <Alert tone="success" title="Brief prêt">
            L&apos;agent peut lancer la recherche sur {brief.sources.length} source
            {brief.sources.length > 1 ? "s" : ""} (jusqu&apos;à{" "}
            {brief.maxResultsPerSource * brief.sources.length} candidats bruts).
          </Alert>
        )}

        {error ? (
          <Alert tone="danger" title="Impossible d'enregistrer le brief">
            {error}
          </Alert>
        ) : null}

        <div className="flex flex-col gap-2.5 border-t border-slate-100 pt-4 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={onSave}
            disabled={locked || saving || !dirty}
            className={cx(btnSecondary, "sm:flex-1")}
          >
            {saving ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" aria-hidden="true" />}
            {saving ? "Enregistrement…" : "Enregistrer le brief"}
          </button>
          <button
            type="button"
            onClick={onLaunch}
            disabled={!canLaunch}
            className={cx(btnPrimary, "sm:flex-1")}
            title={
              !configured
                ? "Ajoutez APIFY_TOKEN dans .env.local pour lancer une recherche."
                : !readiness.ready
                  ? "Complétez le brief avant de lancer la recherche."
                  : undefined
            }
          >
            <Rocket className="h-4 w-4" aria-hidden="true" />
            {launchLabel}
          </button>
        </div>
        {!configured ? (
          <p className="text-xs leading-relaxed text-amber-700">
            Le lancement est bloqué tant que <code className="rounded bg-amber-50 px-1 py-0.5">APIFY_TOKEN</code>{" "}
            n&apos;est pas ajouté dans <code className="rounded bg-amber-50 px-1 py-0.5">.env.local</code>.
          </p>
        ) : null}
      </div>
    </section>
  );
}
