"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, Clock, ShieldCheck, Sparkles, TriangleAlert } from "lucide-react";
import { cx } from "@/components/ui";

type Summary = {
  subscription: {
    plan: string;
    planName: string;
    active: boolean;
    isTrial: boolean;
    daysLeft: number;
    periodEnd: string;
  };
  limits: { aiCredits: number };
  usage: { aiCredits: number };
  unlimited?: boolean;
};

export default function PlanBanner() {
  const pathname = usePathname();
  const [summary, setSummary] = useState<Summary | null>(null);
  const hidden =
    pathname === "/abonnement" ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/onboarding");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/billing", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.billing) setSummary(data.billing as Summary);
    } catch {
      // Le bandeau est informatif : on ignore les erreurs réseau ponctuelles.
    }
  }, []);

  useEffect(() => {
    if (hidden) return;
    void load();
    // Rafraîchit le décompte (changement de jour, expiration) sans recharger la page.
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [hidden, load, pathname]);

  if (!summary || hidden) {
    return null;
  }

  const s = summary.subscription;
  const unlimited = Boolean(summary.unlimited);
  const expired = !unlimited && !s.active;
  const trial = !unlimited && s.active && s.isTrial;

  if (unlimited) {
    return (
      <div className="no-print mb-5">
        <div className="flex flex-col gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-xs text-emerald-900 ring-1 ring-inset ring-emerald-200 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2 sm:items-center">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 sm:mt-0" aria-hidden="true" />
            <span className="font-semibold">Accès administrateur — illimité (aucun décompte d&apos;essai)</span>
          </div>
          <Link
            href="/abonnement"
            className="inline-flex shrink-0 items-center gap-1 self-start font-semibold text-emerald-800 underline-offset-4 hover:underline sm:self-auto"
          >
            Voir mon abonnement
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    );
  }

  const trialLabel =
    s.daysLeft <= 1
      ? `Essai ${s.planName} — dernier jour`
      : `Essai ${s.planName} — ${s.daysLeft} jours restants`;

  return (
    <div className="no-print mb-5">
      <div
        className={cx(
          "flex flex-col gap-2 rounded-2xl px-4 py-3 text-xs ring-1 ring-inset sm:flex-row sm:items-center sm:justify-between",
          expired
            ? "bg-rose-50 text-rose-800 ring-rose-200"
            : trial
              ? "bg-amber-50 text-amber-900 ring-amber-200"
              : "bg-white text-slate-700 ring-slate-200",
        )}
      >
        <div className="flex items-start gap-2 sm:items-center">
          {expired ? (
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 sm:mt-0" aria-hidden="true" />
          ) : trial ? (
            <Clock className="mt-0.5 h-4 w-4 shrink-0 sm:mt-0" aria-hidden="true" />
          ) : (
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand-600 sm:mt-0" aria-hidden="true" />
          )}
          <span className="font-semibold">
            {expired
              ? `Votre ${s.isTrial ? "essai" : "abonnement"} ${s.planName} est expiré : les actions sont bloquées.`
              : trial
                ? trialLabel
                : `Offre ${s.planName} active`}
          </span>
          {!expired ? (
            <span className="hidden text-slate-500 sm:inline">
              · Crédits IA : {summary.usage.aiCredits}/{summary.limits.aiCredits}
            </span>
          ) : null}
        </div>
        <Link
          href="/abonnement"
          className={cx(
            "inline-flex shrink-0 items-center gap-1 self-start font-semibold underline-offset-4 hover:underline sm:self-auto",
            expired ? "text-rose-800" : "text-brand-700",
          )}
        >
          {expired ? "Réactiver mon accès" : "Gérer mon abonnement"}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
