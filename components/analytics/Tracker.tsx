"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  buildClientEvent,
  getConsent,
  isTrackingDisabled,
  sendClientEvents,
  setConsent,
} from "@/lib/analytics/client";

type ConsentState = "loading" | "granted" | "denied" | "none";

/**
 * Tracker first-party (page views + séances) et bandeau de consentement.
 * - aucun cookie de suivi n'est posé tant que l'utilisateur n'a pas accepté ;
 * - les navigateurs marqués « ne pas suivre » (admin) ne sont jamais suivis.
 */
export default function Tracker() {
  const pathname = usePathname();
  const [consent, setConsentState] = useState<ConsentState>("loading");

  useEffect(() => {
    if (isTrackingDisabled()) {
      setConsentState("denied");
      return;
    }
    setConsentState(getConsent() ?? "none");
  }, []);

  useEffect(() => {
    if (consent !== "granted" || !pathname) return;
    if (pathname.startsWith("/api")) return;
    sendClientEvents([buildClientEvent("page_view", pathname)]);
  }, [pathname, consent]);

  if (consent !== "none") return null;

  function choose(value: "granted" | "denied") {
    setConsent(value);
    setConsentState(value);
  }

  return (
    <div
      role="dialog"
      aria-label="Préférence de mesure d'audience"
      className="no-print fixed inset-x-3 bottom-3 z-[80] mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white/95 p-4 text-slate-700 shadow-[0_24px_60px_-20px_rgba(15,23,42,0.45)] backdrop-blur-xl sm:inset-x-6 sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[13px] leading-relaxed text-slate-600">
          <span className="font-semibold text-slate-900">Statistiques anonymes.</span> Nous utilisons une mesure
          d&apos;audience interne (pages consultées, source de visite) pour améliorer AfriLead. Aucune donnée
          n&apos;est revendue ni partagée avec un tiers.
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => choose("denied")}
            className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-500 ring-1 ring-inset ring-slate-200 transition-colors hover:bg-slate-50 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          >
            Continuer sans statistiques
          </button>
          <button
            type="button"
            onClick={() => choose("granted")}
            className="rounded-xl bg-gradient-to-r from-brand-500 via-violet-500 to-fuchsia-500 px-4 py-2 text-xs font-bold text-white shadow-[0_10px_24px_-12px_rgba(139,92,246,0.9)] transition-all hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
          >
            Accepter
          </button>
        </div>
      </div>
    </div>
  );
}
