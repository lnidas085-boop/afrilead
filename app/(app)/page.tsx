import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  Building2,
  CalendarCheck,
  CalendarDays,
  Check,
  ChevronRight,
  FileSearch,
  LayoutDashboard,
  PieChart,
  Rocket,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trophy,
  UserPlus,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { getPublicAiStatus } from "@/lib/ai";
import { requireUserId } from "@/lib/auth/current-user";
import { formatDate } from "@/lib/format";
import { countDrafts, getInstructions, getProfile, listProspects } from "@/lib/repo";
import {
  STATUSES,
  STATUS_DOTS,
  STATUS_STYLES,
  type Profile,
  type Prospect,
  type ProspectStatus,
} from "@/lib/types";
import { EmptyState, SectionHeading, Skeleton, StatCard, cx } from "@/components/ui";
import { btnPrimary, btnSecondary, cardBase, linkBase } from "@/lib/ui";

export const metadata = {
  title: "Tableau de bord — AfriLead",
  description:
    "Vue d'ensemble de votre prospection locale : pipeline, derniers prospects, configuration et assistant IA.",
};

const PROFILE_FIELDS: { key: keyof Profile; label: string }[] = [
  { key: "companyName", label: "Nom de l'entreprise" },
  { key: "activity", label: "Activité" },
  { key: "offer", label: "Offre / services" },
  { key: "valueProps", label: "Arguments clés" },
  { key: "zone", label: "Zone géographique" },
  { key: "tone", label: "Ton souhaité" },
  { key: "signature", label: "Signature" },
];

const AVATAR_TONES = [
  "from-brand-500 via-violet-500 to-fuchsia-500",
  "from-sky-500 via-brand-500 to-violet-600",
  "from-violet-500 via-purple-500 to-fuchsia-500",
  "from-fuchsia-500 via-rose-500 to-violet-500",
];

const EMPTY_COUNTS: Record<ProspectStatus, number> = {
  Nouveau: 0,
  "À contacter": 0,
  Contacté: 0,
  Relancé: 0,
  "Rendez-vous": 0,
  Client: 0,
  Perdu: 0,
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/* --------------------------------- Squelette ------------------------------- */

function DashboardSkeleton() {
  return (
    <div className="space-y-6 lg:space-y-7" aria-busy="true" aria-label="Chargement du tableau de bord">
      <Skeleton className="h-72 w-full rounded-3xl xl:h-64" />
      <div className="grid grid-cols-2 gap-3.5 sm:gap-4 xl:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div
            key={index}
            className="rounded-2xl bg-white p-5 shadow-card ring-1 ring-slate-900/[0.06]"
          >
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-3.5 h-8 w-14" />
            <Skeleton className="mt-3 h-3 w-28" />
          </div>
        ))}
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          <div className={cx(cardBase, "p-6")}>
            <Skeleton className="h-5 w-52" />
            <Skeleton className="mt-5 h-3 w-full rounded-full" />
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
              {[0, 1, 2, 3, 4, 5, 6].map((index) => (
                <Skeleton key={index} className="h-10 w-full rounded-xl" />
              ))}
            </div>
          </div>
          <div className={cx(cardBase, "p-6")}>
            <Skeleton className="h-5 w-60" />
            <div className="mt-5 space-y-3">
              {[0, 1, 2, 3].map((index) => (
                <Skeleton key={index} className="h-12 w-full rounded-xl" />
              ))}
            </div>
          </div>
        </div>
        <div className="min-w-0 space-y-5">
          <div className={cx(cardBase, "p-6")}>
            <Skeleton className="h-5 w-44" />
            <Skeleton className="mt-4 h-2 w-full rounded-full" />
            <div className="mt-4 space-y-2.5">
              {[0, 1, 2, 3].map((index) => (
                <Skeleton key={index} className="h-16 w-full rounded-2xl" />
              ))}
            </div>
          </div>
          <Skeleton className="h-52 w-full rounded-3xl" />
        </div>
      </div>
      <span className="sr-only">Chargement du tableau de bord…</span>
    </div>
  );
}

/* --------------------------------- Tableau --------------------------------- */

type SetupStep = {
  done: boolean;
  title: string;
  hint: string;
  cta: string;
  href: string;
  icon: LucideIcon;
};

