"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Building2,
  Check,
  CircleCheck,
  Gauge,
  PenLine,
  Save,
  ShieldCheck,
  Target,
} from "lucide-react";
import { Field } from "./Field";
import { formatDateTime } from "@/lib/format";
import { btnPrimary, btnSecondary, cardBase, inputBase, textareaBase } from "@/lib/ui";
import { Alert, Badge, PageHeader, SectionHeading, Skeleton, Spinner, cx } from "@/components/ui";
import type { Profile } from "@/lib/types";

type FormState = {
  companyName: string;
  activity: string;
  offer: string;
  valueProps: string;
  zone: string;
  tone: string;
  website: string;
  email: string;
  phone: string;
  signature: string;
  countryCode: string;
};

const EMPTY: FormState = {
  companyName: "",
  activity: "",
  offer: "",
  valueProps: "",
  zone: "",
  tone: "",
  website: "",
  email: "",
  phone: "",
  signature: "",
  countryCode: "33",
};

function toForm(profile: Profile): FormState {
  return {
    companyName: profile.companyName,
    activity: profile.activity,
    offer: profile.offer,
    valueProps: profile.valueProps,
    zone: profile.zone,
    tone: profile.tone,
    website: profile.website,
    email: profile.email,
    phone: profile.phone,
    signature: profile.signature,
    countryCode: profile.countryCode || "33",
  };
}

const KEY_FIELDS = [
  "companyName",
  "activity",
  "offer",
  "valueProps",
  "zone",
  "tone",
  "signature",
] as const satisfies ReadonlyArray<keyof FormState>;

const KEY_FIELD_LABELS: Record<(typeof KEY_FIELDS)[number], string> = {
  companyName: "Nom de l'entreprise",
  activity: "Secteur d'activité",
  offer: "Offre / services",
  valueProps: "Arguments clés",
  zone: "Zone géographique",
  tone: "Ton souhaité",
  signature: "Signature",
};

const STATUS_DOT = {
  amber: "bg-amber-500",
  emerald: "bg-emerald-500",
  slate: "bg-slate-300",
} as const;

type StatusTone = keyof typeof STATUS_DOT;

