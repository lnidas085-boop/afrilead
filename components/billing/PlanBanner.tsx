"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight, Clock, Sparkles, TriangleAlert } from "lucide-react";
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
};

export default function PlanBanner() {
  const pathname = usePathname();
  const [summary, setSummary] = useState<Summary | null>(null);

  useEffect(() => {
    if (pathname === "/abonnement") return;
    let cancelled = false;
    fetch("/api/billing", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.billing) setSummary(data.billing as Summary);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  if (!summary || pathname === "/abonnement" || pathname.startsWith("/auth") || pathname.startsWith("/onboarding")) {
    return null;
  }

  const s = summary.subscription;
  const expired = !s.active;
  const trial = s.active && s.isTrial;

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
                ? `Essai ${s.planName} — ${s.daysLeft} jour${s.daysLeft > 1 ? "s" : ""} restant${s.daysLeft > 1 ? "s" : ""}`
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
