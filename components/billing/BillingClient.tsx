"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BadgeCheck,
  Check,
  Clock,
  CreditCard,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import { Badge, PageHeader, SectionHeading, Skeleton, cx } from "@/components/ui";
import { btnPrimary, btnSecondary, cardBase, inputBase, labelBase } from "@/lib/ui";
import { trackClientEvent } from "@/lib/analytics/client";

type PlanSlug = "trial" | "solo" | "pro" | "business";
type PaidPlan = "solo" | "pro" | "business";
type Period = "monthly" | "annual";

type PlanLimits = {
  prospects: number;
  drafts: number;
  enrichments: number;
  apifyRuns: number;
  j360Searches: number;
  j360MaxPages: number;
  aiCredits: number;
  whatsappEnabled: boolean;
};

type PlanDefinition = PlanLimits & {
  slug: PlanSlug;
  name: string;
  periodDays: number;
  amountXaf: string;
  annualAmountXaf: string | null;
};

type BillingSummary = {
  subscription: {
    plan: PlanSlug;
    planName: string;
    status: string;
    billingPeriod: string;
    active: boolean;
    isTrial: boolean;
    trialEndsAt: string | null;
    periodStart: string;
    periodEnd: string;
    daysLeft: number;
  };
  limits: PlanLimits;
  usage: {
    prospects: number;
    drafts: number;
    enrichments: number;
    apifyRuns: number;
    j360Searches: number;
    aiCredits: number;
  };
  periodStart: string;
  periodEnd: string;
  whatsappAccess?: boolean;
  whatsappAdmin?: boolean;
  unlimited?: boolean;
};

type BillingResponse = {
  billing: BillingSummary;
  plans: Record<PlanSlug, PlanDefinition>;
  saspayConfigured: boolean;
};

type PendingPayment = {
  intentId: number;
  paymentId: string | null;
  status: string;
  checkoutUrl?: string | null;
};

const PENDING_STORAGE_KEY = "afrilead_pending_payment_intent";

const PLAN_ORDER: PaidPlan[] = ["solo", "pro", "business"];

function formatXaf(value: string | number): string {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return `${value} FCFA`;
  return `${n.toLocaleString("fr-FR")} FCFA`;
}

function formatDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });
}

function usagePercent(used: number, limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) return 0;
  return Math.min(100, Math.round((used / limit) * 100));
}

