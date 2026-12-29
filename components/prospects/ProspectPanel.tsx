"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  Briefcase,
  CalendarDays,
  Check,
  Contact,
  Copy,
  ExternalLink,
  Globe,
  LoaderCircle,
  Mail,
  MailCheck,
  MapPin,
  Pencil,
  Phone,
  Sparkles,
  Tag,
  Trash2,
  TriangleAlert,
  WandSparkles,
  X,
  type LucideIcon,
} from "lucide-react";
import ProspectForm, { prospectToInput } from "./ProspectForm";
import ExportMenu from "./ExportMenu";
import { Stars, StatusBadge } from "./StatusBadge";
import { Field } from "../Field";
import { Alert, Skeleton, cx } from "@/components/ui";
import { formatDateTime, formatDate } from "@/lib/format";
import {
  MAILTO_SAFE_LENGTH,
  buildGmailComposeUrl,
  buildMailto,
  buildWhatsAppLink,
  isValidEmail,
} from "@/lib/links";
import {
  btnDanger,
  btnDangerSolid,
  btnPrimary,
  btnSecondary,
  btnWhatsApp,
  cardBase,
  inputBase,
} from "@/lib/ui";
import type { Draft, Profile, Prospect, ProspectInput, WebEnrichmentSource } from "@/lib/types";

type DraftContent = { subject: string; emailBody: string; whatsappMessage: string };

type SaveState = "idle" | "saving" | "saved" | "error";

const MAX_DRAFT_INSTRUCTIONS_CHARS = 800;
const draftInstructionsKey = (prospectId: number) => `afrilead:draft-instructions:${prospectId}`;

function toContent(draft: DraftContent): DraftContent {
  return {
    subject: draft.subject,
    emailBody: draft.emailBody,
    whatsappMessage: draft.whatsappMessage,
  };
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={cx(cardBase, "p-4 sm:p-5", className)}>{children}</section>;
}

function InfoTile({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-xl bg-slate-50/80 px-3 py-2.5 ring-1 ring-inset ring-slate-900/[0.05]">
      <dt className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
        <Icon className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
        {label}
      </dt>
      <dd className="mt-1 break-words text-sm font-medium text-slate-900">{children}</dd>
    </div>
  );
}

const SOURCE_LABELS: Record<Draft["generatedBy"], string> = {
  ia: "Rédigé par l'IA",
  demo: "Gabarit — mode démo",
  manuel: "Rédigé manuellement",
};

const SOURCE_STYLES: Record<Draft["generatedBy"], string> = {
  ia: "bg-violet-50 text-violet-700 ring-violet-200",
  demo: "bg-amber-50 text-amber-800 ring-amber-200",
  manuel: "bg-slate-100 text-slate-700 ring-slate-200",
};

