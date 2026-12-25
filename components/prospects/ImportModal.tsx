"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Papa from "papaparse";
import {
  ArrowRight,
  CircleCheck,
  Copy,
  Download,
  FileSpreadsheet,
  LoaderCircle,
  TriangleAlert,
  Upload,
} from "lucide-react";
import Modal from "./Modal";
import { Field } from "../Field";
import {
  TARGET_FIELDS,
  buildImportRows,
  guessMapping,
  type Mapping,
  type TargetField,
} from "@/lib/csv-import";
import { Alert, Badge, cx } from "@/components/ui";
import { btnPrimary, btnSecondary, linkBase, selectBase } from "@/lib/ui";
import type { ImportReport } from "@/lib/types";

type Step = "choose" | "map" | "result";

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 5000;
const PREVIEW_LINES = 5;

const EMPTY_MAPPING = Object.fromEntries(TARGET_FIELDS.map((f) => [f.key, ""])) as Mapping;

async function readFileText(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("windows-1252").decode(buffer);
  }
}

function stepSubtitle(step: Step, fileName: string): string {
  if (step === "choose") return "Fichier CSV avec une ligne d'en-têtes (virgule ou point-virgule).";
  if (step === "map") return `Fichier « ${fileName} » — associez les colonnes du CSV aux champs de la fiche prospect.`;
  return `Résultat de l'import de « ${fileName} ».`;
}

function StepTitle({ step, title }: { step: number; title: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-600 to-violet-600 text-[11px] font-bold text-white shadow-[0_6px_14px_-6px_rgba(79,70,229,0.8)]">
        {step}
      </span>
      <h3 className="font-display text-sm font-bold tracking-tight text-slate-900">{title}</h3>
    </div>
  );
}