function RecentProspects({ prospects }: { prospects: Prospect[] }) {
  return (
    <section className={cx(cardBase, "overflow-hidden")} aria-labelledby="recent-title">
      <div className="p-5 pb-4 sm:p-6 sm:pb-4">
        <SectionHeading
          id="recent-title"
          icon={Users}
          title="Derniers prospects mis à jour"
          description="Reprenez là où vous en étiez."
          action={
            <Link
              href="/prospects"
              className={cx(linkBase, "inline-flex items-center gap-1 text-xs")}
            >
              Tous les prospects
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          }
        />
      </div>

      {prospects.length === 0 ? (
        <EmptyState
          icon={UserPlus}
          title="Aucun prospect pour l'instant"
          description="Ajoutez votre premier prospect à la main, ou importez votre liste au format CSV pour démarrer votre prospection."
          className="pb-10 pt-5"
        >
          <Link href="/prospects" className={btnPrimary}>
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Ajouter un prospect
          </Link>
          <Link href="/prospects" className={btnSecondary}>
            Importer un CSV
          </Link>
        </EmptyState>
      ) : (
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {prospects.map((prospect) => (
            <li key={prospect.id}>
              <Link
                href="/prospects"
                className="group flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-slate-50/80 focus-visible:outline-none focus-visible:bg-brand-50/50 sm:px-6"
              >
                <span
                  aria-hidden="true"
                  className={cx(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-xs font-bold uppercase tracking-wide text-white ring-1 ring-inset ring-white/25",
                    AVATAR_TONES[Math.abs(prospect.id) % AVATAR_TONES.length],
                  )}
                >
                  {initials(prospect.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="truncate text-sm font-semibold text-slate-900 transition-colors group-hover:text-brand-700">
                      {prospect.name}
                    </span>
                    <span
                      className={cx(
                        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px] font-semibold leading-none ring-1 ring-inset",
                        STATUS_STYLES[prospect.status],
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cx("h-1.5 w-1.5 rounded-full", STATUS_DOTS[prospect.status])}
                      />
                      {prospect.status}
                    </span>
                  </span>
                  <span className="mt-1 block truncate text-xs text-slate-500">
                    {[prospect.sector, prospect.city].filter(Boolean).join(" · ") ||
                      "Secteur et ville non renseignés"}
                    {prospect.updatedAt ? ` · Mis à jour le ${formatDate(prospect.updatedAt)}` : ""}
                  </span>
                </span>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-slate-300 transition-all group-hover:translate-x-0.5 group-hover:text-brand-500"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

async function Dashboard() {
  await connection();

  const userId = await requireUserId();
  const profile = await getProfile(userId);
  const instructions = await getInstructions(userId);
  const prospects = await listProspects(userId);
  const draftCount = await countDrafts(userId);
  const ai = await getPublicAiStatus();

  const counts: Record<ProspectStatus, number> = { ...EMPTY_COUNTS };
  for (const prospect of prospects) {
    if (prospect.status in counts) counts[prospect.status] += 1;
  }
  const total = prospects.length;
  const toContact = counts.Nouveau + counts["À contacter"];
  const clients = counts.Client;
  const conversion = total > 0 ? Math.round((clients / total) * 100) : 0;

  const filledProfile = PROFILE_FIELDS.filter((field) => profile[field.key].trim().length > 0);
  const instructionsCustom =
    instructions.content.trim().length > 0 ||
    instructions.language !== "Français" ||
    instructions.emailLength !== "moyen" ||
    instructions.whatsappLength !== "court" ||
    !instructions.includeSignature;

  const steps: SetupStep[] = [
    {
      done: filledProfile.length === PROFILE_FIELDS.length,
      title: "Compléter le profil entreprise",
      hint: `${filledProfile.length} champ${filledProfile.length > 1 ? "s" : ""} clé${filledProfile.length > 1 ? "s" : ""} sur ${PROFILE_FIELDS.length} renseigné${filledProfile.length > 1 ? "s" : ""}. C'est la source de vérité de l'IA.`,
      cta: "Ouvrir le profil",
      href: "/profil",
      icon: Building2,
    },
    {
      done: instructionsCustom,
      title: "Personnaliser les instructions IA",
      hint: instructionsCustom
        ? "Vos consignes de rédaction sont prises en compte."
        : "Définissez le ton, la longueur des messages et la signature.",
      cta: "Configurer les instructions",
      href: "/instructions",
      icon: SlidersHorizontal,
    },
    {
      done: total > 0,
      title: "Ajouter vos prospects",
      hint:
        total > 0
          ? `${total} prospect${total > 1 ? "s" : ""} dans votre liste.`
          : "À la main ou par import CSV, en quelques secondes.",
      cta: "Gérer les prospects",
      href: "/prospects",
      icon: Users,
    },
    {
      done: draftCount > 0,
      title: "Générer un premier brouillon",
      hint:
        draftCount > 0
          ? `${draftCount} brouillon${draftCount > 1 ? "s" : ""} enregistré${draftCount > 1 ? "s" : ""}.`
          : "Email et message WhatsApp depuis la fiche d'un prospect.",
      cta: "Voir les prospects",
      href: "/prospects",
      icon: Sparkles,
    },
  ];
  const stepsDone = steps.filter((step) => step.done).length;

  const recentProspects = [...prospects]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 6);

  const todayLabel = capitalize(
    new Intl.DateTimeFormat("fr-FR", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date()),
  );
  const companyName = profile.companyName.trim();
  const activeStatuses = STATUSES.filter((status) => counts[status] > 0);

  return (
    <div className="space-y-6 lg:space-y-7">
      {/* Bandeau d'accueil */}
      <section className="relative animate-fade-up overflow-hidden rounded-3xl bg-ink-950 text-white shadow-lift">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 -top-28 h-80 w-80 rounded-full bg-brand-600/40 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 top-10 h-72 w-72 rounded-full bg-fuchsia-600/25 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="bg-grid-light pointer-events-none absolute inset-0 opacity-60"
        />
        <div className="relative flex flex-col gap-8 p-6 sm:p-8 xl:flex-row xl:items-end xl:justify-between xl:p-10">
          <div className="min-w-0 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full bg-white/[0.06] px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-[0.16em] text-brand-200 ring-1 ring-inset ring-white/10">
                <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" />
                Tableau de bord
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1.5 text-[11px] font-medium text-slate-300 ring-1 ring-inset ring-white/10">
                <CalendarDays className="h-3.5 w-3.5 text-brand-300" aria-hidden="true" />
                {todayLabel}
              </span>
            </div>

            <h1 className="mt-5 font-display text-[1.9rem] font-bold leading-[1.1] tracking-tight sm:text-4xl xl:text-[2.6rem]">
              {companyName ? (
                <>
                  Bonjour,{" "}
                  <span className="bg-gradient-to-r from-brand-200 via-violet-200 to-fuchsia-200 bg-clip-text text-transparent">
                    {companyName}
                  </span>
                </>
              ) : (
                "Bienvenue sur AfriLead"
              )}
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-300 sm:text-[15px]">
              Votre cockpit de prospection local : profil, instructions IA, prospects et appels
              d&apos;offres réunis au même endroit. L&apos;IA n&apos;utilise que vos données —
              zéro invention.
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-400">
              <span className="inline-flex items-center gap-2">
                <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                  {ai.configured ? (
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                  ) : null}
                  <span
                    className={cx(
                      "relative inline-flex h-2.5 w-2.5 rounded-full",
                      ai.configured ? "bg-emerald-400" : "bg-amber-400",
                    )}
                  />
                </span>
                {ai.configured ? (
                  <>
                    <span className="font-semibold text-slate-200">IA connectée</span>
                    <span
                      className="max-w-[180px] truncate rounded-md bg-white/10 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-300"
                      title={ai.model}
                    >
                      {ai.model}
                    </span>
                  </>
                ) : (
                  <span>
                    <span className="font-semibold text-slate-200">Mode démo</span> — aucune clé IA
                    configurée
                  </span>
                )}
              </span>
              <span className="hidden h-3.5 w-px bg-white/15 sm:block" aria-hidden="true" />
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-brand-300" aria-hidden="true" />
                Données stockées localement
              </span>
            </div>
          </div>

          <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row xl:flex-col">
            <Link
              href="/prospects"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-ink-950 shadow-[0_14px_30px_-14px_rgba(255,255,255,0.4)] transition-all duration-200 hover:bg-brand-50 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950 active:scale-[0.98]"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Ajouter un prospect
            </Link>
            <Link
              href="/assistant"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white/[0.06] px-4 py-2.5 text-sm font-semibold text-white ring-1 ring-inset ring-white/15 transition-all duration-200 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950 active:scale-[0.98]"
            >
              <Sparkles className="h-4 w-4 text-brand-200" aria-hidden="true" />
              Ouvrir l&apos;assistant IA
            </Link>
            <Link
              href="/appels-offres"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white/[0.06] px-4 py-2.5 text-sm font-semibold text-white ring-1 ring-inset ring-white/15 transition-all duration-200 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950 active:scale-[0.98]"
            >
              <FileSearch className="h-4 w-4 text-brand-200" aria-hidden="true" />
              Rechercher un appel d&apos;offres
            </Link>
          </div>
        </div>
      </section>

      {/* Indicateurs clés */}
      <section
        aria-label="Indicateurs clés"
        className="grid animate-fade-up grid-cols-2 gap-3.5 [animation-delay:80ms] sm:gap-4 xl:grid-cols-4"
      >
        <StatCard
          label="Prospects"
          value={total}
          hint={
            total > 0
              ? `${toContact} à contacter`
              : "Aucun prospect pour l'instant"
          }
          icon={Users}
          tone="brand"
        />
        <StatCard
          label="À contacter"
          value={toContact}
          hint="Statuts « Nouveau » et « À contacter »"
          icon={Target}
          tone="sky"
        />
        <StatCard
          label="Rendez-vous"
          value={counts["Rendez-vous"]}
          hint="Statut « Rendez-vous »"
          icon={CalendarCheck}
          tone="violet"
        />
        <StatCard
          label="Clients signés"
          value={clients}
          hint={total > 0 ? `${conversion} % de votre portefeuille` : "Statut « Client »"}
          icon={Trophy}
          tone="emerald"
        />
      </section>

      <div className="grid animate-fade-up gap-5 [animation-delay:140ms] xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        {/* Colonne principale */}
        <div className="min-w-0 space-y-5">
          <section className={cx(cardBase, "p-5 sm:p-6")} aria-labelledby="pipeline-title">
            <SectionHeading
              id="pipeline-title"
              icon={PieChart}
              title="Répartition du pipeline"
              description="Vos prospects par statut, en un coup d'œil."
              action={
                <Link
                  href="/prospects"
                  className={cx(linkBase, "inline-flex items-center gap-1 text-xs")}
                >
                  Voir les prospects
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              }
            />

            {total === 0 ? (
              <div className="mt-5 flex flex-col items-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-7 text-center">
                <p className="max-w-md text-sm leading-relaxed text-slate-500">
                  Ajoutez un prospect ou importez votre liste CSV pour visualiser la répartition de
                  votre pipeline par statut.
                </p>
                <Link href="/prospects" className={cx(btnPrimary, "mt-4")}>
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  Ajouter un prospect
                </Link>
              </div>
            ) : (
              <>
                <div
                  className="mt-5 flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-slate-100"
                  role="img"
                  aria-label={`Répartition de ${total} prospect${total > 1 ? "s" : ""} par statut`}
                >
                  {activeStatuses.map((status) => (
                    <span
                      key={status}
                      title={`${status} : ${counts[status]}`}
                      className={cx("h-full", STATUS_DOTS[status])}
                      style={{ width: `${(counts[status] / total) * 100}%` }}
                    />
                  ))}
                </div>

                <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                  {STATUSES.map((status) => {
                    const count = counts[status];
                    return (
                      <li
                        key={status}
                        className={cx(
                          "flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 ring-1",
                          count > 0
                            ? "bg-slate-50/80 ring-slate-200/70"
                            : "bg-white ring-slate-100",
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            aria-hidden="true"
                            className={cx("h-2 w-2 shrink-0 rounded-full", STATUS_DOTS[status])}
                          />
                          <span
                            className={cx(
                              "truncate text-xs font-medium",
                              count > 0 ? "text-slate-700" : "text-slate-400",
                            )}
                          >
                            {status}
                          </span>
                        </span>
                        <span
                          className={cx(
                            "text-sm font-bold tabular-nums",
                            count > 0 ? "text-slate-900" : "text-slate-300",
                          )}
                        >
                          {count}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </section>

          <RecentProspects prospects={recentProspects} />
        </div>

        {/* Colonne latérale */}
        <div className="min-w-0 space-y-5">
          <section className={cx(cardBase, "p-5 sm:p-6")} aria-labelledby="setup-title">
            <SectionHeading
              id="setup-title"
              icon={Rocket}
              title="Prêt à prospecter ?"
              description={`${stepsDone} étape${stepsDone > 1 ? "s" : ""} sur ${steps.length} franchie${stepsDone > 1 ? "s" : ""}.`}
            />
            <div
              className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-100"
              role="progressbar"
              aria-label="Progression de la configuration"
              aria-valuemin={0}
              aria-valuemax={steps.length}
              aria-valuenow={stepsDone}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-brand-500 via-violet-500 to-fuchsia-500 transition-all duration-500"
                style={{ width: `${(stepsDone / steps.length) * 100}%` }}
              />
            </div>

            <ul className="mt-4 space-y-2">
              {steps.map((step) => {
                const Icon = step.icon;
                if (step.done) {
                  return (
                    <li
                      key={step.title}
                      className="flex items-start gap-3 rounded-2xl bg-emerald-50/50 p-3 ring-1 ring-emerald-100"
                    >
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 ring-1 ring-emerald-200">
                        <Check className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-slate-700">
                          {step.title}
                          <span className="sr-only"> — terminé</span>
                        </p>
                        <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">
                          {step.hint}
                        </p>
                      </div>
                    </li>
                  );
                }
                return (
                  <li key={step.title}>
                    <Link
                      href={step.href}
                      className="group flex items-start gap-3 rounded-2xl bg-white p-3 ring-1 ring-slate-200/80 transition-all duration-200 hover:bg-brand-50/40 hover:ring-brand-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                    >
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-slate-500 ring-1 ring-slate-200 transition-colors group-hover:bg-white group-hover:text-brand-600 group-hover:ring-brand-200">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-2">
                          <span className="text-[13px] font-semibold text-slate-900 transition-colors group-hover:text-brand-700">
                            {step.title}
                            <span className="sr-only"> — à faire</span>
                          </span>
                          <ChevronRight
                            className="mt-0.5 h-4 w-4 shrink-0 text-slate-300 transition-all group-hover:translate-x-0.5 group-hover:text-brand-500"
                            aria-hidden="true"
                          />
                        </span>
                        <span className="mt-0.5 block text-[11.5px] leading-relaxed text-slate-500">
                          {step.hint}
                        </span>
                        <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-brand-600">
                          {step.cta}
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>

          <section
            className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-600 via-violet-600 to-fuchsia-600 p-5 text-white shadow-lift sm:p-6"
            aria-labelledby="assistant-title"
          >
            <div
              aria-hidden="true"
              className="bg-grid-light pointer-events-none absolute inset-0 opacity-40"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-white/15 blur-2xl"
            />
            <div className="relative">
              <div className="flex items-center justify-between gap-2">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-inset ring-white/25 backdrop-blur">
                  <Sparkles className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[10.5px] font-semibold ring-1 ring-inset ring-white/20">
                  {ai.configured ? (
                    <>
                      <Zap className="h-3 w-3" aria-hidden="true" />
                      IA connectée
                    </>
                  ) : (
                    <>
                      <Bot className="h-3 w-3" aria-hidden="true" />
                      Mode démo
                    </>
                  )}
                </span>
              </div>
              <h2
                id="assistant-title"
                className="mt-4 font-display text-xl font-bold tracking-tight"
              >
                Un doute sur votre prospection&nbsp;?
              </h2>
              <p className="mt-1.5 text-[13px] leading-relaxed text-white/80">
                Demandez à Nova quels prospects relancer, résumez votre profil ou rédigez un email —
                à partir de vos seules données.
              </p>
              <Link
                href="/assistant"
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-brand-800 shadow-[0_14px_30px_-14px_rgba(7,11,23,0.55)] transition-all duration-200 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-brand-600 active:scale-[0.98]"
              >
                Ouvrir l&apos;assistant
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}