export default function ProspectPanel({
  prospectId,
  profile,
  onClose,
  onUpdated,
  onDeleted,
}: {
  prospectId: number | null;
  profile: Profile | null;
  onClose: () => void;
  onUpdated: (prospect: Prospect) => void;
  onDeleted: (id: number) => void;
}) {
  const [prospect, setProspect] = useState<Prospect | null>(null);
  const [draft, setDraft] = useState<DraftContent | null>(null);
  const [source, setSource] = useState<Draft["generatedBy"]>("ia");
  const [draftUpdatedAt, setDraftUpdatedAt] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [editing, setEditing] = useState(false);
  const [editError, setEditError] = useState("");
  const [savingProspect, setSavingProspect] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState("");
  const [genNotice, setGenNotice] = useState("");
  const [customInstructions, setCustomInstructions] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState("");
  const [copied, setCopied] = useState<"email" | "whatsapp" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [enrichError, setEnrichError] = useState("");
  const [enrichNotice, setEnrichNotice] = useState("");
  const [enrichSources, setEnrichSources] = useState<WebEnrichmentSource[]>([]);

  const lastSavedRef = useRef("");
  const latestSaveRef = useRef("");
  const loadTokenRef = useRef(0);
  const panelRef = useRef<HTMLElement>(null);

  /* ------------------------------ Chargement ------------------------------ */
  const loadDetail = useCallback(async (id: number) => {
    const token = ++loadTokenRef.current;
    setLoading(true);
    setLoadError("");
    setEditing(false);
    setEditError("");
    setGenError("");
    setGenNotice("");
    setConfirmDelete(false);
    setCopied(null);
    setSaveError("");
    setEnrichError("");
    setEnrichNotice("");
    setEnrichSources([]);
    setEnriching(false);
    try {
      const res = await fetch(`/api/prospects/${id}`, { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "Impossible de charger ce prospect.");
      if (token !== loadTokenRef.current) return;
      const loadedProspect = data.prospect as Prospect;
      const loadedDraft = data.draft as Draft | null;
      setProspect(loadedProspect);
      if (loadedDraft) {
        const content = toContent(loadedDraft);
        lastSavedRef.current = JSON.stringify(content);
        latestSaveRef.current = lastSavedRef.current;
        setDraft(content);
        setSource(loadedDraft.generatedBy);
        setDraftUpdatedAt(loadedDraft.updatedAt);
        setSaveState("idle");
      } else {
        lastSavedRef.current = "";
        latestSaveRef.current = "";
        setDraft(null);
        setDraftUpdatedAt("");
        setSaveState("idle");
      }
    } catch (err) {
      if (token !== loadTokenRef.current) return;
      setLoadError(err instanceof Error ? err.message : "Impossible de charger ce prospect.");
    } finally {
      if (token === loadTokenRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (prospectId === null) {
      setProspect(null);
      setDraft(null);
      setCustomInstructions("");
      return;
    }
    try {
      setCustomInstructions(window.localStorage.getItem(draftInstructionsKey(prospectId)) ?? "");
    } catch {
      setCustomInstructions("");
    }
    void loadDetail(prospectId);
  }, [prospectId, loadDetail]);

  /* --------------------------- Verrouillage du fond ------------------------ */
  useEffect(() => {
    if (prospectId === null) return;
    panelRef.current?.focus({ preventScroll: true });
  }, [prospectId]);

  useEffect(() => {
    if (prospectId === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [prospectId, onClose]);

  /* ----------------------- Enregistrement automatique ---------------------- */
  const saveDraftNow = useCallback(
    async (id: number, content: DraftContent) => {
      const json = JSON.stringify(content);
      latestSaveRef.current = json;
      setSaveState("saving");
      setSaveError("");
      try {
        const res = await fetch(`/api/prospects/${id}/draft`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: json,
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error || "Échec de l'enregistrement du brouillon.");
        if (latestSaveRef.current === json) {
          lastSavedRef.current = json;
          setDraftUpdatedAt((data as Draft).updatedAt);
          setSaveState("saved");
        }
      } catch (err) {
        if (latestSaveRef.current === json) {
          setSaveState("error");
          setSaveError(err instanceof Error ? err.message : "Échec de l'enregistrement du brouillon.");
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (prospectId === null || !draft) return;
    const json = JSON.stringify(draft);
    if (json === lastSavedRef.current) return;
    setSaveState("saving");
    const id = prospectId;
    const timer = setTimeout(() => {
      void saveDraftNow(id, draft);
    }, 700);
    return () => clearTimeout(timer);
  }, [draft, prospectId, saveDraftNow]);

  if (prospectId === null) return null;

  /* -------------------------------- Actions -------------------------------- */
  async function handleSaveProspect(input: ProspectInput) {
    if (!prospect) return;
    setSavingProspect(true);
    setEditError("");
    try {
      const res = await fetch(`/api/prospects/${prospect.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "L'enregistrement a échoué.");
      setProspect(data as Prospect);
      onUpdated(data as Prospect);
      setEditing(false);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "L'enregistrement a échoué.");
    } finally {
      setSavingProspect(false);
    }
  }

  async function handleGenerate() {
    if (!prospect) return;
    if (draft && (draft.subject || draft.emailBody || draft.whatsappMessage)) {
      const ok = window.confirm(
        "Régénérer remplacera l'email et le message WhatsApp actuels (y compris vos modifications). Continuer ?",
      );
      if (!ok) return;
    }
    setGenerating(true);
    setGenError("");
    setGenNotice("");
    try {
      const res = await fetch(`/api/prospects/${prospect.id}/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instructions: customInstructions.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "La génération a échoué.");
      const generated = data.draft as Draft;
      const content = toContent(generated);
      const json = JSON.stringify(content);
      lastSavedRef.current = json;
      latestSaveRef.current = json;
      setDraft(content);
      setSource(generated.generatedBy);
      setGenNotice(typeof data.notice === "string" ? data.notice : "");
      setDraftUpdatedAt(generated.updatedAt);
      setSaveState("idle");
      setSaveError("");
    } catch (err) {
      setGenError(err instanceof Error ? err.message : "La génération a échoué.");
    } finally {
      setGenerating(false);
    }
  }

  async function handleEnrich() {
    if (!prospect || enriching) return;
    setEnriching(true);
    setEnrichError("");
    setEnrichNotice("");
    try {
      const res = await fetch(`/api/prospects/${prospect.id}/enrich`, { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "La recherche web a échoué.");
      const updated = data.prospect as Prospect;
      setProspect(updated);
      onUpdated(updated);
      setEnrichSources(Array.isArray(data.sources) ? (data.sources as WebEnrichmentSource[]) : []);
      setEnrichNotice(
        typeof data.notice === "string"
          ? data.notice
          : data.generatedBy === "ia"
            ? "Résumé rédigé par l'IA à partir des pages web trouvées."
            : "",
      );
    } catch (err) {
      setEnrichError(err instanceof Error ? err.message : "La recherche web a échoué.");
    } finally {
      setEnriching(false);
    }
  }

  async function handleDelete() {
    if (!prospect) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/prospects/${prospect.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || "La suppression a échoué.");
      }
      onDeleted(prospect.id);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "La suppression a échoué.");
      setDeleting(false);
    }
  }

  async function copyText(text: string, kind: "email" | "whatsapp") {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setTimeout(() => setCopied((current) => (current === kind ? null : current)), 2000);
    } catch {
      setGenError("Copie impossible : votre navigateur a refusé l'accès au presse-papiers.");
    }
  }

  function updateDraft<K extends keyof DraftContent>(key: K, value: DraftContent[K]) {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function updateCustomInstructions(value: string) {
    const next = value.slice(0, MAX_DRAFT_INSTRUCTIONS_CHARS);
    setCustomInstructions(next);
    if (prospectId === null) return;
    try {
      if (next.trim()) window.localStorage.setItem(draftInstructionsKey(prospectId), next);
      else window.localStorage.removeItem(draftInstructionsKey(prospectId));
    } catch {
      // stockage local indisponible : les consignes restent utilisables pour la session
    }
  }

  /* ------------------------------- Dérivés -------------------------------- */
  const countryCode = profile?.countryCode || "33";
  const profileEmpty = profile
    ? [profile.companyName, profile.activity, profile.offer, profile.valueProps].every((v) => !v.trim())
    : false;

  const mailtoHref = draft && prospect ? buildMailto(prospect.email, draft.subject, draft.emailBody) : "";
  const gmailHref = draft && prospect ? buildGmailComposeUrl(prospect.email, draft.subject, draft.emailBody) : "";
  const emailUsable = Boolean(prospect && isValidEmail(prospect.email) && draft);
  const mailtoTooLong = mailtoHref.length > MAILTO_SAFE_LENGTH;
  const emailClipboard = draft ? `Objet : ${draft.subject}\n\n${draft.emailBody}` : "";

  const waLink = prospect && draft ? buildWhatsAppLink(prospect.phone, draft.whatsappMessage, countryCode) : null;
  const waUsable = Boolean(waLink && waLink.ok && draft);

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <button
        type="button"
        aria-label="Fermer le panneau"
        className="absolute inset-0 animate-fade-in cursor-default bg-slate-950/50 backdrop-blur-sm"
        onClick={onClose}
      />

      <aside
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={prospect ? `Fiche de ${prospect.name}` : "Fiche prospect"}
        className="relative flex h-full w-full animate-fade-up flex-col overflow-hidden bg-slate-50 shadow-[-24px_0_60px_-30px_rgba(15,23,42,0.45)] outline-none sm:max-w-[560px] sm:rounded-l-3xl xl:max-w-[620px]"
      >
        {/* En-tête */}
        <div className="relative shrink-0 border-b border-slate-900/[0.06] bg-white/95 px-4 py-4 backdrop-blur sm:px-6 sm:py-5">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-400/60 to-transparent"
          />
          <div className="flex items-start gap-3">
            {prospect ? (
              <span
                aria-hidden="true"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 text-sm font-bold uppercase tracking-wide text-white shadow-[0_12px_24px_-12px_rgba(99,102,241,0.9)] sm:h-12 sm:w-12 sm:text-base"
              >
                {initials(prospect.name)}
              </span>
            ) : (
              <span
                aria-hidden="true"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 sm:h-12 sm:w-12"
              >
                <Contact className="h-5 w-5" />
              </span>
            )}

            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-brand-600">Fiche prospect</p>
              <h2 className="mt-0.5 truncate font-display text-lg font-bold leading-tight tracking-tight text-slate-900 sm:text-xl">
                {prospect ? prospect.name : "Chargement…"}
              </h2>
              {prospect ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <StatusBadge status={prospect.status} size="sm" />
                  <Stars rating={prospect.rating} />
                  {prospect.city ? (
                    <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      {prospect.city}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>

            {prospect ? (
              <ExportMenu compact ids={[prospect.id]} className="shrink-0" />
            ) : null}

            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              className="-mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Contenu */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-slate-50/70 px-4 py-4 sm:px-6 sm:py-5">
          {loading && !prospect ? (
            <div className="space-y-3" role="status" aria-label="Chargement de la fiche">
              <Skeleton className="h-32 rounded-2xl" />
              <Skeleton className="h-56 rounded-2xl" />
              <Skeleton className="h-16 rounded-2xl" />
            </div>
          ) : loadError ? (
            <Card>
              <Alert tone="danger" title="Chargement impossible">
                {loadError}
              </Alert>
              <button type="button" className={btnSecondary + " mt-3"} onClick={() => void loadDetail(prospectId)}>
                Réessayer
              </button>
            </Card>
          ) : prospect ? (
            <>
              {editing ? (
                <Card>
                  <div className="mb-4 flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <h3 className="font-display text-base font-bold tracking-tight text-slate-900">
                      Modifier le prospect
                    </h3>
                  </div>
                  <ProspectForm
                    initial={prospectToInput(prospect)}
                    submitLabel="Enregistrer les modifications"
                    onSubmit={handleSaveProspect}
                    onCancel={() => {
                      setEditing(false);
                      setEditError("");
                    }}
                    busy={savingProspect}
                    error={editError}
                  />
                </Card>
              ) : (
                <>
                  {/* Coordonnées */}
                  <Card>
                    <div className="mb-3.5 flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                          <Contact className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <h3 className="font-display text-base font-bold tracking-tight text-slate-900">
                          Coordonnées &amp; suivi
                        </h3>
                      </div>
                      <button
                        type="button"
                        className={btnSecondary + " px-2.5 py-1.5 text-xs"}
                        onClick={() => {
                          setEditing(true);
                          setConfirmDelete(false);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Modifier
                      </button>
                    </div>

                    <dl className="grid gap-2.5 sm:grid-cols-2">
                      <InfoTile icon={Briefcase} label="Secteur">
                        {prospect.sector || <span className="font-normal text-slate-400">Non renseigné</span>}
                      </InfoTile>
                      <InfoTile icon={MapPin} label="Ville">
                        {prospect.city || <span className="font-normal text-slate-400">Non renseignée</span>}
                      </InfoTile>
                      <InfoTile icon={Mail} label="Email">
                        {prospect.email ? (
                          <span className="break-all">{prospect.email}</span>
                        ) : (
                          <span className="font-normal text-slate-400">Non renseigné</span>
                        )}
                      </InfoTile>
                      <InfoTile icon={Phone} label="Téléphone">
                        {prospect.phone ? (
                          <span className="tabular-nums">{prospect.phone}</span>
                        ) : (
                          <span className="font-normal text-slate-400">Non renseigné</span>
                        )}
                      </InfoTile>
                      <InfoTile icon={Tag} label="Source">
                        {prospect.source || <span className="font-normal text-slate-400">Non renseignée</span>}
                      </InfoTile>
                      <InfoTile icon={Sparkles} label="Note">
                        <span className="inline-flex items-center gap-1.5">
                          <Stars rating={prospect.rating} />
                          {prospect.rating ? (
                            <span className="text-xs font-normal text-slate-500">{prospect.rating}/5</span>
                          ) : null}
                        </span>
                      </InfoTile>
                      <InfoTile icon={Contact} label="Statut">
                        <StatusBadge status={prospect.status} size="sm" />
                      </InfoTile>
                      <InfoTile icon={CalendarDays} label="Ajouté le">
                        <span className="tabular-nums">{formatDate(prospect.createdAt)}</span>
                      </InfoTile>
                    </dl>

                    {editError ? (
                      <Alert tone="danger" className="mt-3">
                        {editError}
                      </Alert>
                    ) : null}
                  </Card>

                  {/* Résumé d'activité (recherche web Firecrawl) */}
                  <Card>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 ring-1 ring-sky-100">
                          <Globe className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <h3 className="font-display text-base font-bold tracking-tight text-slate-900">
                            Résumé d&apos;activité (web)
                          </h3>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            Recherche web Firecrawl, utilisé aussi par l&apos;IA pour personnaliser les messages.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleEnrich()}
                        disabled={enriching}
                        className={btnSecondary + " px-3 py-1.5 text-xs"}
                      >
                        {enriching ? (
                          <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {enriching
                          ? "Recherche en cours…"
                          : prospect.description
                            ? "Actualiser via le web"
                            : "Enrichir via le web"}
                      </button>
                    </div>

                    {prospect.description ? (
                      <p className="mt-3 whitespace-pre-line rounded-xl bg-sky-50/60 px-3.5 py-3 text-sm leading-relaxed text-slate-700 ring-1 ring-inset ring-sky-100">
                        {prospect.description}
                      </p>
                    ) : (
                      <p className="mt-3 rounded-xl border border-dashed border-slate-300 bg-white/70 px-3.5 py-4 text-xs leading-relaxed text-slate-500">
                        Aucun résumé pour l&apos;instant. Cliquez sur « Enrichir via le web » : Firecrawl recherche
                        les informations publiques sur cette entreprise, puis l&apos;IA rédige un court résumé de ses
                        activités.
                      </p>
                    )}

                    {enrichError ? (
                      <Alert tone="danger" className="mt-3">
                        {enrichError}
                      </Alert>
                    ) : null}
                    {enrichNotice ? (
                      <Alert tone="info" className="mt-3">
                        {enrichNotice}
                      </Alert>
                    ) : null}

                    {enrichSources.length > 0 ? (
                      <div className="mt-3">
                        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                          Sources consultées
                        </p>
                        <ul className="mt-1.5 space-y-1">
                          {enrichSources.map((source) => (
                            <li key={source.url} className="min-w-0">
                              <a
                                href={source.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex max-w-full items-center gap-1.5 text-xs font-medium text-brand-700 hover:underline"
                              >
                                <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span className="truncate">{source.title}</span>
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {prospect.description ? (
                      <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">
                        Résumé généré automatiquement à partir de pages publiques : vérifiez les informations
                        importantes avant de les utiliser.
                      </p>
                    ) : null}
                  </Card>

                  {/* Message */}
                  <Card>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 via-violet-600 to-fuchsia-500 text-white shadow-[0_8px_18px_-8px_rgba(139,92,246,0.9)]">
                          <WandSparkles className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <h3 className="font-display text-base font-bold tracking-tight text-slate-900">
                            Email &amp; WhatsApp
                          </h3>
                          {draft ? (
                            <span
                              className={cx(
                                "mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset",
                                SOURCE_STYLES[source],
                              )}
                            >
                              {SOURCE_LABELS[source]}
                            </span>
                          ) : (
                            <p className="mt-0.5 text-[11px] text-slate-500">Aucun brouillon pour l&apos;instant</p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleGenerate()}
                        disabled={generating}
                        className={draft ? btnSecondary + " px-3 py-1.5 text-xs" : btnPrimary}
                      >
                        {generating ? (
                          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Sparkles className="h-4 w-4" aria-hidden="true" />
                        )}
                        {generating ? "Rédaction en cours…" : draft ? "Régénérer avec l'IA" : "Rédiger avec l'IA"}
                      </button>
                    </div>

                    <div className="mt-4 rounded-2xl bg-slate-50 p-3.5 ring-1 ring-inset ring-slate-900/[0.06]">
                      <Field
                        label="Consignes de rédaction pour ce message (optionnel)"
                        htmlFor="draft-instructions"
                        hint={`${customInstructions.length}/${MAX_DRAFT_INSTRUCTIONS_CHARS} caractères — appliquées au prochain clic sur « Rédiger » ou « Régénérer ». Mémorisées pour ce prospect sur cet appareil.`}
                      >
                        <textarea
                          id="draft-instructions"
                          rows={2}
                          value={customInstructions}
                          onChange={(event) => updateCustomInstructions(event.target.value)}
                          maxLength={MAX_DRAFT_INSTRUCTIONS_CHARS}
                          placeholder="Ex. : va droit au but, 3 phrases max, ton chaleureux, parle uniquement de notre offre de formation en comptabilité."
                          className={inputBase + " leading-relaxed"}
                        />
                      </Field>
                      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                        Ces consignes cadrent l&apos;email et le message WhatsApp sans répéter tout votre profil. Elles
                        ne peuvent jamais autoriser l&apos;IA à inventer des informations.
                      </p>
                    </div>

                    {genError ? (
                      <Alert tone="danger" className="mt-4">
                        {genError}
                      </Alert>
                    ) : null}

                    {profileEmpty && !draft ? (
                      <Alert tone="warning" className="mt-4">
                        Votre{" "}
                        <Link href="/profil" className="font-semibold underline underline-offset-2">
                          profil entreprise
                        </Link>{" "}
                        est vide : complétez-le pour obtenir un message pertinent. L&apos;IA n&apos;utilisera que ce que
                        vous y aurez écrit.
                      </Alert>
                    ) : null}

                    {!draft ? (
                      <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white/70 px-4 py-7 text-center">
                        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                          <MailCheck className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <p className="mt-3 font-display text-sm font-bold text-slate-900">
                          Aucun message pour ce prospect
                        </p>
                        <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
                          Cliquez sur « Rédiger avec l&apos;IA » : l&apos;email et le message WhatsApp seront construits
                          à partir de votre profil, de vos instructions et de cette fiche uniquement.
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleGenerate()}
                          disabled={generating}
                          className={btnPrimary + " mt-4"}
                        >
                          {generating ? (
                            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <Sparkles className="h-4 w-4" aria-hidden="true" />
                          )}
                          {generating ? "Rédaction en cours…" : "Rédiger avec l'IA"}
                        </button>
                      </div>
                    ) : (
                      <div className="mt-4 space-y-5">
                        {source === "demo" ? (
                          <Alert
                            tone="warning"
                            title={genNotice ? "Gabarit de secours" : "Mode démo"}
                          >
                            {genNotice ? (
                              <>
                                {genNotice} Pour retrouver la rédaction par IA, ouvrez l&apos;onglet{" "}
                                <Link
                                  href="/assistant"
                                  className="font-semibold underline underline-offset-2"
                                >
                                  Assistant
                                </Link>{" "}
                                et cliquez sur « Modèle » pour choisir un autre modèle.
                              </>
                            ) : (
                              <>
                                Ce brouillon est un gabarit construit uniquement avec les champs de votre profil et de
                                cette fiche (sans rédaction par IA). Vérifiez le fournisseur IA dans{" "}
                                <code className="rounded bg-amber-100 px-1">.env.local</code> ou le modèle choisi dans
                                l&apos;onglet Assistant (bouton « Modèle »).
                              </>
                            )}
                          </Alert>
                        ) : null}

                        <Field label="Objet de l'email" htmlFor="draft-subject">
                          <input
                            id="draft-subject"
                            type="text"
                            value={draft.subject}
                            onChange={(e) => updateDraft("subject", e.target.value)}
                            maxLength={300}
                            className={inputBase}
                          />
                        </Field>

                        <Field
                          label="Email"
                          htmlFor="draft-email"
                          hint={`${draft.emailBody.length} caractères — modifiable librement avant l'envoi.`}
                        >
                          <textarea
                            id="draft-email"
                            rows={11}
                            value={draft.emailBody}
                            onChange={(e) => updateDraft("emailBody", e.target.value)}
                            maxLength={20000}
                            className={inputBase + " leading-relaxed"}
                          />
                        </Field>

                        {mailtoTooLong ? (
                          <Alert tone="warning">
                            Ce message est long : certains clients de messagerie tronquent les liens mailto. Si le
                            texte arrive incomplet, utilisez « Copier l&apos;email » et collez-le dans votre messagerie.
                          </Alert>
                        ) : null}

                        <div className="flex flex-wrap items-center gap-2">
                          {emailUsable ? (
                            <a href={mailtoHref} className={btnPrimary}>
                              <Mail className="h-4 w-4" aria-hidden="true" />
                              Ouvrir dans ma messagerie
                            </a>
                          ) : (
                            <button type="button" disabled className={btnPrimary}>
                              <Mail className="h-4 w-4" aria-hidden="true" />
                              Ouvrir dans ma messagerie
                            </button>
                          )}
                          {emailUsable ? (
                            <a href={gmailHref} target="_blank" rel="noopener noreferrer" className={btnSecondary}>
                              <Mail className="h-4 w-4" aria-hidden="true" />
                              Ouvrir dans Gmail
                            </a>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => void copyText(emailClipboard, "email")}
                            className={btnSecondary}
                          >
                            {copied === "email" ? (
                              <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                            ) : (
                              <Copy className="h-4 w-4" aria-hidden="true" />
                            )}
                            {copied === "email" ? "Email copié ✓" : "Copier l'email"}
                          </button>
                        </div>
                        {emailUsable && !mailtoTooLong ? (
                          <p className="text-xs text-slate-500">
                            Si « Ouvrir dans ma messagerie » ne réagit pas, votre ordinateur n&apos;a pas de messagerie
                            par défaut configurée : utilisez « Ouvrir dans Gmail » ou copiez l&apos;email.
                          </p>
                        ) : null}
                        {!prospect.email ? (
                          <p className="text-xs text-amber-700">
                            Aucune adresse email renseignée : ajoutez-en une via « Modifier » pour ouvrir le message
                            dans votre messagerie. Vous pouvez aussi copier le texte.
                          </p>
                        ) : !isValidEmail(prospect.email) ? (
                          <p className="text-xs text-amber-700">
                            L&apos;adresse email de ce prospect semble invalide : corrigez-la via « Modifier ».
                          </p>
                        ) : null}

                        <div className="border-t border-slate-900/[0.06] pt-5">
                          <Field
                            label="Message WhatsApp"
                            htmlFor="draft-whatsapp"
                            hint={`${draft.whatsappMessage.length} caractères — message court et naturel, sans mise en forme.`}
                          >
                            <textarea
                              id="draft-whatsapp"
                              rows={4}
                              value={draft.whatsappMessage}
                              onChange={(e) => updateDraft("whatsappMessage", e.target.value)}
                              maxLength={4000}
                              className={inputBase + " leading-relaxed"}
                            />
                          </Field>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {waUsable && waLink && waLink.ok ? (
                            <a href={waLink.url} target="_blank" rel="noopener noreferrer" className={btnWhatsApp}>
                              <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden="true">
                                <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2Zm0 18.15h-.01a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.25-8.24 2.2 0 4.27.86 5.83 2.42a8.18 8.18 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.24 8.23Zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.13-.16.24-.64.8-.79.97-.14.16-.29.18-.54.06-.25-.12-1.05-.39-1.99-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.01-.38.11-.5.11-.11.25-.29.37-.43.13-.15.17-.25.25-.41.08-.17.04-.31-.02-.43-.06-.12-.56-1.34-.76-1.84-.2-.48-.4-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.22.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.15-1.18-.06-.1-.23-.16-.48-.29Z" />
                              </svg>
                              Ouvrir WhatsApp
                            </a>
                          ) : (
                            <button type="button" disabled className={btnWhatsApp}>
                              Ouvrir WhatsApp
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void copyText(draft.whatsappMessage, "whatsapp")}
                            className={btnSecondary}
                          >
                            {copied === "whatsapp" ? (
                              <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                            ) : (
                              <Copy className="h-4 w-4" aria-hidden="true" />
                            )}
                            {copied === "whatsapp" ? "Message copié ✓" : "Copier le message"}
                          </button>
                        </div>
                        {waLink && !waLink.ok ? (
                          <p className="text-xs leading-relaxed text-amber-700">{waLink.reason}</p>
                        ) : waLink && waLink.ok ? (
                          <p className="text-xs leading-relaxed text-slate-500">
                            Lien WhatsApp : numéro{" "}
                            <span className="font-medium text-slate-700">{waLink.normalized}</span> (indicatif{" "}
                            {countryCode} défini dans le profil). Le message prérempli s&apos;ouvre dans WhatsApp Web ou
                            l&apos;application ; il reste à l&apos;envoyer manuellement.
                          </p>
                        ) : null}

                        {/* État d'enregistrement */}
                        <div
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2.5 text-xs ring-1 ring-inset ring-slate-900/[0.06]"
                          aria-live="polite"
                        >
                          {saveState === "saving" ? (
                            <span className="flex items-center gap-2 font-medium text-slate-600">
                              <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              Enregistrement du brouillon…
                            </span>
                          ) : saveState === "saved" ? (
                            <span className="flex items-center gap-1.5 font-medium text-emerald-700">
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              Brouillon enregistré ✓{draftUpdatedAt ? ` (${formatDateTime(draftUpdatedAt)})` : ""}
                            </span>
                          ) : saveState === "error" ? (
                            <span className="flex items-center gap-1.5 font-medium text-rose-700">
                              <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
                              {saveError || "Échec de l'enregistrement."}
                            </span>
                          ) : (
                            <span className="text-slate-500">
                              Les modifications du brouillon sont enregistrées automatiquement.
                            </span>
                          )}
                          {saveState === "error" && draft ? (
                            <button
                              type="button"
                              onClick={() => void saveDraftNow(prospect.id, draft)}
                              className={btnSecondary + " px-2.5 py-1 text-xs"}
                            >
                              Réessayer
                            </button>
                          ) : null}
                        </div>
                      </div>
                    )}
                  </Card>
                </>
              )}

              {/* Suppression */}
              {!editing ? (
                confirmDelete ? (
                  <div className="rounded-2xl bg-rose-50/80 p-4 ring-1 ring-inset ring-rose-200/80">
                    <div className="flex items-start gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                        <TriangleAlert className="h-[18px] w-[18px]" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm leading-relaxed text-rose-950">
                          Supprimer définitivement <strong className="font-semibold">{prospect.name}</strong> et son
                          brouillon ?
                        </p>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            className={btnSecondary + " px-3 py-1.5 text-xs"}
                            onClick={() => setConfirmDelete(false)}
                            disabled={deleting}
                          >
                            Annuler
                          </button>
                          <button
                            type="button"
                            className={btnDangerSolid + " px-3 py-1.5 text-xs"}
                            onClick={() => void handleDelete()}
                            disabled={deleting}
                          >
                            {deleting ? (
                              <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            {deleting ? "Suppression…" : "Supprimer définitivement"}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 ring-1 ring-inset ring-slate-900/[0.06]">
                    <p className="text-xs text-slate-500">Le brouillon associé est supprimé avec la fiche.</p>
                    <button
                      type="button"
                      className={btnDanger + " px-3 py-1.5 text-xs"}
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Supprimer le prospect
                    </button>
                  </div>
                )
              ) : null}
            </>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
