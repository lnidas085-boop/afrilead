"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Download, FileText, FileType2, LoaderCircle } from "lucide-react";
import { cx } from "@/components/ui";
import { btnSecondary } from "@/lib/ui";

type ExportFormat = "pdf" | "docx";

type Job = {
  format: ExportFormat;
  details: boolean;
  key: string;
};

function jobKey(format: ExportFormat, details: boolean): string {
  return `${format}-${details ? "details" : "liste"}`;
}

function parseFileName(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback;
  const match = disposition.match(/filename="([^"]+)"/);
  if (match?.[1]) return match[1];
  const star = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1]);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

async function downloadExport(ids: number[], job: Job): Promise<void> {
  const idsParam = ids.length > 0 ? `&ids=${ids.join(",")}` : "";
  const res = await fetch(
    `/api/prospects/export?format=${job.format}&details=${job.details ? 1 : 0}${idsParam}`,
    { cache: "no-store" },
  );
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error || "L'export a échoué. Réessayez.");
  }
  const blob = await res.blob();
  const filename = parseFileName(
    res.headers.get("Content-Disposition"),
    `afrilead-prospects.${job.format}`,
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function MenuItem({
  format,
  details,
  busy,
  disabled,
  onSelect,
}: {
  format: ExportFormat;
  details: boolean;
  busy: string | null;
  disabled: boolean;
  onSelect: (job: Job) => void;
}) {
  const key = jobKey(format, details);
  const isBusy = busy === key;
  const Icon = format === "pdf" ? FileText : FileType2;
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled || busy !== null}
      onClick={() => onSelect({ format, details, key })}
      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition-colors hover:bg-brand-50 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {isBusy ? (
        <LoaderCircle className="h-4 w-4 shrink-0 animate-spin text-brand-600" aria-hidden="true" />
      ) : (
        <Icon className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
      )}
      <span className="flex-1">
        {format === "pdf" ? "PDF" : "Word (.docx)"}
        <span className="ml-1 font-normal text-slate-500">
          {details ? "— fiches + brouillons" : "— liste"}
        </span>
      </span>
    </button>
  );
}

/**
 * Bouton d'export PDF / Word.
 * - Par défaut : menu déroulant (liste filtrée ou fiches détaillées).
 * - `compact` : deux boutons PDF / Word pour un prospect unique (fiche + brouillon).
 */
export default function ExportMenu({
  ids,
  disabled = false,
  compact = false,
  className = "",
}: {
  ids: number[];
  disabled?: boolean;
  compact?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function run(job: Job) {
    if (busy || disabled) return;
    setBusy(job.key);
    setError("");
    try {
      await downloadExport(ids, job);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "L'export a échoué. Réessayez.");
    } finally {
      setBusy(null);
    }
  }

  if (compact) {
    return (
      <div className={cx("flex flex-col items-end gap-1", className)}>
        <div className="flex items-center gap-1.5">
          {(["pdf", "docx"] as const).map((format) => {
            const job: Job = { format, details: true, key: jobKey(format, true) };
            const isBusy = busy === job.key;
            const Icon = format === "pdf" ? FileText : FileType2;
            return (
              <button
                key={format}
                type="button"
                disabled={disabled || busy !== null}
                onClick={() => void run(job)}
                className={cx(btnSecondary, "px-2.5 py-1.5 text-xs")}
                title={format === "pdf" ? "Exporter la fiche en PDF" : "Exporter la fiche en Word"}
              >
                {isBusy ? (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {format === "pdf" ? "PDF" : "Word"}
              </button>
            );
          })}
        </div>
        {error ? (
          <p role="alert" className="max-w-[260px] text-right text-[11px] leading-snug text-rose-700">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div ref={rootRef} className={cx("relative flex flex-col items-start gap-1 sm:items-end", className)}>
      <button
        type="button"
        className={btnSecondary}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          setOpen((value) => !value);
          setError("");
        }}
      >
        {busy ? (
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <Download className="h-4 w-4" aria-hidden="true" />
        )}
        {busy ? "Export en cours…" : "Exporter"}
        <ChevronDown
          className={cx("h-3.5 w-3.5 transition-transform", open ? "rotate-180" : "")}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          role="menu"
          aria-label="Choisir le format d'export"
          className="absolute right-0 top-full z-30 mt-1.5 w-[270px] rounded-xl bg-white p-1.5 shadow-lift ring-1 ring-slate-900/[0.08]"
        >
          <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
            Liste filtrée ({ids.length})
          </p>
          <MenuItem
            format="pdf"
            details={false}
            busy={busy}
            disabled={disabled}
            onSelect={(job) => void run(job)}
          />
          <MenuItem
            format="docx"
            details={false}
            busy={busy}
            disabled={disabled}
            onSelect={(job) => void run(job)}
          />
          <div className="my-1 h-px bg-slate-100" />
          <p className="px-2.5 pb-1 pt-1 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
            Fiches détaillées
          </p>
          <MenuItem
            format="pdf"
            details
            busy={busy}
            disabled={disabled}
            onSelect={(job) => void run(job)}
          />
          <MenuItem
            format="docx"
            details
            busy={busy}
            disabled={disabled}
            onSelect={(job) => void run(job)}
          />
          {error ? (
            <p role="alert" className="mx-1 mt-1 rounded-lg bg-rose-50 px-2 py-1.5 text-[11px] leading-snug text-rose-700">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