export default function ImportModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}) {
  const [step, setStep] = useState<Step>("choose");
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Mapping>(EMPTY_MAPPING);
  const [fileError, setFileError] = useState("");
  const [importError, setImportError] = useState("");
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function resetAll() {
    setStep("choose");
    setFileName("");
    setHeaders([]);
    setCsvRows([]);
    setMapping(EMPTY_MAPPING);
    setFileError("");
    setImportError("");
    setImporting(false);
    setReport(null);
    setDragActive(false);
    if (inputRef.current) inputRef.current.value = "";
  }

  useEffect(() => {
    if (open) resetAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function handleFile(file: File | undefined | null) {
    setFileError("");
    setImportError("");
    if (!file) return;
    setFileName(file.name);

    if (file.size > MAX_FILE_BYTES) {
      setFileError("Fichier trop volumineux : 5 Mo maximum.");
      return;
    }

    try {
      let text = await readFileText(file);
      text = text.replace(/^\uFEFF/, "");
      if (!text.trim()) {
        setFileError("Le fichier est vide.");
        return;
      }
      const parsed = Papa.parse<Record<string, string>>(text, {
        header: true,
        skipEmptyLines: "greedy",
        transformHeader: (h) => h.trim(),
      });
      const fields = (parsed.meta.fields ?? []).filter((f) => f !== "");
      const data = parsed.data.filter((row) => Object.values(row).some((v) => String(v ?? "").trim() !== ""));

      if (fields.length === 0 || data.length === 0) {
        setFileError("Aucune donnée exploitable : vérifiez que la première ligne contient les noms de colonnes.");
        return;
      }
      if (data.length > MAX_ROWS) {
        setFileError(`Trop de lignes (${data.length}) : ${MAX_ROWS} prospects maximum par import.`);
        return;
      }

      setHeaders(fields);
      setCsvRows(data);
      setMapping(guessMapping(fields));
      setStep("map");
    } catch {
      setFileError("Impossible de lire ce fichier. Vérifiez qu'il s'agit bien d'un fichier CSV.");
    }
  }

  const build = useMemo(() => buildImportRows(csvRows, mapping), [csvRows, mapping]);

  const visibleFields = useMemo(
    () => TARGET_FIELDS.filter((f) => f.key === "name" || mapping[f.key] !== ""),
    [mapping],
  );

  const previewRows = useMemo(() => build.rows.slice(0, PREVIEW_LINES), [build.rows]);

  function setFieldMapping(field: TargetField, header: string) {
    setMapping((prev) => ({ ...prev, [field]: header }));
  }

  async function handleImport() {
    if (build.rows.length === 0) return;
    setImporting(true);
    setImportError("");
    try {
      const res = await fetch("/api/prospects/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: build.rows }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "L'import a échoué.");
      setReport(data as ImportReport);
      setStep("result");
      onImported();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "L'import a échoué.");
    } finally {
      setImporting(false);
    }
  }

  const statCard = (label: string, value: number, tone: "emerald" | "amber" | "rose") => {
    const tones = {
      emerald: {
        wrap: "bg-emerald-50/80 ring-emerald-200/80",
        head: "text-emerald-700",
        value: "text-emerald-950",
        Icon: CircleCheck,
      },
      amber: {
        wrap: "bg-amber-50/80 ring-amber-200/80",
        head: "text-amber-800",
        value: "text-amber-950",
        Icon: Copy,
      },
      rose: {
        wrap: "bg-rose-50/80 ring-rose-200/80",
        head: "text-rose-700",
        value: "text-rose-950",
        Icon: TriangleAlert,
      },
    } as const;
    const { wrap, head, value: valueStyle, Icon } = tones[tone];
    return (
      <div className={cx("rounded-2xl p-4 ring-1 ring-inset", wrap)}>
        <p className={cx("flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.1em]", head)}>
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          {label}
        </p>
        <p className={cx("mt-2 font-display text-3xl font-bold leading-none tabular-nums", valueStyle)}>{value}</p>
      </div>
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Importer des prospects (CSV)"
      subtitle={stepSubtitle(step, fileName)}
      maxWidth="max-w-3xl"
    >
      {step === "choose" ? (
        <div className="space-y-5">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              void handleFile(e.dataTransfer.files?.[0]);
            }}
            className={cx(
              "relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-all duration-200 sm:py-12",
              dragActive
                ? "border-brand-400 bg-brand-50/80 ring-4 ring-brand-100"
                : "border-slate-300 bg-slate-50/70 hover:border-brand-300 hover:bg-brand-50/40",
            )}
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-600 via-violet-600 to-fuchsia-500 text-white shadow-[0_16px_30px_-14px_rgba(99,102,241,0.8)]">
              <Upload className="h-6 w-6" aria-hidden="true" />
            </span>
            <p className="mt-4 font-display text-base font-bold tracking-tight text-slate-900">
              Glissez votre fichier CSV ici
            </p>
            <p className="mt-1 text-xs text-slate-500">ou</p>
            <button type="button" onClick={() => inputRef.current?.click()} className={btnPrimary + " mt-3"}>
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              Choisir un fichier
            </button>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              aria-label="Choisir un fichier CSV à importer"
              className="sr-only"
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
            <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
              {["UTF-8 ou Windows-1252", "Virgule ou point-virgule", "5 Mo max · 5 000 lignes"].map((hint) => (
                <span
                  key={hint}
                  className="rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-slate-500 ring-1 ring-inset ring-slate-200"
                >
                  {hint}
                </span>
              ))}
            </div>
          </div>

          {fileError ? (
            <Alert tone="danger" title="Import impossible">
              {fileError}
            </Alert>
          ) : null}

          <div className="rounded-2xl bg-slate-50/80 p-4 ring-1 ring-inset ring-slate-900/[0.05]">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-brand-600 ring-1 ring-brand-100">
                <FileSpreadsheet className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-800">Colonnes reconnues automatiquement</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Nom, secteur, ville, email, téléphone, source, note (1 à 5) et statut. Vous pourrez vérifier et
                  corriger l&apos;association des colonnes à l&apos;étape suivante. Les doublons (même email ou même
                  téléphone) sont ignorés.
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {["Nom", "Secteur", "Ville", "Email", "Téléphone", "Source", "Note", "Statut"].map((label) => (
                    <Badge key={label} tone="slate">
                      {label}
                    </Badge>
                  ))}
                </div>
                <a href="/modele-import-prospects.csv" download className={linkBase + " mt-3 inline-flex items-center gap-1.5 text-xs"}>
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Télécharger un modèle CSV
                </a>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {step === "map" ? (
        <div className="space-y-6">
          <div>
            <StepTitle step={1} title="Associez les colonnes" />
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              {csvRows.length} ligne{csvRows.length > 1 ? "s" : ""} détectée{csvRows.length > 1 ? "s" : ""}. Choisissez
              quelle colonne de votre fichier correspond à chaque champ.
            </p>
            <div className="mt-4 grid gap-x-4 gap-y-4 sm:grid-cols-2">
              {TARGET_FIELDS.map((field) => (
                <Field
                  key={field.key}
                  label={field.label}
                  htmlFor={`map-${field.key}`}
                  required={field.required}
                  hint={field.hint}
                >
                  <select
                    id={`map-${field.key}`}
                    value={mapping[field.key]}
                    onChange={(e) => setFieldMapping(field.key, e.target.value)}
                    className={selectBase}
                  >
                    <option value="">— Ignorer —</option>
                    {headers.map((header) => (
                      <option key={header} value={header}>
                        {header}
                      </option>
                    ))}
                  </select>
                </Field>
              ))}
            </div>
            {!mapping.name ? (
              <Alert tone="warning" className="mt-4">
                Sélectionnez la colonne qui contient le <strong className="font-semibold">nom</strong> du prospect pour
                pouvoir importer.
              </Alert>
            ) : null}
          </div>

          <div>
            <StepTitle step={2} title="Vérifiez l'aperçu" />
            <div className="mt-3 overflow-hidden rounded-xl ring-1 ring-inset ring-slate-900/[0.07]">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-[10.5px] uppercase tracking-[0.08em] text-slate-500">
                    <tr>
                      {visibleFields.map((f) => (
                        <th key={f.key} scope="col" className="whitespace-nowrap px-3 py-2.5 font-bold">
                          {f.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {previewRows.length === 0 ? (
                      <tr>
                        <td colSpan={visibleFields.length} className="px-3 py-5 text-center text-slate-500">
                          Aucune ligne prête à être importée pour le moment.
                        </td>
                      </tr>
                    ) : (
                      previewRows.map((row, index) => (
                        <tr key={index} className="align-top text-slate-700">
                          {visibleFields.map((f) => {
                            const value =
                              f.key === "note"
                                ? row.rating !== null
                                  ? `${row.rating}/5`
                                  : ""
                                : f.key === "name"
                                  ? row.name
                                  : f.key === "sector"
                                    ? row.sector
                                    : f.key === "city"
                                      ? row.city
                                      : f.key === "email"
                                        ? row.email
                                        : f.key === "phone"
                                          ? row.phone
                                          : f.key === "source"
                                            ? row.source
                                            : row.status;
                            return (
                              <td key={f.key} className="max-w-[220px] break-words px-3 py-2">
                                {value || <span className="text-slate-300">—</span>}
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            {build.rows.length > PREVIEW_LINES ? (
              <p className="mt-2 text-xs text-slate-500">
                Aperçu des {PREVIEW_LINES} premières lignes sur {build.rows.length} prêtes à importer.
              </p>
            ) : null}
          </div>

          {build.warnings.length > 0 ? (
            <Alert
              tone="warning"
              title={`${build.warnings.length} avertissement${build.warnings.length > 1 ? "s" : ""} (les lignes concernées seront tout de même importées, sauf si le nom manque)`}
            >
              <ul className="mt-2 list-disc space-y-1 pl-4">
                {build.warnings.slice(0, 6).map((warning, index) => (
                  <li key={index}>{warning}</li>
                ))}
                {build.warnings.length > 6 ? <li>… et {build.warnings.length - 6} autre(s).</li> : null}
              </ul>
            </Alert>
          ) : null}

          {importError ? (
            <Alert tone="danger" title="L'import a échoué">
              {importError}
            </Alert>
          ) : null}

          <div className="flex flex-col-reverse gap-2 border-t border-slate-900/[0.06] pt-4 sm:flex-row sm:items-center sm:justify-between">
            <button type="button" onClick={resetAll} className={btnSecondary} disabled={importing}>
              Choisir un autre fichier
            </button>
            <button
              type="button"
              onClick={() => void handleImport()}
              className={btnPrimary}
              disabled={importing || build.rows.length === 0}
            >
              {importing ? (
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              )}
              {importing ? "Import en cours…" : `Importer ${build.rows.length} prospect${build.rows.length > 1 ? "s" : ""}`}
            </button>
          </div>
        </div>
      ) : null}

      {step === "result" && report ? (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            {statCard("Prospects importés", report.imported, "emerald")}
            {statCard("Doublons ignorés", report.duplicates, "amber")}
            {statCard("Lignes invalides", report.invalid, "rose")}
          </div>

          {report.imported === 0 && report.duplicates === 0 && report.invalid === 0 ? (
            <p className="text-sm text-slate-600">Aucune ligne n&apos;a été traitée.</p>
          ) : null}

          <div className="overflow-hidden rounded-xl ring-1 ring-inset ring-slate-900/[0.07]">
            <div className="max-h-72 overflow-y-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 text-[10.5px] uppercase tracking-[0.08em] text-slate-500">
                  <tr>
                    <th scope="col" className="whitespace-nowrap px-3 py-2.5 font-bold">
                      Ligne
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-bold">
                      Nom
                    </th>
                    <th scope="col" className="whitespace-nowrap px-3 py-2.5 font-bold">
                      Résultat
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-bold">
                      Détail
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {report.details
                    .filter((d) => d.outcome !== "imported" || d.message)
                    .slice(0, 200)
                    .map((d) => (
                      <tr key={d.line} className="align-top">
                        <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-500">{d.line}</td>
                        <td className="px-3 py-2 font-medium text-slate-800">
                          {d.name || <span className="text-slate-400">—</span>}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <Badge
                            tone={d.outcome === "imported" ? "emerald" : d.outcome === "duplicate" ? "amber" : "rose"}
                          >
                            {d.outcome === "imported" ? "Importé" : d.outcome === "duplicate" ? "Doublon" : "Invalide"}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-slate-600">
                          {d.message || <span className="text-slate-400">—</span>}
                        </td>
                      </tr>
                    ))}
                  {report.details.filter((d) => d.outcome !== "imported" || d.message).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-3 py-5 text-center text-slate-500">
                        Toutes les lignes ont été importées sans remarque.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>
          {report.details.filter((d) => d.outcome !== "imported" || d.message).length > 200 ? (
            <p className="text-xs text-slate-500">
              Seules les 200 premières lignes concernées sont affichées (les compteurs ci-dessus sont complets).
            </p>
          ) : null}

          <div className="flex flex-col-reverse gap-2 border-t border-slate-900/[0.06] pt-4 sm:flex-row sm:justify-between">
            <button type="button" onClick={resetAll} className={btnSecondary}>
              Importer un autre fichier
            </button>
            <button type="button" onClick={onClose} className={btnPrimary}>
              Terminer
            </button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