function statusInfo(dirty: boolean, justSaved: boolean, updatedAt: string) {
  if (dirty) return { tone: "amber" as StatusTone, text: "Modifications non enregistrées" };
  if (justSaved) return { tone: "emerald" as StatusTone, text: "Profil enregistré ✓" };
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

export default function ProfileForm() {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [saved, setSaved] = useState<FormState>(EMPTY);
  const [updatedAt, setUpdatedAt] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/profile", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Impossible de charger le profil.");
        return (await res.json()) as Profile;
      })
      .then((profile) => {
        if (cancelled) return;
        const state = toForm(profile);
        setForm(state);
        setSaved(state);
        setUpdatedAt(profile.updatedAt);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message || "Impossible de charger le profil.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(saved), [form, saved]);

  const completion = useMemo(() => {
    const filled = KEY_FIELDS.filter((key) => form[key].trim().length > 0).length;
    return Math.round((filled / KEY_FIELDS.length) * 100);
  }, [form]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setJustSaved(false);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "L'enregistrement a échoué.");
      }
      const state = toForm(data as Profile);
      setForm(state);
      setSaved(state);
      setUpdatedAt((data as Profile).updatedAt);
      setJustSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "L'enregistrement a échoué.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Chargement du profil entreprise">
        <div className="flex items-start gap-4">
          <Skeleton className="hidden h-12 w-12 shrink-0 rounded-2xl sm:block" />
          <div className="w-full space-y-2.5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-7 w-64" />
            <Skeleton className="h-4 w-full max-w-2xl" />
          </div>
        </div>
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-6">
            <Skeleton className="h-80 rounded-2xl" />
            <Skeleton className="h-96 rounded-2xl" />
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
  const signaturePreview = form.signature.trim() || form.companyName.trim();

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <p className="sr-only" aria-live="polite">
        {status.text}
      </p>

      <PageHeader
        icon={Building2}
        eyebrow="Configuration"
        title="Profil entreprise"
        description={
          <>
            Ces informations sont la{" "}
            <strong className="font-semibold text-slate-700">seule source autorisée</strong> sur votre
            entreprise. L&apos;IA ne pourra rien affirmer d&apos;autre. Un champ vide est traité comme « non
            renseigné ».
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={completion === 100 ? "emerald" : "brand"} icon={Gauge}>
              {completion} % complété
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

          {/* Identité */}
          <section className={cx(cardBase, "p-5 sm:p-6 lg:p-7")}>
            <SectionHeading
              icon={Building2}
              title="Identité"
              description="Qui vous êtes et comment vous joindre."
            />
            <div className="mt-5 grid gap-5 sm:grid-cols-2">
              <Field
                label="Nom de l'entreprise"
                htmlFor="companyName"
                hint="Utilisé dans la signature et la présentation."
              >
                <input
                  id="companyName"
                  type="text"
                  value={form.companyName}
                  onChange={(e) => update("companyName", e.target.value)}
                  placeholder="Ex. Atelier Lumière"
                  maxLength={200}
                  className={inputBase}
                />
              </Field>
              <Field label="Secteur d'activité" htmlFor="activity" hint="En une courte phrase.">
                <input
                  id="activity"
                  type="text"
                  value={form.activity}
                  onChange={(e) => update("activity", e.target.value)}
                  placeholder="Ex. rénovation énergétique pour les commerces"
                  maxLength={300}
                  className={inputBase}
                />
              </Field>
              <Field label="Site web" htmlFor="website">
                <input
                  id="website"
                  type="text"
                  value={form.website}
                  onChange={(e) => update("website", e.target.value)}
                  placeholder="https://www.exemple.fr"
                  maxLength={300}
                  className={inputBase}
                />
              </Field>
              <Field
                label="Email de contact"
                htmlFor="email"
                hint="Si l'IA peut le mentionner (sinon laissez vide)."
              >
                <input
                  id="email"
                  type="email"
                  value={form.email}
                  onChange={(e) => update("email", e.target.value)}
                  placeholder="contact@exemple.fr"
                  maxLength={254}
                  className={inputBase}
                />
              </Field>
              <Field label="Téléphone de l'entreprise" htmlFor="phone">
                <input
                  id="phone"
                  type="tel"
                  value={form.phone}
                  onChange={(e) => update("phone", e.target.value)}
                  placeholder="01 23 45 67 89"
                  maxLength={50}
                  className={inputBase}
                />
              </Field>
              <Field
                label="Indicatif pays (WhatsApp)"
                htmlFor="countryCode"
                hint="Chiffres uniquement. 33 = France, 32 = Belgique, 41 = Suisse, 1 = Canada. Sert à transformer 06… en +33 6… pour wa.me."
              >
                <input
                  id="countryCode"
                  type="text"
                  inputMode="numeric"
                  value={form.countryCode}
                  onChange={(e) => update("countryCode", e.target.value.replace(/\D/g, "").slice(0, 4))}
                  placeholder="33"
                  maxLength={4}
                  className={inputBase + " max-w-32"}
                />
              </Field>
            </div>
          </section>

          {/* Offre & différenciation */}
          <section className={cx(cardBase, "p-5 sm:p-6 lg:p-7")}>
            <SectionHeading
              icon={Target}
              title="Offre & différenciation"
              description="Décrivez précisément ce que vous vendez et ce qui vous distingue. N'écrivez que des faits vérifiables : l'IA les reprendra tels quels."
            />
            <div className="mt-5 space-y-5">
              <Field
                label="Offre / services"
                htmlFor="offer"
                hint="Listez vos services ou produits, avec les modalités que vous pouvez afficher (ex. « devis gratuit », « intervention sous 48 h »)."
              >
                <textarea
                  id="offer"
                  rows={4}
                  value={form.offer}
                  onChange={(e) => update("offer", e.target.value)}
                  maxLength={4000}
                  placeholder="Ex. Audit et isolation des combles et murs pour les commerces et bureaux. Devis gratuit après visite technique."
                  className={textareaBase}
                />
              </Field>
              <Field
                label="Arguments clés / différenciation"
                htmlFor="valueProps"
                hint="Chiffres réels, labels, ancienneté, garanties… tout ce que vous pouvez prouver."
              >
                <textarea
                  id="valueProps"
                  rows={4}
                  value={form.valueProps}
                  onChange={(e) => update("valueProps", e.target.value)}
                  maxLength={4000}
                  placeholder="Ex. Entreprise créée en 2012, 12 salariés, certification RGE, 450 chantiers réalisés."
                  className={textareaBase}
                />
              </Field>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Zone géographique" htmlFor="zone" hint="Villes, départements ou région couverts.">
                  <input
                    id="zone"
                    type="text"
                    value={form.zone}
                    onChange={(e) => update("zone", e.target.value)}
                    placeholder="Ex. Lyon et sa métropole"
                    maxLength={300}
                    className={inputBase}
                  />
                </Field>
                <Field
                  label="Ton souhaité"
                  htmlFor="tone"
                  hint="Ex. professionnel et chaleureux, direct, institutionnel."
                >
                  <input
                    id="tone"
                    type="text"
                    value={form.tone}
                    onChange={(e) => update("tone", e.target.value)}
                    placeholder="Ex. professionnel, simple et chaleureux"
                    maxLength={200}
                    className={inputBase}
                  />
                </Field>
              </div>
            </div>
          </section>

          {/* Signature */}
          <section className={cx(cardBase, "p-5 sm:p-6 lg:p-7")}>
            <SectionHeading
              icon={PenLine}
              title="Signature des emails"
              description="Recopiée telle quelle en bas de l'email si l'option est activée dans les instructions."
            />
            <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,280px)]">
              <Field label="Votre signature" htmlFor="signature">
                <textarea
                  id="signature"
                  rows={4}
                  value={form.signature}
                  onChange={(e) => update("signature", e.target.value)}
                  maxLength={1000}
                  placeholder={"Camille Durand\nAtelier Lumière\n06 12 34 56 78 — contact@atelier-lumiere.fr"}
                  className={textareaBase}
                />
              </Field>
              <div className="flex flex-col rounded-xl bg-slate-50/80 p-4 ring-1 ring-inset ring-slate-200/80">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-slate-400">Aperçu</p>
                <p
                  className={cx(
                    "mt-2 flex-1 whitespace-pre-wrap break-words text-sm leading-relaxed",
                    signaturePreview ? "text-slate-700" : "italic text-slate-400",
                  )}
                >
                  {signaturePreview || "Votre signature apparaîtra ici."}
                </p>
                <p className="mt-3 border-t border-slate-200/80 pt-2 text-[11px] leading-relaxed text-slate-400">
                  Reprise telle quelle, sans ajout de l&apos;IA.
                </p>
              </div>
            </div>
          </section>

          {/* Barre d'enregistrement pour fenêtres étroites */}
          <div className="sticky bottom-4 z-10 rounded-2xl bg-white/95 p-3 shadow-lift ring-1 ring-slate-200 backdrop-blur xl:hidden">
            <div className="flex flex-col gap-3">
              <StatusLine tone={status.tone} text={status.text} />
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Link href="/instructions" className={cx(btnSecondary, "w-full sm:w-auto")}>
                  Étape suivante : instructions IA
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <button
                  type="submit"
                  className={cx(btnPrimary, "w-full sm:flex-1")}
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
                      Enregistrer le profil
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Colonne latérale (PC) */}
        <aside className="min-w-0 space-y-5 xl:sticky xl:top-6 xl:max-h-[calc(100dvh_-_3rem)] xl:overflow-y-auto xl:px-1 xl:pb-1">
          <section className={cx(cardBase, "hidden p-5 xl:block")} aria-label="Enregistrement du profil">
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
                  Enregistrer le profil
                </>
              )}
            </button>
            <Link href="/instructions" className={cx(btnSecondary, "mt-2 w-full")}>
              Étape suivante : instructions IA
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </section>

          <section className={cx(cardBase, "p-5")} aria-label="Complétude du profil">
            <div className="flex items-end justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
                  Complétude du profil
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500">Les champs que l&apos;IA utilise le plus.</p>
              </div>
              <span className="font-display text-xl font-bold leading-none tracking-tight text-slate-900 tabular-nums">
                {completion}
                <span className="ml-0.5 text-xs font-semibold text-slate-400">%</span>
              </span>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100 ring-1 ring-inset ring-slate-200/60">
              <div
                className="h-full rounded-full bg-gradient-to-r from-brand-500 via-violet-500 to-fuchsia-500 transition-all duration-500"
                style={{ width: `${completion}%` }}
              />
            </div>
            <ul className="mt-4 space-y-2">
              {KEY_FIELDS.map((key) => {
                const filled = form[key].trim().length > 0;
                return (
                  <li key={key} className="flex items-center gap-2 text-xs">
                    <span
                      aria-hidden="true"
                      className={cx(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded-full ring-1 ring-inset",
                        filled
                          ? "bg-emerald-50 text-emerald-600 ring-emerald-200"
                          : "bg-slate-50 text-slate-300 ring-slate-200",
                      )}
                    >
                      {filled ? (
                        <Check className="h-2.5 w-2.5" strokeWidth={3.2} />
                      ) : (
                        <span className="h-1 w-1 rounded-full bg-slate-300" />
                      )}
                    </span>
                    <span className={filled ? "text-slate-600" : "text-slate-400"}>
                      {KEY_FIELD_LABELS[key]}
                    </span>
                  </li>
                );
              })}
            </ul>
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
                Zéro invention
              </h2>
              <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-400">
                <li className="flex gap-2">
                  <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />
                  L&apos;IA n&apos;utilise que ce profil, vos instructions et la fiche du prospect.
                </li>
                <li className="flex gap-2">
                  <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />
                  Aucun chiffre, client, prix, délai ou besoin inventé.
                </li>
                <li className="flex gap-2">
                  <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />
                  Un champ vide reste « non renseigné » : l&apos;IA ne le complète pas.
                </li>
                <li className="flex gap-2">
                  <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />
                  Vous relisez et modifiez toujours le message avant l&apos;envoi.
                </li>
              </ul>
              <p className="mt-3.5 border-t border-white/10 pt-3 text-[11px] leading-relaxed text-slate-500">
                Plus votre profil est précis, plus les messages sont crédibles.
              </p>
            </div>
          </section>
        </aside>
      </div>
    </form>
  );
}
