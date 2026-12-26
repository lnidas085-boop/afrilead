"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Building2,
  CreditCard,
  FileSearch,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { cx } from "@/components/ui";
import { authClient } from "@/lib/auth/client";

type NavItem = {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
  chip?: string;
};

const GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: "Espace de travail",
    items: [
      { href: "/", label: "Tableau de bord", description: "Vue d'ensemble", icon: LayoutDashboard },
      { href: "/prospects", label: "Prospects", description: "Tableau et import CSV", icon: Users },
      { href: "/recherche", label: "Recherche", description: "Agent IA via Apify", icon: Search, chip: "IA" },
      { href: "/whatsapp", label: "WhatsApp IA", description: "Agent autonome WhatsApp", icon: MessageCircle, chip: "IA" },
      { href: "/appels-offres", label: "Appels d'offres", description: "BOAMP et analyse PDF", icon: FileSearch, chip: "BETA" },
      { href: "/assistant", label: "Assistant IA", description: "Chat et conseils", icon: Sparkles, chip: "IA" },
    ],
  },
  {
    title: "Configuration",
    items: [
      { href: "/profil", label: "Profil entreprise", description: "La source de vérité", icon: Building2 },
      { href: "/instructions", label: "Instructions IA", description: "Ton, style, règles", icon: SlidersHorizontal },
      { href: "/abonnement", label: "Abonnement & crédits", description: "Offres, quotas, paiement", icon: CreditCard },
    ],
  },
];

type AiStatus = { configured: boolean; model: string };

function visibleGroups(whatsappAllowed: boolean): { title: string; items: NavItem[] }[] {
  return GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => item.href !== "/whatsapp" || whatsappAllowed),
  }));
}

function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}

function Brand({ onDark = true, onClick }: { onDark?: boolean; onClick?: () => void }) {
  return (
    <Link
      href="/"
      onClick={onClick}
      aria-label="AfriLead — retour au tableau de bord"
      className={cx(
        "group flex items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2",
        onDark ? "focus-visible:ring-offset-ink-950" : "focus-visible:ring-offset-white",
      )}
    >
      <span className="relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-[14px] bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 text-white shadow-[0_10px_24px_-8px_rgba(139,92,246,0.85)] transition-transform duration-300 group-hover:scale-105">
        <Sparkles className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
      </span>
      <span className="leading-tight">
        <span
          className={cx(
            "block font-display text-[17px] font-extrabold tracking-tight",
            onDark ? "text-white" : "text-slate-900",
          )}
        >
          Afri
          <span className={onDark ? "text-brand-300" : "text-gradient"}>Lead</span>
        </span>
        <span
          className={cx(
            "block text-[10px] font-semibold uppercase tracking-[0.2em]",
            onDark ? "text-slate-500" : "text-slate-400",
          )}
        >
          Cockpit commercial
        </span>
      </span>
    </Link>
  );
}

