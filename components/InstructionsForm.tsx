"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  CircleCheck,
  FileText,
  Languages,
  Lightbulb,
  ListChecks,
  Mail,
  MessageCircle,
  PenLine,
  Plus,
  Ruler,
  Save,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { Field } from "./Field";
import { formatDateTime } from "@/lib/format";
import { btnPrimary, cardBase, labelBase, selectBase, textareaBase } from "@/lib/ui";
import { Alert, Badge, PageHeader, SectionHeading, Skeleton, Spinner, cx } from "@/components/ui";
import {
  EMAIL_LENGTHS,
  EMAIL_LENGTH_VALUES,
  WHATSAPP_LENGTHS,
  WHATSAPP_LENGTH_VALUES,
  type EmailLength,
  type Instructions,
  type WhatsappLength,
} from "@/lib/types";

type FormState = {
  content: string;
  emailLength: EmailLength;
  whatsappLength: WhatsappLength;
  includeSignature: boolean;
  language: string;
};

const EMPTY: FormState = {
  content: "",
  emailLength: "moyen",
  whatsappLength: "court",
  includeSignature: true,
  language: "Français",
};

const LANGUAGES = ["Français", "Anglais", "Espagnol", "Allemand", "Italien", "Portugais", "Néerlandais"];

const EXAMPLE_INSTRUCTIONS = [
  "Reste concis et va droit au but.",
  "Utilise un ton chaleureux et tutoie le prospect.",
  "Écris à la première personne du pluriel (« nous »).",
  "Ne propose pas de rendez-vous téléphonique : propose simplement de répondre à cet email.",
  "Termine le message WhatsApp par une question simple.",
  "Évite les superlatifs et les formules commerciales agressives.",
];

const STATUS_DOT = {
  amber: "bg-amber-500",
  emerald: "bg-emerald-500",
  slate: "bg-slate-300",
} as const;

type StatusTone = keyof typeof STATUS_DOT;

function statusInfo(dirty: boolean, justSaved: boolean, updatedAt: string) {
  if (dirty) return { tone: "amber" as StatusTone, text: "Modifications non enregistrées" };
  if (justSaved) return { tone: "emerald" as StatusTone, text: "Instructions enregistrées ✓" };
  if (updatedAt) {
    return { tone: "slate" as StatusTone, text: `Dernière mise à jour : ${formatDateTime(updatedAt)}` };
  }
  return { tone: "slate" as StatusTone, text: "Aucune modification en attente" };
}

function StatusLine({
  tone,
  text,
  className = "",
}: {
  tone: StatusTone;
  text: string;
  className?: string;
}) {
  return (
    <p className={cx("flex items-start gap-2 text-xs leading-relaxed", className)}>
      <span
        aria-hidden="true"
        className={cx("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", STATUS_DOT[tone])}
      />
      <span
        className={cx(
          tone === "amber"
            ? "font-medium text-amber-700"
            : tone === "emerald"
              ? "font-semibold text-emerald-700"
              : "text-slate-500",
        )}
      >
        {text}
      </span>
    </p>
  );
}

function toForm(data: Instructions): FormState {
  return {
    content: data.content,
    emailLength: data.emailLength,
    whatsappLength: data.whatsappLength,
    includeSignature: data.includeSignature,
    language: data.language || "Français",
  };
}