function UsageBar({
  label,
  used,
  limit,
  suffix,
}: {
  label: string;
  used: number;
  limit: number;
  suffix?: string;
}) {
  const percent = usagePercent(used, limit);
  const tone = percent >= 100 ? "bg-rose-500" : percent >= 80 ? "bg-amber-500" : "bg-brand-500";
  return (
    <div>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-slate-700">{label}</span>
        <span className="tabular-nums text-slate-500">
          {used.toLocaleString("fr-FR")} / {limit.toLocaleString("fr-FR")}
          {suffix ? ` ${suffix}` : ""}
        </span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
        <div className={cx("h-full rounded-full transition-all", tone)} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function PlanCard({
  plan,
  period,
  current,
  selected,
  onChoose,
  disabled,
}: {
  plan: PlanDefinition;
  period: Period;
  current: boolean;
  selected: boolean;
  onChoose: () => void;
  disabled: boolean;
}) {
  const price = period === "annual" && plan.annualAmountXaf ? plan.annualAmountXaf : plan.amountXaf;
  const monthlyEquivalent =
    period === "annual" && plan.annualAmountXaf
      ? Math.round(Number(plan.annualAmountXaf) / 12)
      : null;
  return (
    <div
      className={cx(
        cardBase,
        "relative flex flex-col p-5 transition-all",
        selected ? "ring-2 ring-brand-500" : "hover:shadow-lift",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-600">Offre {plan.name}</p>
          <p className="mt-1.5 font-display text-2xl font-extrabold tracking-tight text-slate-900">
            {formatXaf(price)}
            <span className="ml-1 text-xs font-semibold text-slate-500">
              / {period === "annual" ? "an" : "30 jours"}
            </span>
          </p>
          {monthlyEquivalent !== null ? (
            <p className="mt-0.5 text-[11px] text-slate-500">
              soit {formatXaf(monthlyEquivalent)} / mois — 2 mois offerts
            </p>
          ) : (
            <p className="mt-0.5 text-[11px] text-slate-500">Sans prélèvement automatique</p>
          )}
        </div>
        {current ? <Badge tone="emerald">Offre actuelle</Badge> : null}
      </div>

      <ul className="mt-4 flex-1 space-y-2 text-[13px] text-slate-700">
        <li className="flex items-start gap-2">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
          <span>
            <strong>{plan.prospects.toLocaleString("fr-FR")}</strong> prospects
          </span>
        </li>
        <li className="flex items-start gap-2">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
          <span>
            <strong>{plan.aiCredits.toLocaleString("fr-FR")}</strong> crédits IA / 30 jours
          </span>
        </li>
        <li className="flex items-start gap-2">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
          <span>
            <strong>{plan.drafts.toLocaleString("fr-FR")}</strong> brouillons IA
          </span>
        </li>
        <li className="flex items-start gap-2">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
          <span>
            <strong>{plan.enrichments.toLocaleString("fr-FR")}</strong> enrichissements web
          </span>
        </li>
        <li className="flex items-start gap-2">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
          <span>
            <strong>{plan.apifyRuns.toLocaleString("fr-FR")}</strong> recherches prospects (Apify)
          </span>
        </li>
        <li className="flex items-start gap-2">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
          <span>
            <strong>{plan.j360Searches.toLocaleString("fr-FR")}</strong> recherches J360 · {plan.j360MaxPages} pages
            max
          </span>
        </li>
        <li className="flex items-start gap-2">
          {plan.whatsappEnabled ? (
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
          ) : (
            <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" aria-hidden="true" />
          )}
          <span className={plan.whatsappEnabled ? "" : "text-slate-400"}>
            Agent WhatsApp IA {plan.whatsappEnabled ? "inclus" : "non inclus"}
          </span>
        </li>
      </ul>

      <button
        type="button"
        onClick={onChoose}
        disabled={disabled}
        className={cx(selected ? btnPrimary : btnSecondary, "mt-5 w-full")}
      >
        {selected ? "Offre sélectionnée" : `Choisir ${plan.name}`}
      </button>
    </div>
  );
}

export default function BillingClient() {
  const [data, setData] = useState<BillingResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<PaidPlan>("solo");
  const [period, setPeriod] = useState<Period>("monthly");
  const [phone, setPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingPayment | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/billing", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? "Impossible de charger l'abonnement.");
      setData(json as BillingResponse);
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Impossible de charger l'abonnement.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const verifyPayment = useCallback(
    async (intentId: number) => {
      try {
        const res = await fetch(`/api/billing/payments/${intentId}`, { cache: "no-store" });
        const json = await res.json();
        if (!res.ok) {
          setFormError(json?.error ?? "Impossible de vérifier le paiement.");
          return;
        }
        if (json.status === "SUCCESS") {
          window.localStorage.removeItem(PENDING_STORAGE_KEY);
          setPending(null);
          setSuccessMessage("Paiement confirmé : votre abonnement est activé. Bonne prospection !");
          setFormError(null);
          await load();
          return;
        }
        setPending((current) => ({
          intentId,
          paymentId: json.paymentId ?? current?.paymentId ?? null,
          status: json.status ?? "PENDING",
          checkoutUrl: json.checkoutUrl ?? current?.checkoutUrl ?? null,
        }));
        if (json.status === "FAILED") {
          const reason = typeof json.failureReason === "string" ? json.failureReason.trim() : "";
          if (/non confirm/i.test(reason)) {
            setFormError(
              "Paiement non confirmé sur votre téléphone : la demande Mobile Money n'a pas été validée à temps. Vérifiez que votre compte est actif et dispose d'un solde suffisant, puis réessayez en validant la demande (code USSD / notification) dès son apparition.",
            );
          } else if (reason) {
            setFormError(`Le paiement a échoué : ${reason} Vous pouvez réessayer ou choisir un autre opérateur.`);
          } else {
            setFormError("Le paiement a échoué ou a été refusé. Vous pouvez réessayer.");
          }
        } else if (json.status === "CANCELLED") {
          setFormError("Le paiement a été annulé. Vous pouvez relancer un paiement.");
        }
        if (json.billing) setData((current) => (current ? { ...current, billing: json.billing } : current));
      } catch {
        setFormError("Vérification du paiement momentanément indisponible.");
      }
    },
    [load],
  );

  // Reprend un paiement en attente après un retour sur la page (ou un rechargement).
  useEffect(() => {
    const raw = window.localStorage.getItem(PENDING_STORAGE_KEY);
    if (!raw) return;
    try {
      const stored = JSON.parse(raw) as { intentId?: number };
      if (typeof stored.intentId === "number") {
        setPending({ intentId: stored.intentId, paymentId: null, status: "PENDING" });
        void verifyPayment(stored.intentId);
      }
    } catch {
      window.localStorage.removeItem(PENDING_STORAGE_KEY);
    }
  }, [verifyPayment]);

  // Suivi automatique du paiement Mobile Money toutes les 4 secondes.
  useEffect(() => {
    if (!pending || pending.status !== "PENDING") return;
    const timer = window.setInterval(() => {
      void verifyPayment(pending.intentId);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [pending, verifyPayment]);

  const billing = data?.billing;

  const selectedDefinition = useMemo(() => {
    if (!data) return null;
    return data.plans[selectedPlan];
  }, [data, selectedPlan]);

  const selectedAmount = useMemo(() => {
    if (!selectedDefinition) return "0.00";
    return period === "annual" && selectedDefinition.annualAmountXaf
      ? selectedDefinition.annualAmountXaf
      : selectedDefinition.amountXaf;
  }, [period, selectedDefinition]);

  async function handleCheckout() {
    if (submitting) return;
    setFormError(null);
    setSuccessMessage(null);
    const trimmedPhone = phone.trim();
    setSubmitting(true);
    trackClientEvent("checkout_clicked", { plan: selectedPlan, period });
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: selectedPlan, period, phone: trimmedPhone || undefined }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json?.error ?? "Le paiement n'a pas pu être initié.");
        return;
      }
      const nextPending: PendingPayment = {
        intentId: json.intentId,
        paymentId: json.paymentId ?? null,
        status: json.status ?? "PENDING",
        checkoutUrl: json.checkoutUrl ?? null,
      };
      window.localStorage.setItem(
        PENDING_STORAGE_KEY,
        JSON.stringify({ intentId: nextPending.intentId, paymentId: nextPending.paymentId }),
      );
      setPending(nextPending);
      if (nextPending.checkoutUrl) {
        window.location.assign(nextPending.checkoutUrl);
        return;
      }
      if (nextPending.status === "SUCCESS") {
        await verifyPayment(nextPending.intentId);
      }
    } catch {
      setFormError("Impossible de joindre le serveur de paiement. Réessayez.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRetry() {
    if (!pending || submitting) return;
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/billing/payments/${pending.intentId}/retry`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json?.error ?? "Impossible de relancer le paiement.");
        return;
      }
      const next: PendingPayment = {
        intentId: pending.intentId,
        paymentId: json.paymentId ?? pending.paymentId,
        status: "PENDING",
        checkoutUrl: json.checkoutUrl ?? null,
      };
      setPending(next);
      window.localStorage.setItem(
        PENDING_STORAGE_KEY,
        JSON.stringify({ intentId: next.intentId, paymentId: next.paymentId }),
      );
      if (next.checkoutUrl) window.location.assign(next.checkoutUrl);
    } catch {
      setFormError("Impossible de relancer le paiement pour le moment.");
    } finally {
      setSubmitting(false);
    }
  }

  function selectPlan(plan: PaidPlan) {
    setSelectedPlan(plan);
    setSuccessMessage(null);
    setFormError(null);
    window.setTimeout(() => {
      document.getElementById("paiement")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
  }

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true">
        <Skeleton className="h-24 w-full rounded-3xl" />
        <div className="grid gap-4 md:grid-cols-3">
          <Skeleton className="h-96 w-full rounded-2xl" />
          <Skeleton className="h-96 w-full rounded-2xl" />
          <Skeleton className="h-96 w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  if (loadError || !data || !billing) {
    return (
      <div className={cx(cardBase, "p-6")}>
        <p className="text-sm font-semibold text-rose-700">{loadError ?? "Abonnement indisponible."}</p>
        <button type="button" onClick={() => void load()} className={cx(btnSecondary, "mt-4")}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Réessayer
        </button>
      </div>
    );
  }

  const s = billing.subscription;
  const plan = billing.limits;

  return (
    <div className="space-y-6 lg:space-y-7">
      <PageHeader
        icon={CreditCard}
        eyebrow="Abonnement & crédits"
        title="Votre offre AfriLead"
        description="Paiement Mobile Money sécurisé par SasPay sur sa page de paiement hébergée (MTN MoMo et Orange Money Cameroun). Aucun prélèvement automatique : chaque paiement ouvre une nouvelle période."
        actions={
          <button type="button" onClick={() => void load()} className={btnSecondary}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Actualiser
          </button>
        }
      />

      {successMessage ? (
        <div className="flex items-start gap-3 rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-800 ring-1 ring-inset ring-emerald-200">
          <BadgeCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <p className="font-semibold">{successMessage}</p>
        </div>
      ) : null}

      {/* Offre actuelle + consommation */}
      <section className={cx(cardBase, "p-5 sm:p-6")}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-bold text-slate-900">{s.planName}</h2>
              {billing.unlimited ? (
                <Badge tone="emerald" icon={ShieldCheck}>
                  Accès administrateur — illimité
                </Badge>
              ) : s.active ? (
                <Badge tone={s.isTrial ? "amber" : "emerald"} icon={s.isTrial ? Clock : BadgeCheck}>
                  {s.isTrial ? `Essai — ${s.daysLeft} jour${s.daysLeft > 1 ? "s" : ""} restant${s.daysLeft > 1 ? "s" : ""}` : "Abonnement actif"}
                </Badge>
              ) : (
                <Badge tone="rose" icon={TriangleAlert}>
                  Essai / abonnement expiré
                </Badge>
              )}
            </div>
            <p className="mt-1.5 text-sm text-slate-600">
              {billing.unlimited
                ? "Votre compte bénéficie d'un accès illimité : aucune expiration, aucun plafond et aucun décompte de crédits, sur l'ensemble de l'application (prospection, IA, recherches, appels d'offres et WhatsApp)."
                : s.active
                  ? s.isTrial
                    ? `Essai Découverte jusqu'au ${formatDate(s.trialEndsAt ?? s.periodEnd)}.`
                    : `Période en cours jusqu'au ${formatDate(s.periodEnd)}${s.billingPeriod === "annual" ? " (paiement annuel, quotas par cycle de 30 jours)" : ""}.`
                  : "Votre période est terminée : choisissez une offre ci-dessous pour réactiver la prospection. Vos données restent conservées."}
            </p>
            {!s.active && !billing.unlimited ? (
              <p className="mt-2 text-xs font-semibold text-rose-700">
                Les ajouts, l&apos;IA, les recherches et les enrichissements sont bloqués jusqu&apos;à l&apos;activation d&apos;une offre.
              </p>
            ) : null}
          </div>
          {billing.unlimited ? (
            <div className="rounded-xl bg-emerald-50 px-4 py-3 text-xs text-emerald-800 ring-1 ring-inset ring-emerald-200">
              <p className="font-semibold">Aucun plafond</p>
              <p className="mt-1">Compteurs désactivés pour ce compte.</p>
              <p className="mt-1 text-[11px] text-emerald-700">Prospects, crédits IA, recherches et WhatsApp illimités.</p>
            </div>
          ) : (
            <div className="rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-600 ring-1 ring-inset ring-slate-200">
              <p className="font-semibold text-slate-800">Période de quotas</p>
              <p className="mt-1">
                {formatDate(billing.periodStart)} → {formatDate(billing.periodEnd)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">Réinitialisation automatique au prochain cycle.</p>
            </div>
          )}
        </div>

        {billing.unlimited ? (
          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-100 pt-5 text-sm text-slate-600">
            {["Prospects illimités", "Crédits IA illimités", "Brouillons & enrichissements illimités", "Recherches Apify & J360 illimitées", "Agent WhatsApp IA illimité"].map((item) => (
              <span key={item} className="inline-flex items-center gap-1.5 font-medium text-emerald-800">
                <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                {item}
              </span>
            ))}
          </div>
        ) : (
          <>
            <div className="mt-6 grid gap-x-8 gap-y-4 border-t border-slate-100 pt-5 sm:grid-cols-2 lg:grid-cols-3">
              <UsageBar label="Prospects" used={billing.usage.prospects} limit={plan.prospects} />
              <UsageBar label="Crédits IA" used={billing.usage.aiCredits} limit={plan.aiCredits} />
              <UsageBar label="Brouillons IA" used={billing.usage.drafts} limit={plan.drafts} />
              <UsageBar label="Enrichissements web" used={billing.usage.enrichments} limit={plan.enrichments} />
              <UsageBar label="Recherches Apify" used={billing.usage.apifyRuns} limit={plan.apifyRuns} />
              <UsageBar label="Recherches J360" used={billing.usage.j360Searches} limit={plan.j360Searches} />
            </div>
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-slate-500">
              <span>• 1 brouillon = 1 crédit IA</span>
              <span>• 1 message Nova = 1 crédit IA</span>
              <span>• 1 enrichissement = 2 crédits IA</span>
              <span>• Qualification IA = 1 crédit par candidat</span>
              <span>• J360 : {plan.j360MaxPages} page(s) max par recherche</span>
            </div>
          </>
        )}
      </section>

      {/* Choix de l'offre */}
      <section aria-labelledby="offres-title">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <SectionHeading
            id="offres-title"
            icon={Sparkles}
            title="Choisir une offre"
            description="Prix affichés en FCFA. Les frais SasPay sont pris en charge par AfriLead : vous payez exactement le montant indiqué."
          />
          <div className="inline-flex shrink-0 rounded-xl bg-slate-100 p-1 ring-1 ring-inset ring-slate-200">
            <button
              type="button"
              onClick={() => setPeriod("monthly")}
              className={cx(
                "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors",
                period === "monthly" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900",
              )}
            >
              Mensuel
            </button>
            <button
              type="button"
              onClick={() => setPeriod("annual")}
              className={cx(
                "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors",
                period === "annual" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900",
              )}
            >
              Annuel · 2 mois offerts
            </button>
          </div>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          {PLAN_ORDER.map((slug) => {
            const definition = data.plans[slug];
            return (
              <PlanCard
                key={slug}
                plan={definition}
                period={period}
                current={s.active && s.plan === slug}
                selected={selectedPlan === slug}
                onChoose={() => selectPlan(slug)}
                disabled={!data.saspayConfigured || submitting}
              />
            );
          })}
        </div>
        {!data.saspayConfigured ? (
          <p className="mt-3 text-xs font-semibold text-amber-700">
            Le paiement Mobile Money n&apos;est pas encore activé côté serveur. Contactez l&apos;administrateur.
          </p>
        ) : null}
      </section>

      {/* Formulaire de paiement */}
      <section id="paiement" className={cx(cardBase, "p-5 sm:p-6")} aria-labelledby="paiement-title">
        <SectionHeading
          id="paiement-title"
          icon={Smartphone}
          title="Payer avec Mobile Money"
          description="Vous allez être redirigé vers la page de paiement sécurisée SasPay pour choisir votre opérateur (MTN MoMo ou Orange Money Cameroun) et confirmer le paiement. L'abonnement n'est activé qu'après vérification réelle du paiement par SasPay."
        />

        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl bg-slate-50 px-3.5 py-3 text-xs leading-relaxed text-slate-600 ring-1 ring-inset ring-slate-200">
              <Wallet className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
              <span>
                Sur la page SasPay, sélectionnez <strong>MTN MoMo</strong> ou <strong>Orange Money</strong>, saisissez
                votre numéro puis validez la demande reçue sur votre téléphone. Vous serez ramené automatiquement ici
                après le paiement.
              </span>
            </div>

            <div>
              <label htmlFor="billing-phone" className={labelBase}>
                Numéro Mobile Money <span className="font-normal text-slate-400">(facultatif)</span>
              </label>
              <input
                id="billing-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="6 XX XX XX XX ou +237 6 XX XX XX XX"
                className={inputBase}
                disabled={submitting}
              />
              <p className="mt-1.5 text-xs text-slate-500">
                Si renseigné, ce numéro sera prérempli sur la page de paiement SasPay (vous pourrez le modifier).
              </p>
            </div>

            {formError ? (
              <div className="flex items-start gap-2 rounded-xl bg-rose-50 px-3.5 py-3 text-xs font-medium text-rose-700 ring-1 ring-inset ring-rose-200">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            ) : null}
          </div>

          <div className="flex flex-col rounded-2xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Récapitulatif</p>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-600">Offre</dt>
                <dd className="font-semibold text-slate-900">
                  {selectedDefinition?.name ?? selectedPlan}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-600">Durée</dt>
                <dd className="font-semibold text-slate-900">
                  {period === "annual" ? "12 mois" : "30 jours"}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-600">Paiement</dt>
                <dd className="font-semibold text-slate-900">Page sécurisée SasPay</dd>
              </div>
              <div className="flex justify-between gap-2 border-t border-slate-200 pt-2 text-base">
                <dt className="font-semibold text-slate-900">Total à payer</dt>
                <dd className="font-display font-extrabold text-brand-700">{formatXaf(selectedAmount)}</dd>
              </div>
            </dl>
            <button
              type="button"
              onClick={() => void handleCheckout()}
              disabled={submitting || !data.saspayConfigured}
              className={cx(btnPrimary, "mt-4 w-full")}
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Traitement…
                </>
              ) : (
                <>
                  <Smartphone className="h-4 w-4" aria-hidden="true" />
                  Payer {formatXaf(selectedAmount)}
                </>
              )}
            </button>
            <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
              Paiement traité sur la page sécurisée SasPay. Vérification du statut avant activation. Aucun prélèvement automatique.
            </p>
          </div>
        </div>

        {pending ? (
          <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-amber-900">
                    {pending.status === "PENDING"
                      ? "Paiement en attente de confirmation"
                      : pending.status === "FAILED"
                        ? "Paiement échoué"
                        : "Paiement annulé"}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-amber-800">
                    {pending.status === "PENDING"
                      ? "Terminez le paiement sur la page sécurisée SasPay (choix MTN MoMo / Orange Money et confirmation sur votre téléphone). Cette page se met à jour automatiquement dès que SasPay confirme le paiement."
                      : "Aucun accès n'a été activé. Vous pouvez relancer le paiement pour obtenir une nouvelle page de paiement SasPay."}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {pending.status === "PENDING" ? (
                  <>
                    {pending.checkoutUrl ? (
                      <a href={pending.checkoutUrl} className={btnPrimary}>
                        <CreditCard className="h-4 w-4" aria-hidden="true" />
                        Ouvrir la page de paiement
                      </a>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void handleRetry()}
                      disabled={submitting}
                      className={btnSecondary}
                    >
                      <Smartphone className="h-4 w-4" aria-hidden="true" />
                      Nouvelle session
                    </button>
                    <button
                      type="button"
                      onClick={() => void verifyPayment(pending.intentId)}
                      className={btnSecondary}
                    >
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      Vérifier maintenant
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleRetry()}
                    disabled={submitting}
                    className={btnPrimary}
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    )}
                    Réessayer le paiement
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