function NavLinks({
  pathname,
  onNavigate,
  whatsappAllowed,
}: {
  pathname: string;
  onNavigate?: () => void;
  whatsappAllowed: boolean;
}) {
  return (
    <div className="space-y-7">
      {visibleGroups(whatsappAllowed).map((group) => (
        <div key={group.title}>
          <p className="mb-2 px-3 text-[10.5px] font-bold uppercase tracking-[0.16em] text-slate-500">
            {group.title}
          </p>
          <ul className="space-y-1">
            {group.items.map((item) => {
              const active = isActivePath(pathname, item.href);
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cx(
                      "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400",
                      active
                        ? "bg-white/[0.08] text-white ring-1 ring-inset ring-white/10"
                        : "text-slate-400 hover:bg-white/[0.05] hover:text-slate-100",
                    )}
                  >
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute -left-4 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-gradient-to-b from-brand-300 to-fuchsia-400"
                      />
                    ) : null}
                    <span
                      className={cx(
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors",
                        active
                          ? "bg-gradient-to-br from-brand-500/30 to-fuchsia-500/20 text-brand-200 ring-1 ring-white/10"
                          : "bg-white/[0.04] text-slate-400 ring-1 ring-white/[0.06] group-hover:text-slate-200",
                      )}
                    >
                      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-sm font-semibold">
                        {item.label}
                        {item.chip ? (
                          <span className="rounded-md bg-gradient-to-r from-brand-500 to-fuchsia-500 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">
                            {item.chip}
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-slate-500">
                        {item.description}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function AiStatusCard({ status }: { status: AiStatus | null }) {
  return (
    <div className="rounded-2xl bg-white/[0.05] p-3.5 ring-1 ring-inset ring-white/10 backdrop-blur">
      <div className="flex items-center gap-2.5">
        <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
          {status?.configured ? (
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
          ) : null}
          <span
            className={cx(
              "relative inline-flex h-2.5 w-2.5 rounded-full",
              status === null ? "bg-slate-500" : status.configured ? "bg-emerald-400" : "bg-amber-400",
            )}
          />
        </span>
        <p className="min-w-0 text-xs font-semibold text-slate-100">
          {status === null ? "Vérification de l'IA…" : status.configured ? "IA connectée" : "Mode démo"}
        </p>
        {status?.configured ? (
          <span
            className="ml-auto max-w-[110px] truncate rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-slate-300"
            title={status.model}
          >
            {status.model}
          </span>
        ) : null}
      </div>
      <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
        {status === null
          ? "Chargement de l'état de la configuration…"
          : status.configured
            ? "Emails, messages et réponses du chat rédigés par le modèle configuré."
            : "Aucun fournisseur IA disponible : brouillons et chat utilisent l'extraction locale, sans IA."}
      </p>
      <p className="mt-2.5 flex items-start gap-1.5 border-t border-white/[0.08] pt-2.5 text-[10.5px] leading-relaxed text-slate-500">
        <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0 text-brand-300" aria-hidden="true" />
        Zéro invention : l&apos;IA n&apos;utilise que votre profil, vos instructions et vos fiches.
      </p>
    </div>
  );
}

function SignOutButton({ onDone }: { onDone?: () => void }) {
  const [pending, setPending] = useState(false);

  async function handleSignOut() {
    if (pending) return;
    setPending(true);
    try {
      await authClient.signOut();
    } catch {
      // Even if the request fails, redirecting to the sign-in page will re-check the session.
    }
    onDone?.();
    window.location.assign("/auth/sign-in");
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={pending}
      className="flex w-full items-center justify-center gap-2 rounded-xl bg-white/[0.04] px-3 py-2.5 text-xs font-semibold text-slate-300 ring-1 ring-inset ring-white/10 transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-60"
    >
      <LogOut className="h-4 w-4" aria-hidden="true" />
      {pending ? "Déconnexion…" : "Se déconnecter"}
    </button>
  );
}

export default function Nav() {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [whatsappAllowed, setWhatsappAllowed] = useState(false);
  const isAuthPage = pathname.startsWith("/auth") || pathname.startsWith("/onboarding");

  useEffect(() => {
    if (isAuthPage) return;
    let cancelled = false;
    fetch("/api/billing", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.billing) return;
        setWhatsappAllowed(
          typeof data.billing.whatsappAccess === "boolean"
            ? data.billing.whatsappAccess
            : Boolean(data.billing.subscription?.active && data.billing.limits?.whatsappEnabled),
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pathname, isAuthPage]);

  useEffect(() => {
    if (isAuthPage) return;
    let cancelled = false;
    fetch("/api/ai-status", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setAiStatus(data as AiStatus);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pathname, isAuthPage]);

  /* Met à jour le badge si le modèle IA est changé depuis /assistant. */
  useEffect(() => {
    const onStatus = (event: Event) => {
      const detail = (event as CustomEvent<AiStatus>).detail;
      if (detail && typeof detail.configured === "boolean") setAiStatus(detail);
    };
    window.addEventListener("ai-status-changed", onStatus);
    return () => window.removeEventListener("ai-status-changed", onStatus);
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [drawerOpen]);

  if (isAuthPage) return null;

  return (
    <>
      {/* Barre latérale fixe (ordinateur : lg et plus) */}
      <aside className="no-print fixed inset-y-0 left-0 z-40 hidden w-[276px] flex-col overflow-hidden bg-ink-950 text-slate-300 lg:flex">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-brand-600/35 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 top-48 h-64 w-64 rounded-full bg-fuchsia-600/20 blur-3xl"
        />
        <div aria-hidden="true" className="bg-grid-light pointer-events-none absolute inset-0 opacity-50" />

        <div className="relative px-6 pb-6 pt-7">
          <Brand />
        </div>

        <nav className="relative min-h-0 flex-1 overflow-y-auto px-4 pb-4" aria-label="Navigation principale">
          <NavLinks pathname={pathname} whatsappAllowed={whatsappAllowed} />
        </nav>

        <div className="relative space-y-3 p-4">
          <AiStatusCard status={aiStatus} />
          <SignOutButton />
        </div>
      </aside>

      {/* En-tête compact pour fenêtres étroites (moins de 1024 px) */}
      <header className="no-print sticky top-0 z-40 border-b border-slate-900/[0.06] bg-white/85 backdrop-blur-xl lg:hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <Brand onDark={false} />
          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-slate-600 ring-1 ring-slate-200 sm:inline-flex">
              <span
                aria-hidden="true"
                className={cx(
                  "h-2 w-2 rounded-full",
                  aiStatus === null ? "bg-slate-300" : aiStatus.configured ? "bg-emerald-500" : "bg-amber-500",
                )}
              />
              {aiStatus === null ? "IA…" : aiStatus.configured ? "IA connectée" : "Mode démo"}
            </span>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Ouvrir le menu"
              aria-expanded={drawerOpen}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-slate-700 shadow-xs ring-1 ring-slate-200 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Tiroir de navigation pour fenêtres étroites */}
      {drawerOpen ? (
        <div
          className="no-print fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu de navigation"
        >
          <button
            type="button"
            aria-label="Fermer le menu"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 animate-fade-in bg-slate-950/55 backdrop-blur-sm"
          />
          <aside className="absolute inset-y-0 left-0 flex w-[86%] max-w-[320px] animate-slide-in-left flex-col overflow-hidden bg-ink-950 text-slate-300 shadow-2xl">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-brand-600/35 blur-3xl"
            />
            <div className="relative flex items-center justify-between gap-3 px-5 pb-5 pt-5">
              <Brand onDark onClick={() => setDrawerOpen(false)} />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Fermer le menu"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-slate-300 ring-1 ring-white/10 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <nav className="relative min-h-0 flex-1 overflow-y-auto px-4 pb-4" aria-label="Navigation principale">
              <NavLinks pathname={pathname} onNavigate={() => setDrawerOpen(false)} whatsappAllowed={whatsappAllowed} />
            </nav>
            <div className="relative space-y-3 p-4">
              <AiStatusCard status={aiStatus} />
              <SignOutButton onDone={() => setDrawerOpen(false)} />
            </div>
          </aside>
        </div>
      ) : null}
    </>
  );
}