export default function InstructionsForm() {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [saved, setSaved] = useState<FormState>(EMPTY);
  const [updatedAt, setUpdatedAt] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/instructions", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Impossible de charger les instructions.");
        return (await res.json()) as Instructions;
      })
      .then((data) => {
        if (cancelled) return;
        const state = toForm(data);
        setForm(state);
        setSaved(state);
        setUpdatedAt(data.updatedAt);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message || "Impossible de charger les instructions.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(saved), [form, saved]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setJustSaved(false);
  }

  function addExample(example: string) {
    setForm((prev) => {
      const current = prev.content.trimEnd();
      if (current.split("\n").some((line) => line.trim() === "- " + example || line.trim() === example)) {
        return prev;
      }
      return { ...prev, content: (current ? current + "\n" : "") + "- " + example };
    });
    setJustSaved(false);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/instructions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "L'enregistrement a échoué.");
      const state = toForm(data as Instructions);
      setForm(state);
      setSaved(state);
      setUpdatedAt((data as Instructions).updatedAt);
      setJustSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "L'enregistrement a échoué.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Chargement des instructions IA">
        <div className="flex items-start gap-4">
          <Skeleton className="hidden h-12 w-12 shrink-0 rounded-2xl sm:block" />
          <div className="w-full space-y-2.5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-7 w-56" />
            <Skeleton className="h-4 w-full max-w-2xl" />
          </div>
        </div>
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-6">
            <Skeleton className="h-96 rounded-2xl" />
            <Skeleton className="h-64 rounded-2xl" />
          </div>
          <div className="hidden space-y-5 xl:block">
            <Skeleton className="h-44 rounded-2xl" />
            <Skeleton className="h-64 rounded-2xl" />
          </div>
        </div>
      </div>
    );
  }

  const status = statusInfo(dirty, justSaved, updatedAt);
  const emailOption = EMAIL_LENGTHS.find((option) => option.value === form.emailLength) ?? EMAIL_LENGTHS[1];
  const whatsappOption =
    WHATSAPP_LENGTHS.find((option) => option.value === form.whatsappLength) ?? WHATSAPP_LENGTHS[1];
  const lineCount = form.content.split("\n").filter((line) => line.trim().length > 0).length;
  const language = LANGUAGES.includes(form.language) ? form.language : "Français";

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <p className="sr-only" aria-live="polite">
        {status.text}
      </p>

      <PageHeader
        icon={SlidersHorizontal}
        eyebrow="Configuration"
        title="Instructions IA"
        description={
          <>
            Définissez comment l&apos;IA doit rédiger les emails et messages WhatsApp. Ces consignes
            s&apos;ajoutent aux règles de base, sans jamais pouvoir les contredire.
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="brand" icon={Mail}>
              Email {emailOption.label.toLowerCase()}
            </Badge>
            <Badge tone="violet" icon={MessageCircle}>
              WhatsApp {whatsappOption.label.toLowerCase()}
            </Badge>
            {dirty ? (
              <Badge tone="amber">Non enregistré</Badge>
            ) : justSaved ? (
              <Badge tone="emerald" icon={CircleCheck}>
                Enregistré
              </Badge>
            ) : null}
          </div>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
        <div className="min-w-0 space-y-6">
          {error ? (
            <Alert tone="danger" title="Une erreur est survenue">
              {error}
            </Alert>
          ) : null}

          {/* Consignes de rédaction */}
          <section className={cx(cardBase, "p-5 sm:p-6 lg:p-7")}>
            <SectionHeading
              icon={PenLine}
              title="Consignes de rédaction"
              description="Ce que l'IA doit respecter dans chaque email et chaque message WhatsApp."
              action={
                <Badge tone="slate" icon={ListChecks}>
                  {lineCount} consigne{lineCount > 1 ? "s" : ""}
                </Badge>
              }
            />
            <div className="mt-5">
              <Field
                label="Consignes spécifiques"
                htmlFor="content"
                hint="Rédigez librement, une consigne par ligne. L'IA les suit tant qu'elles ne l'obligent pas à inventer des faits."
              >
                <textarea
                  id="content"
                  rows={12}
                  value={form.content}
                  onChange={(e) => update("content", e.target.value)}
                  maxLength={8000}
                  placeholder={
                    "Ex.\n- Reste concis et va droit au but.\n- Propose uniquement un échange par email, sans appel téléphonique.\n- Termine le message WhatsApp par une question simple."
                  }
                  className={textareaBase}
                />
              </Field>
              <p className="mt-2 text-right text-xs tabular-nums text-slate-400">
                {form.content.length} / 8000 caractères
              </p>
            </div>
          </section>

          {/* Exemples de consignes */}
          <section className={cx(cardBase, "p-5 sm:p-6")}>
            <SectionHeading
              icon={Lightbulb}
              title="Exemples de consignes"
              description="Cliquez sur une suggestion pour l'ajouter à votre liste."
            />
            <div className="mt-4 flex flex-wrap gap-2">
              {EXAMPLE_INSTRUCTIONS.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => addExample(example)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-3 py-1.5 text-left text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-200 transition hover:bg-brand-50 hover:text-brand-700 hover:ring-brand-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                  {example}
                </button>
              ))}
            </div>
          </section>

          {/* Format des messages */}
          <section className={cx(cardBase, "p-5 sm:p-6 lg:p-7")}>
            <SectionHeading
              icon={Ruler}
              title="Format des messages"
              description="Des réglages simples appliqués à chaque génération."
            />

            <div className="mt-5 grid gap-6 lg:grid-cols-2">
              <fieldset>
                <legend className={labelBase}>Longueur de l&apos;email</legend>
                <div className="space-y-2">
                  {EMAIL_LENGTH_VALUES.map((value) => {
                    const option = EMAIL_LENGTHS.find((l) => l.value === value)!;
                    const checked = form.emailLength === value;
                    return (
                      <label
                        key={value}
                        className={cx(
                          "flex cursor-pointer items-start gap-3 rounded-xl p-3.5 text-sm ring-1 transition-all focus-within:ring-2 focus-within:ring-brand-500",
                          checked
                            ? "bg-gradient-to-br from-brand-50 to-violet-50/70 ring-brand-300"
                            : "bg-white ring-slate-200 hover:bg-slate-50 hover:ring-slate-300",
                        )}
                      >
                        <input
                          type="radio"
                          name="emailLength"
                          value={value}
                          checked={checked}
                          onChange={() => update("emailLength", value)}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-brand-600"
                        />
                        <span className="min-w-0 flex-1">
                          <span
                            className={cx(
                              "block font-semibold",
                              checked ? "text-brand-900" : "text-slate-900",
                            )}
                          >
                            {option.label}
                          </span>
                          <span className="mt-0.5 block text-xs text-slate-500">{option.hint}</span>
                        </span>
                        {checked ? (
                          <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                        ) : null}
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <fieldset>
                <legend className={labelBase}>Longueur du message WhatsApp</legend>
                <div className="space-y-2">
                  {WHATSAPP_LENGTH_VALUES.map((value) => {
                    const option = WHATSAPP_LENGTHS.find((l) => l.value === value)!;
                    const checked = form.whatsappLength === value;
                    return (
                      <label
                        key={value}
                        className={cx(
                          "flex cursor-pointer items-start gap-3 rounded-xl p-3.5 text-sm ring-1 transition-all focus-within:ring-2 focus-within:ring-brand-500",
                          checked
                            ? "bg-gradient-to-br from-violet-50 to-fuchsia-50/70 ring-violet-300"
                            : "bg-white ring-slate-200 hover:bg-slate-50 hover:ring-slate-300",
                        )}
                      >
                        <input
                          type="radio"
                          name="whatsappLength"
                          value={value}
                          checked={checked}
                          onChange={() => update("whatsappLength", value)}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-violet-600"
                        />
                        <span className="min-w-0 flex-1">
                          <span
                            className={cx(
                              "block font-semibold",
                              checked ? "text-violet-900" : "text-slate-900",
                            )}
                          >
                            {option.label}
                          </span>
                          <span className="mt-0.5 block text-xs text-slate-500">{option.hint}</span>
                        </span>
                        {checked ? (
                          <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-violet-600" aria-hidden="true" />
                        ) : null}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            </div>

            <div className="mt-6 grid gap-5 border-t border-slate-100 pt-6 sm:grid-cols-2">
              <Field
                label="Langue des messages"
                htmlFor="language"
                hint="Langue utilisée pour rédiger les emails et messages WhatsApp."
              >
                <select
                  id="language"
                  value={language}
                  onChange={(e) => update("language", e.target.value)}
                  className={selectBase}
                >
                  {LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </Field>

              <div>
                <p className={labelBase}>Signature</p>
                <label
                  htmlFor="includeSignature"
                  className={cx(
                    "flex cursor-pointer items-start gap-3 rounded-xl p-3.5 text-sm ring-1 transition-colors focus-within:ring-2 focus-within:ring-brand-500",
                    form.includeSignature
                      ? "bg-brand-50/60 ring-brand-200"
                      : "bg-white ring-slate-200 hover:bg-slate-50",
                  )}
                >
                  <input
                    id="includeSignature"
                    type="checkbox"
                    checked={form.includeSignature}
                    onChange={(e) => update("includeSignature", e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded accent-brand-600"
                  />
                  <span className="min-w-0">
                    <span className="block font-semibold text-slate-900">
                      Ajouter la signature aux emails
                    </span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">
                      Recopie la signature du profil entreprise (ou le nom de l&apos;entreprise s&apos;il
                      n&apos;y en a pas).
                    </span>
                  </span>
                </label>
              </div>
            </div>
          </section>

          {/* Barre d'enregistrement pour fenêtres étroites */}
          <div className="sticky bottom-4 z-10 rounded-2xl bg-white/95 p-3 shadow-lift ring-1 ring-slate-200 backdrop-blur xl:hidden">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <StatusLine tone={status.tone} text={status.text} />
              <button
                type="submit"
                className={cx(btnPrimary, "w-full sm:w-auto")}
                disabled={saving || !dirty}
                aria-busy={saving}
              >
                {saving ? (
                  <>
                    <Spinner className="h-4 w-4" />
                    Enregistrement…
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" aria-hidden="true" />
                    Enregistrer les instructions
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Colonne latérale (PC) */}
        <aside className="min-w-0 space-y-5 xl:sticky xl:top-6 xl:max-h-[calc(100dvh_-_3rem)] xl:overflow-y-auto xl:px-1 xl:pb-1">
          <section
            className={cx(cardBase, "hidden p-5 xl:block")}
            aria-label="Enregistrement des instructions"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">Enregistrement</h2>
              <span
                className={cx(
                  "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] ring-1 ring-inset",
                  dirty
                    ? "bg-amber-50 text-amber-700 ring-amber-200"
                    : "bg-emerald-50 text-emerald-700 ring-emerald-200",
                )}
              >
                {dirty ? "Modifié" : "À jour"}
              </span>
            </div>
            <StatusLine tone={status.tone} text={status.text} className="mt-2.5" />
            <button
              type="submit"
              className={cx(btnPrimary, "mt-4 w-full")}
              disabled={saving || !dirty}
              aria-busy={saving}
            >
              {saving ? (
                <>
                  <Spinner className="h-4 w-4" />
                  Enregistrement…
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  Enregistrer les instructions
                </>
              )}
            </button>
          </section>

          <section className={cx(cardBase, "p-5")} aria-label="Aperçu du format des messages">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold tracking-tight text-slate-900">
              <FileText className="h-4 w-4 text-brand-600" aria-hidden="true" />
              Aperçu du format
            </h2>
            <p className="mt-1 text-[11px] text-slate-500">Réglages actuellement sélectionnés.</p>
            <div className="mt-4 space-y-3.5">
              <div className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                  <Mail className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-slate-400">Email</p>
                  <p className="text-sm font-semibold text-slate-900">{emailOption.label}</p>
                  <p className="text-xs text-slate-500">{emailOption.hint}</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-600 ring-1 ring-violet-100">
                  <MessageCircle className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    WhatsApp
                  </p>
                  <p className="text-sm font-semibold text-slate-900">{whatsappOption.label}</p>
                  <p className="text-xs text-slate-500">{whatsappOption.hint}</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-slate-500 ring-1 ring-slate-200">
                  <Languages className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-slate-400">Langue</p>
                  <p className="text-sm font-semibold text-slate-900">{language}</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-slate-500 ring-1 ring-slate-200">
                  <PenLine className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Signature
                  </p>
                  <p className="text-sm font-semibold text-slate-900">
                    {form.includeSignature ? "Incluse dans les emails" : "Non incluse"}
                  </p>
                </div>
              </div>
            </div>
          </section>

          <section className="relative overflow-hidden rounded-2xl bg-ink-950 p-5 text-slate-300 shadow-lift ring-1 ring-white/10">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-brand-600/30 blur-2xl"
            />
            <div aria-hidden="true" className="bg-grid-light pointer-events-none absolute inset-0 opacity-40" />
            <div className="relative">
              <h2 className="flex items-center gap-2 font-display text-sm font-bold tracking-tight text-white">
                <ShieldCheck className="h-[18px] w-[18px] text-brand-300" aria-hidden="true" />
                Règles non modifiables
              </h2>
              <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-400">
                <li className="flex gap-2">
                  <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />
                  L&apos;IA n&apos;utilise que le profil entreprise, vos instructions et la fiche du prospect.
                </li>
                <li className="flex gap-2">
                  <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />
                  Aucun chiffre, client, prix, délai ou besoin inventé.
                </li>
                <li className="flex gap-2">
                  <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />
                  La note, la source et le statut du prospect ne sont jamais mentionnés dans les messages.
                </li>
                <li className="flex gap-2">
                  <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />
                  Vous relisez et modifiez toujours le brouillon avant l&apos;envoi.
                </li>
              </ul>
              <p className="mt-3.5 border-t border-white/10 pt-3 text-[11px] leading-relaxed text-slate-500">
                Ces garde-fous s&apos;appliquent à chaque génération, quelles que soient vos consignes.
              </p>
            </div>
          </section>
        </aside>
      </div>
    </form>
  );
}
