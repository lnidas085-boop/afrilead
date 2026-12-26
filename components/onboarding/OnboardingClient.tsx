"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  LoaderCircle,
  Rocket,
  ShieldCheck,
  Sparkles,
  Target,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { cx } from "@/components/ui";

type ProfileFields = {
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

type ProspectFields = {
  name: string;
  sector: string;
  city: string;
  email: string;
  phone: string;
};

const EMPTY_PROFILE: ProfileFields = {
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
  countryCode: "237",
};

const EMPTY_PROSPECT: ProspectFields = {
  name: "",
  sector: "",
  city: "",
  email: "",
  phone: "",
};

const STEPS: {
  short: string;
  title: string;
  description: string;
  icon: LucideIcon;
}[] = [
  {
    short: "Entreprise",
    title: "Parlez-nous de votre entreprise",
    description:
      "Ces informations sont la seule source autorisée sur votre activité : l'IA ne pourra rien inventer au-delà.",
    icon: Building2,
  },
  {
    short: "Offre",
    title: "Décrivez votre offre et votre ton",
    description:
      "Plus votre offre est précise, plus les emails et messages WhatsApp rédigés par l'IA seront crédibles.",
    icon: Target,
  },
  {
    short: "Prospect",
    title: "Ajoutez un premier prospect",
    description:
      "Un nom suffit pour démarrer. Vous pourrez compléter sa fiche, l'importer en CSV ou le générer avec la recherche IA plus tard.",
    icon: UserPlus,
  },
];

const TONE_SUGGESTIONS = [
  "Professionnel et chaleureux",
  "Direct et concis",
  "Institutionnel",
  "Simple et accessible",
];

const inputDark =
  "w-full rounded-xl border border-white/10 bg-white/[0.06] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 transition outline-none focus:border-brand-400 focus:bg-white/[0.09] focus:ring-2 focus:ring-brand-500/40";

function DarkField({
  label,
  htmlFor,
  hint,
  required,
  children,
  className,
}: {
  label: string;
  htmlFor: string;
  hint?: ReactNode;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1.5 flex items-center gap-1 text-[13px] font-semibold text-slate-200">
        {label}
        {required ? (
          <span className="text-rose-300" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      {children}
      {hint ? <p className="mt-1.5 text-[11.5px] leading-relaxed text-slate-400">{hint}</p> : null}
    </div>
  );
}

function Stepper({ step, onGoTo }: { step: number; onGoTo: (index: number) => void }) {
  return (
    <ol className="flex items-center gap-2 sm:gap-3" aria-label="Étapes de configuration">
      {STEPS.map((item, index) => {
        const active = index === step;
        const done = index < step;
        const Icon = item.icon;
        return (
          <li key={item.short} className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <button
              type="button"
              disabled={!done}
              onClick={() => done && onGoTo(index)}
              aria-current={active ? "step" : undefined}
              className={cx(
                "flex min-w-0 items-center gap-2 rounded-xl px-1.5 py-1 text-left transition-all duration-300 sm:gap-2.5 sm:px-2",
                done ? "cursor-pointer hover:bg-white/[0.06]" : "cursor-default",
              )}
            >
              <span
                className={cx(
                  "relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold transition-all duration-300 sm:h-10 sm:w-10",
                  active
                    ? "bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 text-white shadow-[0_10px_24px_-8px_rgba(139,92,246,0.9)] ring-2 ring-white/20"
                    : done
                      ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-inset ring-emerald-400/30"
                      : "bg-white/[0.05] text-slate-500 ring-1 ring-inset ring-white/10",
                )}
              >
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 -z-10 animate-ping rounded-xl bg-brand-500/30"
                  />
                ) : null}
                {done ? (
                  <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
                ) : (
                  <Icon className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
              <span className="hidden min-w-0 sm:block">
                <span
                  className={cx(
                    "block text-[10px] font-bold uppercase tracking-[0.14em] transition-colors",
                    active ? "text-brand-300" : done ? "text-emerald-300/80" : "text-slate-500",
                  )}
                >
                  Étape {index + 1}
                </span>
                <span
                  className={cx(
                    "block truncate text-xs font-semibold transition-colors",
                    active ? "text-white" : done ? "text-slate-300" : "text-slate-500",
                  )}
                >
                  {item.short}
                </span>
              </span>
            </button>
            {index < STEPS.length - 1 ? (
              <span className="relative h-1 min-w-3 flex-1 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
                <span
                  className={cx(
                    "absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-brand-400 to-fuchsia-400 transition-all duration-500 ease-out",
                    done ? "w-full" : "w-0",
                  )}
                />
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export default function OnboardingClient() {
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const [profile, setProfile] = useState<ProfileFields>(EMPTY_PROFILE);
  const [prospect, setProspect] = useState<ProspectFields>(EMPTY_PROSPECT);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/profile", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Impossible de charger votre profil.");
        return (await res.json()) as Partial<ProfileFields>;
      })
      .then((data) => {
        if (cancelled) return;
        setProfile((prev) => {
          const merged: ProfileFields = {
            ...prev,
            companyName: data.companyName ?? "",
            activity: data.activity ?? "",
            offer: data.offer ?? "",
            valueProps: data.valueProps ?? "",
            zone: data.zone ?? "",
            tone: data.tone ?? "",
            website: data.website ?? "",
            email: data.email ?? "",
            phone: data.phone ?? "",
            signature: data.signature ?? "",
            countryCode: data.countryCode ?? "237",
          };
          // Nouveau compte : l'indicatif par défaut est le Cameroun (+237).
          const isEmpty = !merged.companyName.trim() && !merged.activity.trim() && !merged.offer.trim();
          if (isEmpty && merged.countryCode === "33") merged.countryCode = "237";
          return merged;
        });
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message || "Impossible de charger votre profil.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => {
      window.location.assign("/");
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [done]);

  function updateProfile<K extends keyof ProfileFields>(key: K, value: ProfileFields[K]) {
    setProfile((prev) => ({ ...prev, [key]: value }));
    setError("");
  }

  function updateProspect<K extends keyof ProspectFields>(key: K, value: ProspectFields[K]) {
    setProspect((prev) => ({ ...prev, [key]: value }));
    setError("");
  }

  function validateStep(index: number): string {
    if (index === 0) {
      if (!profile.companyName.trim()) return "Renseignez le nom de votre entreprise ou de votre activité.";
      if (!profile.activity.trim()) return "Indiquez votre secteur d'activité en quelques mots.";
      if (profile.countryCode && !/^\d{1,4}$/.test(profile.countryCode.trim())) {
        return "L'indicatif pays ne doit contenir que des chiffres (ex. 237).";
      }
    }
    if (index === 1) {
      if (!profile.offer.trim()) return "Décrivez votre offre ou vos services en quelques lignes.";
    }
    return "";
  }

  async function saveProfile(): Promise<boolean> {
    const res = await fetch("/api/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profile),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      setError(data?.error || "L'enregistrement a échoué. Réessayez.");
      return false;
    }
    return true;
  }

  async function goNext() {
    if (saving) return;
    const message = validateStep(step);
    if (message) {
      setError(message);
      return;
    }
    setError("");
    if (step < 2) {
      setSaving(true);
      try {
        if (!(await saveProfile())) return;
        setDirection("forward");
        setStep((value) => Math.min(value + 1, 2));
      } catch {
        setError("Connexion impossible. Vérifiez votre réseau et réessayez.");
      } finally {
        setSaving(false);
      }
    }
  }

  function goBack() {
    if (saving || step === 0) return;
    setError("");
    setDirection("back");
    setStep((value) => Math.max(value - 1, 0));
  }

  function goTo(index: number) {
    if (saving || index >= step) return;
    setError("");
    setDirection("back");
    setStep(index);
  }

  async function finish(withProspect: boolean) {
    if (saving) return;
    const message = validateStep(step);
    if (message) {
      setError(message);
      return;
    }
    const name = prospect.name.trim();
    if (withProspect && !name) {
      setError("Saisissez le nom du prospect, ou passez cette étape.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      if (!(await saveProfile())) return;

      if (withProspect && name) {
        const res = await fetch("/api/prospects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            sector: prospect.sector,
            city: prospect.city,
            email: prospect.email,
            phone: prospect.phone,
            source: "Onboarding",
            rating: null,
            status: "Nouveau",
          }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          setError(data?.error || "Impossible d'ajouter le prospect. Vérifiez les champs saisis.");
          return;
        }
      }

      const res = await fetch("/api/onboarding", { method: "POST" });
      if (!res.ok) {
        setError("Impossible de finaliser la configuration. Réessayez.");
        return;
      }
      setDone(true);
    } catch {
      setError("Connexion impossible. Vérifiez votre réseau et réessayez.");
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (step < 2) void goNext();
    else void finish(true);
  }

  async function skipAll() {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/onboarding", { method: "POST" });
      if (!res.ok) {
        setError("Impossible de passer. Réessayez.");
        return;
      }
      window.location.assign("/");
    } catch {
      setError("Connexion impossible. Vérifiez votre réseau et réessayez.");
    } finally {
      setSaving(false);
    }
  }

  const current = STEPS[step];
  const StepIcon = current.icon;

  return (
    <main className="fixed inset-0 z-[60] overflow-y-auto bg-[#070b17] text-white">
      {/* Décor animé */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -left-28 -top-28 h-96 w-96 animate-float rounded-full bg-brand-600/30 blur-3xl" />
        <div
          className="absolute -right-24 top-1/3 h-80 w-80 animate-float rounded-full bg-fuchsia-600/20 blur-3xl"
          style={{ animationDelay: "-3s" }}
        />
        <div
          className="absolute bottom-[-6rem] left-1/3 h-72 w-72 animate-float rounded-full bg-violet-600/20 blur-3xl"
          style={{ animationDelay: "-5s" }}
        />
        <div className="bg-grid-light absolute inset-0 opacity-50" />
      </div>

      <div className="relative mx-auto flex min-h-full w-full max-w-3xl flex-col px-4 py-6 sm:px-6 sm:py-10">
        {/* Marque */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-[14px] bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 text-white shadow-[0_10px_24px_-8px_rgba(139,92,246,0.85)]">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="leading-tight">
              <span className="block font-display text-[17px] font-extrabold tracking-tight">
                Afri<span className="text-brand-300">Lead</span>
              </span>
              <span className="block text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                Cockpit commercial
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => void skipAll()}
            disabled={saving}
            className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-60"
          >
            Passer pour l&apos;instant
          </button>
        </header>

        {done ? (
          <section
            className="flex flex-1 flex-col items-center justify-center py-16 text-center"
            aria-live="polite"
          >
            <span className="flex h-20 w-20 animate-check-pop items-center justify-center rounded-3xl bg-gradient-to-br from-emerald-400 to-teal-500 text-white shadow-[0_20px_50px_-16px_rgba(16,185,129,0.8)]">
              <Check className="h-10 w-10" strokeWidth={3} aria-hidden="true" />
            </span>
            <h1 className="mt-7 font-display text-3xl font-bold tracking-tight sm:text-4xl">
              Tout est prêt&nbsp;!
            </h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-300">
              Votre espace AfriLead est configuré. Nous vous emmenons vers votre tableau de bord…
            </p>
            <span className="mt-6 inline-flex items-center gap-2 text-xs font-semibold text-brand-300">
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              Ouverture de votre espace
            </span>
          </section>
        ) : (
          <>
            <div className="mt-8 animate-fade-up sm:mt-10">
              <Stepper step={step} onGoTo={goTo} />
              <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-brand-400 via-violet-400 to-fuchsia-400 transition-all duration-700 ease-out"
                  style={{ width: `${((step + 1) / STEPS.length) * 100}%` }}
                />
              </div>
            </div>

            <form
              onSubmit={handleSubmit}
              noValidate
              className="mt-6 flex-1 animate-fade-up rounded-3xl border border-white/10 bg-white/[0.055] p-5 shadow-2xl backdrop-blur-xl sm:mt-8 sm:p-8"
              style={{ animationDelay: "90ms" }}
            >
              <div key={step} className={direction === "forward" ? "animate-step-forward" : "animate-step-back"}>
                <div className="flex items-start gap-4">
                  <span className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 text-white shadow-[0_12px_24px_-10px_rgba(99,102,241,0.8)] sm:flex">
                    <StepIcon className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-brand-300">
                      Étape {step + 1} sur {STEPS.length}
                    </p>
                    <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight sm:text-[1.7rem]">
                      {current.title}
                    </h1>
                    <p className="mt-2 text-[13.5px] leading-relaxed text-slate-300">
                      {current.description}
                    </p>
                  </div>
                </div>

                <div className="mt-7">
                  {loading ? (
                    <div className="flex items-center justify-center gap-2 py-14 text-sm text-slate-400">
                      <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Chargement de votre profil…
                    </div>
                  ) : step === 0 ? (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <DarkField label="Nom de l'entreprise" htmlFor="companyName" required hint="Utilisé dans la signature et la présentation.">
                        <input
                          id="companyName"
                          type="text"
                          value={profile.companyName}
                          onChange={(e) => updateProfile("companyName", e.target.value)}
                          placeholder="Ex. Atelier Lumière"
                          maxLength={200}
                          autoComplete="organization"
                          autoFocus
                          className={inputDark}
                        />
                      </DarkField>
                      <DarkField label="Secteur d'activité" htmlFor="activity" required hint="En une courte phrase.">
                        <input
                          id="activity"
                          type="text"
                          value={profile.activity}
                          onChange={(e) => updateProfile("activity", e.target.value)}
                          placeholder="Ex. services numériques pour les PME"
                          maxLength={300}
                          className={inputDark}
                        />
                      </DarkField>
                      <DarkField label="Zone géographique" htmlFor="zone" hint="Villes, régions ou pays couverts.">
                        <input
                          id="zone"
                          type="text"
                          value={profile.zone}
                          onChange={(e) => updateProfile("zone", e.target.value)}
                          placeholder="Ex. Douala et Yaoundé"
                          maxLength={300}
                          className={inputDark}
                        />
                      </DarkField>
                      <DarkField label="Site web" htmlFor="website">
                        <input
                          id="website"
                          type="text"
                          value={profile.website}
                          onChange={(e) => updateProfile("website", e.target.value)}
                          placeholder="https://www.exemple.cm"
                          maxLength={300}
                          className={inputDark}
                        />
                      </DarkField>
                      <DarkField label="Email de contact" htmlFor="email" hint="Si l'IA peut le mentionner (sinon laissez vide).">
                        <input
                          id="email"
                          type="email"
                          value={profile.email}
                          onChange={(e) => updateProfile("email", e.target.value)}
                          placeholder="contact@exemple.cm"
                          maxLength={254}
                          className={inputDark}
                        />
                      </DarkField>
                      <div className="grid grid-cols-[104px_minmax(0,1fr)] gap-3">
                        <DarkField label="Indicatif" htmlFor="countryCode" hint="Ex. 237">
                          <input
                            id="countryCode"
                            type="text"
                            inputMode="numeric"
                            value={profile.countryCode}
                            onChange={(e) =>
                              updateProfile("countryCode", e.target.value.replace(/\D/g, "").slice(0, 4))
                            }
                            placeholder="237"
                            maxLength={4}
                            className={inputDark}
                          />
                        </DarkField>
                        <DarkField label="Téléphone" htmlFor="phone">
                          <input
                            id="phone"
                            type="tel"
                            value={profile.phone}
                            onChange={(e) => updateProfile("phone", e.target.value)}
                            placeholder="+237 6 99 00 00 00"
                            maxLength={50}
                            className={inputDark}
                          />
                        </DarkField>
                      </div>
                    </div>
                  ) : step === 1 ? (
                    <div className="space-y-4">
                      <DarkField
                        label="Offre / services"
                        htmlFor="offer"
                        required
                        hint="Listez vos services ou produits et les modalités que vous pouvez afficher (ex. « devis gratuit », « intervention sous 48 h »)."
                      >
                        <textarea
                          id="offer"
                          rows={4}
                          value={profile.offer}
                          onChange={(e) => updateProfile("offer", e.target.value)}
                          maxLength={4000}
                          placeholder="Ex. Création de sites web et gestion de présence en ligne pour les PME. Devis gratuit sous 48 h."
                          autoFocus
                          className={cx(inputDark, "min-h-28 resize-y leading-relaxed")}
                        />
                      </DarkField>
                      <DarkField
                        label="Arguments clés / différenciation"
                        htmlFor="valueProps"
                        hint="Chiffres réels, ancienneté, garanties… tout ce que vous pouvez prouver."
                      >
                        <textarea
                          id="valueProps"
                          rows={3}
                          value={profile.valueProps}
                          onChange={(e) => updateProfile("valueProps", e.target.value)}
                          maxLength={4000}
                          placeholder="Ex. 8 ans d'expérience, 40 sites livrés, accompagnement inclus 3 mois."
                          className={cx(inputDark, "min-h-24 resize-y leading-relaxed")}
                        />
                      </DarkField>
                      <DarkField label="Ton souhaité" htmlFor="tone" hint="Choisissez une suggestion ou écrivez le vôtre.">
                        <input
                          id="tone"
                          type="text"
                          value={profile.tone}
                          onChange={(e) => updateProfile("tone", e.target.value)}
                          placeholder="Ex. professionnel, simple et chaleureux"
                          maxLength={200}
                          className={inputDark}
                        />
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {TONE_SUGGESTIONS.map((tone) => {
                            const selected = profile.tone === tone;
                            return (
                              <button
                                key={tone}
                                type="button"
                                onClick={() => updateProfile("tone", tone)}
                                aria-pressed={selected}
                                className={cx(
                                  "rounded-full px-3 py-1.5 text-[11.5px] font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400",
                                  selected
                                    ? "bg-brand-500 text-white shadow-[0_8px_18px_-8px_rgba(99,102,241,0.9)]"
                                    : "bg-white/[0.05] text-slate-300 ring-1 ring-inset ring-white/10 hover:bg-white/10 hover:text-white",
                                )}
                              >
                                {tone}
                              </button>
                            );
                          })}
                        </div>
                      </DarkField>
                      <DarkField
                        label="Signature des emails"
                        htmlFor="signature"
                        hint="Recopiée telle quelle en bas de l'email si l'option est activée."
                      >
                        <textarea
                          id="signature"
                          rows={3}
                          value={profile.signature}
                          onChange={(e) => updateProfile("signature", e.target.value)}
                          maxLength={1000}
                          placeholder={"Jean Mbarga\nAtelier Lumière\n+237 6 99 00 00 00 — contact@atelier-lumiere.cm"}
                          className={cx(inputDark, "min-h-24 resize-y leading-relaxed")}
                        />
                      </DarkField>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="grid gap-4 sm:grid-cols-2">
                        <DarkField label="Nom du prospect / de l'entreprise" htmlFor="prospectName">
                          <input
                            id="prospectName"
                            type="text"
                            value={prospect.name}
                            onChange={(e) => updateProspect("name", e.target.value)}
                            placeholder="Ex. Hôtel Étoile du Wouri"
                            maxLength={200}
                            autoFocus
                            className={inputDark}
                          />
                        </DarkField>
                        <DarkField label="Secteur" htmlFor="prospectSector">
                          <input
                            id="prospectSector"
                            type="text"
                            value={prospect.sector}
                            onChange={(e) => updateProspect("sector", e.target.value)}
                            placeholder="Ex. Hôtellerie"
                            maxLength={200}
                            className={inputDark}
                          />
                        </DarkField>
                        <DarkField label="Ville" htmlFor="prospectCity">
                          <input
                            id="prospectCity"
                            type="text"
                            value={prospect.city}
                            onChange={(e) => updateProspect("city", e.target.value)}
                            placeholder="Ex. Douala"
                            maxLength={150}
                            className={inputDark}
                          />
                        </DarkField>
                        <DarkField label="Téléphone" htmlFor="prospectPhone">
                          <input
                            id="prospectPhone"
                            type="tel"
                            value={prospect.phone}
                            onChange={(e) => updateProspect("phone", e.target.value)}
                            placeholder="+237 6 99 00 00 00"
                            maxLength={50}
                            className={inputDark}
                          />
                        </DarkField>
                        <DarkField label="Email" htmlFor="prospectEmail" className="sm:col-span-2">
                          <input
                            id="prospectEmail"
                            type="email"
                            value={prospect.email}
                            onChange={(e) => updateProspect("email", e.target.value)}
                            placeholder="direction@exemple.cm"
                            maxLength={254}
                            className={inputDark}
                          />
                        </DarkField>
                      </div>
                      <p className="flex items-start gap-2 rounded-xl bg-white/[0.04] px-3.5 py-3 text-[12px] leading-relaxed text-slate-400 ring-1 ring-inset ring-white/10">
                        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-300" aria-hidden="true" />
                        Ce prospect est enregistré uniquement dans votre espace. Vous pourrez le modifier ou
                        le supprimer à tout moment depuis la page Prospects.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {error ? (
                <p
                  role="alert"
                  className="mt-5 animate-fade-in rounded-xl bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] font-medium text-rose-200 ring-1 ring-inset ring-rose-400/25"
                >
                  {error}
                </p>
              ) : null}

              <div className="mt-7 flex flex-col-reverse gap-2.5 border-t border-white/10 pt-5 sm:flex-row sm:items-center sm:justify-between">
                {step > 0 ? (
                  <button
                    type="button"
                    onClick={goBack}
                    disabled={saving}
                    className="inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-50"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    Retour
                  </button>
                ) : (
                  <span className="hidden text-[11.5px] text-slate-500 sm:block">
                    {step + 1} / {STEPS.length}
                  </span>
                )}

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  {step === 2 ? (
                    <button
                      type="button"
                      onClick={() => void finish(false)}
                      disabled={saving || loading}
                      className="inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-50"
                    >
                      Passer cette étape
                    </button>
                  ) : null}
                  <button
                    type="submit"
                    disabled={saving || loading}
                    aria-busy={saving}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 px-5 py-2.5 text-sm font-bold text-white shadow-[0_14px_30px_-12px_rgba(139,92,246,0.9)] transition-all duration-200 hover:from-brand-400 hover:via-violet-400 hover:to-fuchsia-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#070b17] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-60"
                  >
                    {saving ? (
                      <>
                        <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Enregistrement…
                      </>
                    ) : step < 2 ? (
                      <>
                        Continuer
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </>
                    ) : (
                      <>
                        <Rocket className="h-4 w-4" aria-hidden="true" />
                        Terminer et ouvrir mon espace
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>

            <p className="mt-5 text-center text-[11.5px] leading-relaxed text-slate-500">
              Vous pourrez modifier ces informations à tout moment dans{" "}
              <span className="font-semibold text-slate-400">Profil entreprise</span> et{" "}
              <span className="font-semibold text-slate-400">Instructions IA</span>.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
