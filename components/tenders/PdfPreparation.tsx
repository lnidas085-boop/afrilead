"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import {
  CalendarClock,
  Check,
  ClipboardCopy,
  FileCheck2,
  FileText,
  Printer,
  ScanText,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  UploadCloud,
} from "lucide-react";
import { Alert, cx } from "@/components/ui";
import { btnGhost, btnPrimary, btnSecondary, btnSmall, cardBase } from "@/lib/ui";
import type { ChecklistCategory, ChecklistItem, PdfAnalysis } from "@/lib/tenders/types";
import {
  Badge,
  ExtractionGrid,
  errorMessage,
  PREPARATION_ID,
  Spinner,
  type BadgeTone,
} from "./shared";

const MAX_BYTES = 15 * 1024 * 1024;

const CATEGORY_TONES: Record<ChecklistCategory, BadgeTone> = {
  Administratif: "blue",
  Technique: "violet",
  Financier: "emerald",
  "Délais": "amber",
  Visite: "sky",
  Remise: "slate",
  Autre: "slate",
};

function isPdf(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

function validateFile(file: File): string | null {
  if (!isPdf(file)) return "Seuls les fichiers PDF sont acceptés.";
  if (file.size === 0) return "Ce fichier semble vide. Choisissez un autre PDF.";
  if (file.size > MAX_BYTES) return "Ce fichier dépasse 15 Mo. Choisissez un PDF plus léger.";
  return null;
}

function modeBadge(mode: PdfAnalysis["mode"]) {
  if (mode === "ia") {
    return (
      <Badge tone="violet" icon={Sparkles}>
        Analyse par IA
      </Badge>
    );
  }
  return (
    <Badge tone="amber" icon={ScanText}>
      Extraction automatique par mots-clés — sans IA
    </Badge>
  );
}

export default function PdfPreparation() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const copiedTimer = useRef<number | null>(null);
  const [analysis, setAnalysis] = useState<PdfAnalysis | null>(null);
  const [pendingName, setPendingName] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    };
  }, []);

  function resetFileInput() {
    if (inputRef.current) inputRef.current.value = "";
  }

  function openPicker() {
    setError("");
    resetFileInput();
    inputRef.current?.click();
  }

  async function analyze(file: File) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setAnalyzing(true);
    setError("");
    setAnalysis(null);
    setChecked({});
    setCopied(false);
    setPendingName(file.name);

    const body = new FormData();
    body.append("file", file);

    try {
      const res = await fetch("/api/tenders/pdf", {
        method: "POST",
        body,
        signal: controller.signal,
      });
      const data: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          errorMessage(data, "L'analyse du PDF a échoué. Réessayez avec un autre fichier."),
        );
      }
      const parsed = data as PdfAnalysis;
      setAnalysis(parsed);
      setChecked(
        Object.fromEntries(parsed.checklist.map((item) => [item.id, item.fait] as const)),
      );
      setPendingName(parsed.fileName || file.name);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(
        err instanceof Error ? err.message : "L'analyse du PDF a échoué. Réessayez.",
      );
      setPendingName("");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setAnalyzing(false);
        resetFileInput();
      }
    }
  }

  function handleFile(file: File) {
    const problem = validateFile(file);
    if (problem) {
      setError(problem);
      setAnalysis(null);
      setPendingName("");
      setAnalyzing(false);
      resetFileInput();
      return;
    }
    void analyze(file);
  }

  function onInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) handleFile(file);
  }

  function onDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!analyzing) setDragging(true);
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (analyzing) return;
    const file = event.dataTransfer.files?.[0];
    if (file) handleFile(file);
  }

  function cancelAnalysis() {
    abortRef.current?.abort();
    abortRef.current = null;
    setAnalyzing(false);
    setPendingName("");
    setError("");
    resetFileInput();
  }

  function resetAndPick() {
    abortRef.current?.abort();
    abortRef.current = null;
    setAnalysis(null);
    setChecked({});
    setError("");
    setPendingName("");
    setCopied(false);
    if (inputRef.current) {
      inputRef.current.value = "";
      inputRef.current.click();
    }
  }

  function toggleItem(item: ChecklistItem) {
    setChecked((prev) => ({ ...prev, [item.id]: !prev[item.id] }));
  }

  async function copyList() {
    if (!analysis) return;
    const lines = analysis.checklist.map((item) => {
      const box = checked[item.id] ? "[x]" : "[ ]";
      const detail = item.detail?.trim();
      return `- ${box} ${item.etape}${detail ? ` — ${detail}` : ""} (${item.categorie})`;
    });
    const text = lines.join("\n");

    try {
      if (!navigator.clipboard) throw new Error("unavailable");
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(
        "Impossible de copier la liste : votre navigateur a refusé l'accès au presse-papiers.",
      );
    }
  }

  const total = analysis?.checklist.length ?? 0;
  const done = analysis
    ? analysis.checklist.filter((item) => checked[item.id]).length
    : 0;
  const progress = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <section
      id={PREPARATION_ID}
      tabIndex={-1}
      aria-labelledby="preparation-pdf-title"
      className={cx(
        cardBase,
        "animate-fade-up scroll-mt-6 p-5 focus:outline-none sm:p-6 print:rounded-none print:p-0 print:shadow-none print:ring-0",
      )}
    >
      {/* En-tête */}
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 via-violet-600 to-fuchsia-500 text-white shadow-[0_10px_22px_-12px_rgba(99,102,241,0.9)]">
          <FileText className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2
            id="preparation-pdf-title"
            className="font-display text-base font-bold tracking-tight text-slate-900"
          >
            Préparer un dossier
          </h2>
          <p className="mt-1 text-[13px] leading-relaxed text-slate-600">
            Importez le PDF du dossier de consultation (DCE) : l&apos;application en extrait les
            informations utiles et vous propose une liste de préparation. Rien n&apos;est inventé — un
            champ absent du document s&apos;affiche « Non trouvé ».
          </p>
        </div>
      </div>

      <input
        ref={inputRef}
        id="tender-pdf-file"
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={onInputChange}
      />

      {error ? (
        <Alert
          tone="danger"
          className="mt-4 print:hidden"
          action={
            !analysis && !analyzing ? (
              <button
                type="button"
                className={cx(btnSecondary, btnSmall)}
                onClick={openPicker}
              >
                Choisir un autre PDF
              </button>
            ) : undefined
          }
        >
          <p className="text-[13px]">{error}</p>
        </Alert>
      ) : null}

      {analyzing ? (
        <div className="mt-4 rounded-2xl bg-gradient-to-br from-brand-50 to-slate-50 p-4 ring-1 ring-inset ring-brand-100 print:hidden">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-brand-600 ring-1 ring-brand-100">
              <Spinner className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-900" title={pendingName}>
                {pendingName || "Document PDF"}
              </p>
              <p className="mt-0.5 text-xs font-medium text-brand-800" aria-live="polite">
                Analyse du PDF en cours…
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Lecture du document et repérage des informations utiles. Cela peut prendre quelques
                secondes.
              </p>
            </div>
            <button
              type="button"
              className={cx(btnSecondary, btnSmall, "shrink-0 self-start sm:self-auto")}
              onClick={cancelAnalysis}
            >
              Annuler
            </button>
          </div>
          <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/80" aria-hidden="true">
            <div className="h-full w-1/2 animate-pulse rounded-full bg-gradient-to-r from-brand-500 via-violet-500 to-fuchsia-500" />
          </div>
        </div>
      ) : analysis ? (
        <div className="mt-4 space-y-4 print:mt-3">
          {/* Fichier analysé + mode */}
          <div className="flex flex-col gap-2 rounded-2xl bg-slate-50 px-4 py-3 ring-1 ring-inset ring-slate-200 print:bg-white">
            <div className="flex min-w-0 items-center gap-2">
              <FileCheck2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <p className="min-w-0 truncate text-[13px] font-semibold text-slate-900" title={analysis.fileName}>
                {analysis.fileName}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone="slate" icon={FileText}>
                {analysis.pages !== null
                  ? `${analysis.pages} page${analysis.pages > 1 ? "s" : ""}`
                  : "Nombre de pages inconnu"}
              </Badge>
              {modeBadge(analysis.mode)}
            </div>
          </div>

          <p className="flex items-start gap-2 text-xs leading-relaxed text-slate-500">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            <span>
              {analysis.mode === "demo"
                ? "Aucune intelligence artificielle n'est utilisée : les informations sont repérées par des mots-clés dans le texte du PDF. Relisez chaque ligne dans le document avant de vous engager."
                : "Les informations sont extraites du document par le modèle d'IA, sans ajout extérieur. Vérifiez-les dans le PDF avant de vous engager."}
            </span>
          </p>

          {analysis.avertissements.length > 0 ? (
            <Alert tone="warning" title="À vérifier dans le document" icon={TriangleAlert}>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-relaxed marker:text-amber-500">
                {analysis.avertissements.map((avertissement, index) => (
                  <li key={index}>{avertissement}</li>
                ))}
              </ul>
            </Alert>
          ) : null}

          {/* Informations extraites */}
          <div>
            <h3 className="flex items-center gap-2 text-[13px] font-bold tracking-tight text-slate-900">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                <ScanText className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              Informations extraites du PDF
            </h3>
            <ExtractionGrid
              data={analysis.extraction}
              className="mt-3 rounded-xl bg-white p-4 ring-1 ring-inset ring-slate-200 print:ring-slate-300"
            />
          </div>

          {/* Liste de préparation */}
          <div className="overflow-hidden rounded-2xl ring-1 ring-inset ring-slate-200">
            <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="flex items-center gap-2 text-[13px] font-bold tracking-tight text-slate-900">
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-white text-brand-600 ring-1 ring-slate-200">
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    Liste de préparation
                  </h3>
                  <p className="mt-1 text-xs text-slate-500" aria-live="polite">
                    {done} / {total} étape{total > 1 ? "s" : ""} cochée{total > 1 ? "s" : ""}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-white px-2.5 py-1 font-display text-xs font-bold tabular-nums text-brand-700 ring-1 ring-brand-100">
                  {progress} %
                </span>
              </div>

              <div
                className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-200/80"
                role="progressbar"
                aria-valuenow={progress}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Progression de la liste de préparation"
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-brand-500 via-violet-500 to-fuchsia-500 transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 print:hidden">
                <button
                  type="button"
                  className={cx(btnSecondary, btnSmall)}
                  onClick={() => void copyList()}
                  disabled={total === 0}
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                      Liste copiée
                    </>
                  ) : (
                    <>
                      <ClipboardCopy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Copier la liste
                    </>
                  )}
                </button>
                <button
                  type="button"
                  className={cx(btnGhost, btnSmall)}
                  onClick={() => window.print()}
                >
                  <Printer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Imprimer
                </button>
              </div>
            </div>

            {total === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-slate-500">
                Aucune étape n&apos;a pu être extraite de ce document.
              </p>
            ) : (
              <ol className="space-y-2 px-3 py-3 sm:px-4">
                {analysis.checklist.map((item, index) => {
                  const isChecked = checked[item.id] === true;
                  return (
                    <li
                      key={item.id}
                      className={cx(
                        "rounded-xl px-2.5 py-2.5 ring-1 transition-colors print:break-inside-avoid",
                        isChecked
                          ? "bg-emerald-50/40 ring-emerald-100"
                          : "bg-white ring-slate-200 hover:ring-slate-300",
                      )}
                    >
                      <div className="flex items-start gap-2.5">
                        <span
                          className={cx(
                            "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-bold tabular-nums",
                            isChecked
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-slate-100 text-slate-500",
                          )}
                          aria-hidden="true"
                        >
                          {index + 1}
                        </span>
                        <input
                          id={`checklist-${item.id}`}
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleItem(item)}
                          className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded accent-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
                        />
                        <div className="min-w-0 flex-1">
                          <label
                            htmlFor={`checklist-${item.id}`}
                            className={cx(
                              "flex cursor-pointer flex-wrap items-center gap-1.5 text-[13px] font-semibold leading-snug",
                              isChecked ? "text-slate-400 line-through" : "text-slate-800",
                            )}
                          >
                            <span>{item.etape}</span>
                            <Badge tone={CATEGORY_TONES[item.categorie] ?? "slate"}>
                              {item.categorie}
                            </Badge>
                          </label>
                          {item.detail?.trim() ? (
                            <p className="mt-1 text-xs leading-relaxed text-slate-600">{item.detail}</p>
                          ) : null}
                          {item.source?.trim() ? (
                            <p className="mt-1.5 border-l-2 border-slate-200 pl-2.5 text-[11px] italic leading-relaxed text-slate-500">
                              Extrait : « {item.source} »
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 print:hidden">
            <button type="button" className={cx(btnSecondary, btnSmall)} onClick={resetAndPick}>
              <UploadCloud className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Analyser un autre PDF
            </button>
            <span className="flex items-center gap-1 text-[11px] text-slate-400">
              <CalendarClock className="h-3 w-3" aria-hidden="true" />
              Relisez les délais dans le règlement.
            </span>
          </div>
        </div>
      ) : (
        <div
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
          className={cx(
            "mt-4 rounded-2xl border-2 border-dashed px-4 py-7 text-center transition-colors print:hidden",
            dragging
              ? "border-brand-400 bg-brand-50/80"
              : "border-slate-200 bg-slate-50/60 hover:border-brand-300 hover:bg-brand-50/40",
          )}
        >
          <span
            className={cx(
              "mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white shadow-card ring-1 transition-colors",
              dragging
                ? "text-brand-700 ring-brand-200"
                : "text-brand-600 ring-slate-200",
            )}
          >
            <UploadCloud className="h-6 w-6" aria-hidden="true" />
          </span>
          <p className="mt-3 text-sm font-semibold text-slate-800">Glissez-déposez votre PDF ici</p>
          <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-slate-500">
            PDF uniquement · 15 Mo maximum · 40 premières pages analysées
          </p>
          <div className="mt-4">
            <button
              type="button"
              className={cx(btnPrimary, "w-full sm:w-auto")}
              onClick={openPicker}
            >
              <UploadCloud className="h-4 w-4" aria-hidden="true" />
              Choisir un PDF
            </button>
          </div>
          <p className="mt-2 text-[11px] text-slate-400">Un seul fichier à la fois.</p>
        </div>
      )}

      <p className="mt-4 border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-500 print:mt-3">
        L&apos;analyse facilite la préparation mais ne remplace jamais la lecture du règlement de
        consultation : c&apos;est ce document qui fait foi.
      </p>
    </section>
  );
}
