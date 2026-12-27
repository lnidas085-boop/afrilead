"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bot,
  CalendarCheck,
  Clock,
  CreditCard,
  Eye,
  Flame,
  Globe,
  MessageCircle,
  Monitor,
  RefreshCw,
  Search,
  TrendingUp,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { Badge, PageHeader, SectionHeading, Skeleton, cx } from "@/components/ui";
import { cardBase, btnPrimary, btnSecondary, inputBase } from "@/lib/ui";
import { disableTrackingForBrowser } from "@/lib/analytics/client";
import type {
  AnalyticsOverview,
  FunnelStep,
  SourceRow,
  VisitorDetail,
  VisitorRow,
  WhatsAppEventRow,
} from "@/lib/analytics/queries";

type RangeKey = "24h" | "7d" | "30d" | "90d";

const RANGES: { key: RangeKey; label: string }[] = [
  { key: "24h", label: "24 h" },
  { key: "7d", label: "7 jours" },
  { key: "30d", label: "30 jours" },
  { key: "90d", label: "90 jours" },
];

const EVENT_LABELS: Record<string, string> = {
  page_view: "Page vue",
  oauth_google_clicked: "Clic Google",
  signup_form_started: "Formulaire inscription",
  signup_completed: "Compte créé",
  onboarding_completed: "Onboarding terminé",
  prospect_created: "Prospect créé",
  prospects_imported: "Import de prospects",
  research_started: "Recherche lancée",
  draft_generated: "Brouillon généré",
  enrichment_completed: "Enrichissement web",
  trial_started: "Essai démarré",
  checkout_clicked: "Clic paiement",
  checkout_started: "Paiement initié",
  payment_succeeded: "Paiement réussi",
  whatsapp_session_connected: "WhatsApp connecté",
  whatsapp_campaign_launched: "Campagne lancée",
  whatsapp_initial_sent: "Message initial envoyé",
  whatsapp_reply_received: "Réponse prospect",
  whatsapp_reply_sent: "Réponse agent",
  whatsapp_followup_sent: "Relance envoyée",
  whatsapp_lead_hot: "Lead chaud",
  whatsapp_appointment_booked: "RDV confirmé",
  whatsapp_opted_out: "Opt-out",
  whatsapp_needs_human: "Intervention humaine",
};

const CONVERSION_EVENTS = new Set([
  "signup_completed",
  "onboarding_completed",
  "prospect_created",
  "prospects_imported",
  "research_started",
  "draft_generated",
  "enrichment_completed",
  "trial_started",
  "checkout_started",
  "payment_succeeded",
  "whatsapp_session_connected",
  "whatsapp_campaign_launched",
  "whatsapp_reply_received",
  "whatsapp_appointment_booked",
]);

function eventLabel(name: string): string {
  return EVENT_LABELS[name] ?? name;
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("fr-FR").format(value);
}

function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;
}

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return "0 s";
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes} min ${rest.toString().padStart(2, "0")} s`;
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("fr-FR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function progress(previous: number, current: number): { text: string; tone: "up" | "down" | "flat" } {
  if (previous <= 0 && current <= 0) return { text: "—", tone: "flat" };
  if (previous <= 0) return { text: `+${formatNumber(current)} vs préc.`, tone: "up" };
  const change = ((current - previous) / previous) * 100;
  const tone = change > 1 ? "up" : change < -1 ? "down" : "flat";
  const sign = change > 0 ? "+" : "";
  return { text: `${sign}${change.toLocaleString("fr-FR", { maximumFractionDigits: 0 })} % vs préc.`, tone };
}

function visitorStatus(visitor: VisitorRow): { label: string; tone: "emerald" | "sky" | "violet" | "slate" } {
  if (visitor.paid) return { label: "Payant", tone: "emerald" };
  if (visitor.userId && visitor.onboarded) return { label: visitor.plan === "trial" ? "Essai" : "Activé", tone: "sky" };
  if (visitor.userId) return { label: "Inscrit", tone: "violet" };
  return { label: "Anonyme", tone: "slate" };
}

function propertyEntries(properties: Record<string, unknown>): { key: string; value: string }[] {
  return Object.entries(properties)
    .filter(([, value]) => value !== null && value !== undefined && value !== "")
    .slice(0, 6)
    .map(([key, value]) => ({
      key,
      value: typeof value === "object" ? JSON.stringify(value) : String(value),
    }));
}

function KpiCard({
  label,
  value,
  hint,
  progressText,
  tone,
  icon: Icon,
}: {
  label: string;
  value: string;
  hint?: string;
  progressText?: { text: string; tone: "up" | "down" | "flat" };
  icon: typeof Users;
  tone: string;
}) {
  return (
    <div className={cx(cardBase, "p-4")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
          <p className="mt-1.5 font-display text-2xl font-extrabold tracking-tight text-slate-900">{value}</p>
          {hint ? <p className="mt-0.5 text-[11px] text-slate-500">{hint}</p> : null}
        </div>
        <span className={cx("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset", tone)}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
      {progressText ? (
        <p
          className={cx(
            "mt-2.5 text-[11px] font-semibold",
            progressText.tone === "up"
              ? "text-emerald-600"
              : progressText.tone === "down"
                ? "text-rose-600"
                : "text-slate-500",
          )}
        >
          {progressText.text}
        </p>
      ) : null}
    </div>
  );
}

function FunnelRow({ step, index, max }: { step: FunnelStep; index: number; max: number }) {
  const width = max > 0 ? Math.max(step.count > 0 ? 3 : 0, Math.round((step.count / max) * 100)) : 0;
  return (
    <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] items-center gap-3">
      <div className="min-w-0">
        <p className="flex items-center gap-2 truncate text-[13px] font-semibold text-slate-800">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[10px] font-bold text-slate-500">
            {index + 1}
          </span>
          <span className="truncate">{step.label}</span>
        </p>
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-gradient-to-r from-brand-500 via-violet-500 to-fuchsia-500"
            style={{ width: `${width}%` }}
          />
        </div>
      </div>
      <div className="flex items-baseline justify-end gap-3 text-right">
        <span className="font-display text-lg font-extrabold tabular-nums text-slate-900">
          {formatNumber(step.count)}
        </span>
        <span className="w-16 text-[11px] font-semibold tabular-nums text-slate-500">
          {index === 0 ? "base" : formatPercent(step.rateFromStart)}
        </span>
      </div>
      <span className="w-16 text-right text-[11px] font-medium tabular-nums text-slate-400">
        {step.rateFromPrev === null ? "—" : formatPercent(step.rateFromPrev)}
      </span>
    </div>
  );
}

function SourceTable({ rows }: { rows: SourceRow[] }) {
  if (rows.length === 0) {
    return <p className="text-sm text-slate-500">Aucun visiteur attribué sur la période.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
            <th className="py-2 pr-3 font-semibold">Source</th>
            <th className="py-2 pr-3 text-right font-semibold">Visiteurs</th>
            <th className="py-2 pr-3 text-right font-semibold">Inscrits</th>
            <th className="py-2 pr-3 text-right font-semibold">Activés</th>
            <th className="py-2 pr-3 text-right font-semibold">Payants</th>
            <th className="py-2 text-right font-semibold">Taux insc.</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={`${row.source}-${row.medium}-${row.campaign}-${index}`} className="border-b border-slate-100 last:border-0">
              <td className="py-2 pr-3">
                <p className="font-semibold text-slate-800">{row.source}</p>
                <p className="text-[11px] text-slate-500">
                  {[row.medium, row.campaign].filter(Boolean).join(" · ") || "—"}
                </p>
              </td>
              <td className="py-2 pr-3 text-right tabular-nums text-slate-700">{formatNumber(row.visitors)}</td>
              <td className="py-2 pr-3 text-right tabular-nums text-slate-700">{formatNumber(row.signups)}</td>
              <td className="py-2 pr-3 text-right tabular-nums text-slate-700">{formatNumber(row.activated)}</td>
              <td className="py-2 pr-3 text-right tabular-nums font-semibold text-emerald-700">
                {formatNumber(row.paid)}
              </td>
              <td className="py-2 text-right tabular-nums text-slate-500">
                {row.visitors > 0 ? formatPercent(Math.round((row.signups / row.visitors) * 1000) / 10) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function WhatsAppBlock({
  stats,
  events,
}: {
  stats: AnalyticsOverview["whatsapp"];
  events: WhatsAppEventRow[];
}) {
  const tiles = [
    { label: "Sessions connectées", value: stats.connectedUsers, hint: `${formatNumber(stats.connected)} connexion(s)` },
    { label: "Campagnes lancées", value: stats.campaigns, hint: `${formatNumber(stats.activeAgentUsers)} compte(s) actif(s)` },
    { label: "Messages initiaux envoyés", value: stats.initialSent, hint: `${formatNumber(stats.followupsSent)} relance(s)` },
    { label: "Réponses prospects", value: stats.repliesReceived, hint: `${formatNumber(stats.conversationsReplied)} conversation(s)` },
    { label: "Réponses agent", value: stats.repliesSent, hint: "réponses automatiques envoyées" },
    { label: "Leads chauds", value: stats.hotLeads, hint: "intérêt marqué détecté" },
    { label: "Rendez-vous confirmés", value: stats.appointments, hint: "via l'agent WhatsApp" },
    { label: "Opt-out / humain", value: `${formatNumber(stats.optouts)} / ${formatNumber(stats.needsHuman)}`, hint: "désinscriptions / interventions" },
  ];
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((tile) => (
          <div key={tile.label} className="rounded-2xl bg-slate-50/80 p-4 ring-1 ring-inset ring-slate-200/80">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{tile.label}</p>
            <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-slate-900">{tile.value}</p>
            <p className="mt-0.5 text-[11px] text-slate-500">{tile.hint}</p>
          </div>
        ))}
      </div>
      {events.length === 0 ? (
        <p className="text-sm text-slate-500">Aucune activité de l&apos;agent WhatsApp sur la période.</p>
      ) : (
        <div className="max-h-[320px] overflow-y-auto rounded-2xl ring-1 ring-inset ring-slate-200">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-slate-50/95 backdrop-blur">
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 font-semibold">Date</th>
                <th className="px-3 py-2 font-semibold">Événement</th>
                <th className="hidden px-3 py-2 font-semibold sm:table-cell">Compte</th>
                <th className="hidden px-3 py-2 font-semibold lg:table-cell">Détails</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id} className="border-b border-slate-100 last:border-0">
                  <td className="whitespace-nowrap px-3 py-2 text-[12px] text-slate-500">
                    {formatDateTime(event.occurredAt)}
                  </td>
                  <td className="px-3 py-2 text-[12.5px] font-medium text-slate-800">{eventLabel(event.name)}</td>
                  <td className="hidden px-3 py-2 text-[12px] text-slate-500 sm:table-cell">{event.email || "—"}</td>
                  <td className="hidden px-3 py-2 lg:table-cell">
                    <div className="flex flex-wrap gap-1">
                      {propertyEntries(event.properties).map((entry) => (
                        <span
                          key={entry.key}
                          className="max-w-[220px] truncate rounded-md bg-slate-100 px-1.5 py-0.5 text-[10.5px] text-slate-600"
                          title={`${entry.key}: ${entry.value}`}
                        >
                          {entry.key}: {entry.value}
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function VisitorDrawer({
  detail,
  loading,
  onClose,
}: {
  detail: VisitorDetail | null;
  loading: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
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
  }, [onClose]);

  const events = detail?.events ?? [];

  return (
    <div className="no-print fixed inset-0 z-[90] flex justify-end">
      <button
        type="button"
        aria-label="Fermer le détail du visiteur"
        onClick={onClose}
        className="absolute inset-0 bg-ink-950/50 backdrop-blur-[2px]"
      />
      <aside className="relative flex h-full w-full max-w-xl flex-col overflow-hidden bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wide text-brand-600">Parcours visiteur</p>
            <h2 className="mt-0.5 truncate font-display text-lg font-extrabold text-slate-900">
              {detail?.visitor.email || (detail?.visitor.userName ?? "") || "Visiteur anonyme"}
            </h2>
            {detail ? (
              <p className="mt-0.5 truncate text-[11.5px] text-slate-500">
                {detail.visitor.id} · {detail.visitor.source}
                {detail.visitor.campaign ? ` · ${detail.visitor.campaign}` : ""}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 ring-1 ring-inset ring-slate-200 transition-colors hover:bg-slate-50 hover:text-slate-800"
            aria-label="Fermer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {loading || !detail ? (
            <div className="space-y-3">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-40 w-full" />
              <Skeleton className="h-64 w-full" />
            </div>
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-2 text-[12px] sm:grid-cols-3">
                <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200/80">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">Statut</p>
                  <div className="mt-1">
                    <Badge tone={detail.visitor.paid ? "emerald" : detail.visitor.userId ? "sky" : "slate"}>
                      {detail.visitor.paid
                        ? "Payant"
                        : detail.visitor.userId
                          ? detail.visitor.plan === "trial"
                            ? "Essai"
                            : detail.visitor.plan || "Inscrit"
                          : "Anonyme"}
                    </Badge>
                  </div>
                  {detail.visitor.periodEnd ? (
                    <p className="mt-1 text-[10.5px] text-slate-500">Jusqu&apos;au {formatDateTime(detail.visitor.periodEnd)}</p>
                  ) : null}
                </div>
                <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200/80">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">Première visite</p>
                  <p className="mt-1 font-semibold text-slate-800">{formatDateTime(detail.visitor.firstSeenAt)}</p>
                  <p className="truncate text-[10.5px] text-slate-500">{detail.visitor.firstPath}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200/80">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">Appareil / lieu</p>
                  <p className="mt-1 font-semibold text-slate-800">
                    {[detail.visitor.device, detail.visitor.browser].filter(Boolean).join(" · ") || "—"}
                  </p>
                  <p className="truncate text-[10.5px] text-slate-500">
                    {[detail.visitor.country, detail.visitor.timezone].filter(Boolean).join(" · ") || "—"}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200/80">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">Sessions / pages</p>
                  <p className="mt-1 font-semibold text-slate-800">
                    {formatNumber(detail.visitor.sessionsCount)} session(s) · {formatNumber(detail.visitor.pageviewsCount)} page(s)
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200/80">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">Source</p>
                  <p className="mt-1 truncate font-semibold text-slate-800">{detail.visitor.source}</p>
                  <p className="truncate text-[10.5px] text-slate-500">
                    {[detail.visitor.medium, detail.visitor.campaign].filter(Boolean).join(" · ") || detail.visitor.firstReferrer || "—"}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200/80">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">Inscription</p>
                  <p className="mt-1 font-semibold text-slate-800">
                    {detail.visitor.signupAt ? formatDateTime(detail.visitor.signupAt) : "Non inscrit"}
                  </p>
                  <p className="truncate text-[10.5px] text-slate-500">
                    {detail.visitor.onboarded ? "Onboarding terminé" : detail.visitor.userId ? "Onboarding à faire" : "—"}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-[12px] font-bold uppercase tracking-wide text-slate-500">
                  Chronologie ({formatNumber(events.length)})
                </h3>
                {events.length === 0 ? (
                  <p className="text-sm text-slate-500">Aucun événement enregistré.</p>
                ) : (
                  <ol className="relative space-y-2.5 border-l border-slate-200 pl-4">
                    {events.map((event) => {
                      const isConversion = CONVERSION_EVENTS.has(event.name);
                      const isPageView = event.name === "page_view";
                      return (
                        <li key={`${event.id}-${event.occurredAt}`} className="relative">
                          <span
                            aria-hidden="true"
                            className={cx(
                              "absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ring-2 ring-white",
                              isConversion
                                ? "bg-gradient-to-r from-brand-500 to-fuchsia-500"
                                : isPageView
                                  ? "bg-slate-300"
                                  : "bg-sky-400",
                            )}
                          />
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                            <p
                              className={cx(
                                "text-[12.5px]",
                                isConversion ? "font-bold text-slate-900" : "font-medium text-slate-700",
                              )}
                            >
                              {eventLabel(event.name)}
                            </p>
                            <span className="text-[10.5px] tabular-nums text-slate-400">
                              {formatDateTime(event.occurredAt)}
                            </span>
                          </div>
                          {event.path ? (
                            <p className="truncate text-[11px] text-slate-500">{event.path}</p>
                          ) : null}
                          {propertyEntries(event.properties).length > 0 ? (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {propertyEntries(event.properties).map((entry) => (
                                <span
                                  key={entry.key}
                                  className="max-w-full truncate rounded-md bg-slate-100 px-1.5 py-0.5 text-[10.5px] text-slate-600"
                                  title={`${entry.key}: ${entry.value}`}
                                >
                                  {entry.key}: {entry.value}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>

              {detail.sessions.length > 0 ? (
                <div>
                  <h3 className="mb-2 text-[12px] font-bold uppercase tracking-wide text-slate-500">
                    Sessions ({formatNumber(detail.sessions.length)})
                  </h3>
                  <div className="space-y-1.5">
                    {detail.sessions.map((session) => (
                      <div
                        key={session.id}
                        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl bg-slate-50 px-3 py-2 text-[11.5px] text-slate-600 ring-1 ring-inset ring-slate-200/70"
                      >
                        <span className="font-medium text-slate-800">{formatDateTime(session.startedAt)}</span>
                        <span>
                          {session.entryPath} → {session.exitPath}
                        </span>
                        <span className="tabular-nums">
                          {formatNumber(session.pageviews)} page(s) · {formatDuration(session.durationSeconds)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

export default function AnalyticsDashboard() {
  const [range, setRange] = useState<RangeKey>("7d");
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "anonymous" | "signup" | "paid">("all");
  const [search, setSearch] = useState("");
  const [selectedVisitor, setSelectedVisitor] = useState<string | null>(null);
  const [detail, setDetail] = useState<VisitorDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => {
    // Le navigateur de l'administrateur ne doit jamais être compté dans les statistiques.
    disableTrackingForBrowser();
  }, []);

  const load = useCallback(async (target: RangeKey) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/analytics?range=${target}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error ?? "Impossible de charger les statistiques.");
        return;
      }
      setData(json as AnalyticsOverview);
    } catch {
      setError("Impossible de joindre le serveur.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(range);
  }, [range, load]);

  useEffect(() => {
    if (!selectedVisitor) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    fetch(`/api/admin/analytics/visitor/${encodeURIComponent(selectedVisitor)}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled) setDetail(json as VisitorDetail | null);
      })
      .catch(() => {
        if (!cancelled) setDetail(null);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedVisitor]);

  const funnelMax = data?.funnel[0]?.count ?? 0;
  const kpis = data?.kpis;
  const prev = data?.previousKpis;

  const filteredVisitors = useMemo(() => {
    if (!data) return [];
    const term = search.trim().toLowerCase();
    return data.visitors.filter((visitor) => {
      if (filter === "anonymous" && visitor.userId) return false;
      if (filter === "signup" && !visitor.userId) return false;
      if (filter === "paid" && !visitor.paid) return false;
      if (!term) return true;
      return (
        visitor.email.toLowerCase().includes(term) ||
        visitor.userName.toLowerCase().includes(term) ||
        visitor.id.toLowerCase().includes(term) ||
        visitor.source.toLowerCase().includes(term) ||
        visitor.firstPath.toLowerCase().includes(term)
      );
    });
  }, [data, filter, search]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics — Administration"
        description="Visiteurs, parcours, conversion et activité de l'agent WhatsApp. Les visites de l'administrateur sont exclues."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-xl bg-white p-1 ring-1 ring-slate-200">
              {RANGES.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setRange(item.key)}
                  className={cx(
                    "rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors",
                    range === item.key
                      ? "bg-ink-950 text-white"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void load(range)}
              disabled={loading}
              className={cx(btnSecondary, "gap-1.5")}
            >
              <RefreshCw className={cx("h-3.5 w-3.5", loading && "animate-spin")} aria-hidden="true" />
              Actualiser
            </button>
          </div>
        }
      />

      {error ? (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      ) : null}

      {!data && loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <Skeleton key={index} className="h-28 w-full" />
          ))}
        </div>
      ) : null}

      {data && kpis && prev ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Visiteurs uniques"
              value={formatNumber(kpis.visitors)}
              hint="visiteurs ayant chargé au moins une page"
              progressText={progress(prev.visitors, kpis.visitors)}
              icon={Users}
              tone="bg-brand-50 text-brand-700 ring-brand-100"
            />
            <KpiCard
              label="Sessions"
              value={formatNumber(kpis.sessions)}
              hint={`${formatNumber(kpis.pageviews)} pages vues`}
              progressText={progress(prev.sessions, kpis.sessions)}
              icon={Eye}
              tone="bg-violet-50 text-violet-700 ring-violet-100"
            />
            <KpiCard
              label="Taux de rebond"
              value={formatPercent(kpis.bounceRate)}
              hint="sessions avec une seule page"
              progressText={progress(prev.bounceRate, kpis.bounceRate)}
              icon={TrendingUp}
              tone="bg-amber-50 text-amber-700 ring-amber-100"
            />
            <KpiCard
              label="Durée moyenne"
              value={formatDuration(kpis.avgDuration)}
              hint="par session"
              progressText={progress(prev.avgDuration, kpis.avgDuration)}
              icon={Clock}
              tone="bg-sky-50 text-sky-700 ring-sky-100"
            />
            <KpiCard
              label="Nouveaux comptes"
              value={formatNumber(kpis.signups)}
              hint="inscriptions sur la période"
              progressText={progress(prev.signups, kpis.signups)}
              icon={UserPlus}
              tone="bg-emerald-50 text-emerald-700 ring-emerald-100"
            />
            <KpiCard
              label="Taux d'inscription"
              value={kpis.visitors > 0 ? formatPercent(Math.round((kpis.signups / kpis.visitors) * 1000) / 10) : "—"}
              hint="comptes créés / visiteurs uniques"
              icon={TrendingUp}
              tone="bg-teal-50 text-teal-700 ring-teal-100"
            />
            <KpiCard
              label="Paiements réussis"
              value={formatNumber(kpis.payments)}
              hint="abonnements activés sur la période"
              progressText={progress(prev.payments, kpis.payments)}
              icon={CreditCard}
              tone="bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-100"
            />
            <KpiCard
              label="Visiteurs → payants"
              value={
                kpis.visitors > 0 ? formatPercent(Math.round((kpis.payments / kpis.visitors) * 1000) / 10) : "—"
              }
              hint="conversion finale"
              icon={CreditCard}
              tone="bg-rose-50 text-rose-700 ring-rose-100"
            />
          </section>

          <section className={cx(cardBase, "p-5 sm:p-6")}>
            <SectionHeading
              icon={TrendingUp}
              title="Tunnel de conversion"
              description={`Étapes franchies par au moins un compte sur la période (${data.range.label}). Les étapes sont cumulatives sur la période.`}
            />
            <div className="mt-5 space-y-4">
              {data.funnel.map((step, index) => (
                <FunnelRow key={step.key} step={step} index={index} max={funnelMax} />
              ))}
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
              <span>Colonne de droite : taux de passage depuis l&apos;étape précédente. Taux global en violet.</span>
              <span>Les visites administrateur sont exclues.</span>
            </div>
          </section>

          <div className="grid gap-6 xl:grid-cols-2">
            <section className={cx(cardBase, "p-5 sm:p-6")}>
              <SectionHeading
                icon={Globe}
                title="Acquisition"
                description="Première visite sur la période : source, inscriptions, activation, paiement."
              />
              <div className="mt-4">
                <SourceTable rows={data.sources} />
              </div>
            </section>

            <section className={cx(cardBase, "p-5 sm:p-6")}>
              <SectionHeading
                icon={Eye}
                title="Pages les plus consultées"
                description="Pages vues sur la période, visiteurs uniques par page."
              />
              {data.topPages.length === 0 ? (
                <p className="mt-4 text-sm text-slate-500">Aucune page vue enregistrée sur la période.</p>
              ) : (
                <div className="mt-4 space-y-2">
                  {data.topPages.map((page) => (
                    <div
                      key={page.path}
                      className="flex items-center justify-between gap-3 rounded-xl bg-slate-50/80 px-3 py-2 ring-1 ring-inset ring-slate-200/70"
                    >
                      <span className="min-w-0 truncate text-[12.5px] font-medium text-slate-700">{page.path}</span>
                      <span className="shrink-0 text-[11.5px] tabular-nums text-slate-500">
                        <span className="font-bold text-slate-900">{formatNumber(page.views)}</span> vues ·{" "}
                        {formatNumber(page.visitors)} visiteurs
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className={cx(cardBase, "p-5 sm:p-6")}>
            <SectionHeading
              icon={Bot}
              title="Parcours dans l'agent WhatsApp"
              description="Activité de l'agent sur la période : connexions, campagnes, messages, réponses, rendez-vous et escalades."
            />
            <div className="mt-5">
              <WhatsAppBlock stats={data.whatsapp} events={data.whatsappEvents} />
            </div>
          </section>

          <section className={cx(cardBase, "p-5 sm:p-6")}>
            <SectionHeading
              icon={Users}
              title="Visiteurs"
              description={`${formatNumber(data.visitors.length)} dernier(s) visiteur(s) actif(s) sur la période. Cliquez sur une ligne pour voir son parcours complet.`}
            />
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-1 rounded-xl bg-white p-1 ring-1 ring-slate-200">
                {(
                  [
                    { key: "all", label: "Tous" },
                    { key: "anonymous", label: "Anonymes" },
                    { key: "signup", label: "Inscrits" },
                    { key: "paid", label: "Payants" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setFilter(item.key)}
                    className={cx(
                      "rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors",
                      filter === item.key
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="relative sm:w-72">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Rechercher e-mail, source, page…"
                  className={cx(inputBase, "pl-8 text-[12.5px]")}
                />
              </div>
            </div>
            <div className="mt-3 overflow-x-auto">
              {filteredVisitors.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  {data.visitors.length === 0
                    ? "Aucun visiteur enregistré sur la période. Les données apparaîtront dès que des visiteurs accepteront la mesure d'audience."
                    : "Aucun visiteur ne correspond à ce filtre."}
                </p>
              ) : (
                <table className="w-full min-w-[860px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                      <th className="py-2 pr-3 font-semibold">Visiteur</th>
                      <th className="py-2 pr-3 font-semibold">Statut</th>
                      <th className="py-2 pr-3 font-semibold">Source</th>
                      <th className="py-2 pr-3 font-semibold">Appareil</th>
                      <th className="py-2 pr-3 text-right font-semibold">Pages</th>
                      <th className="py-2 pr-3 text-right font-semibold">Dernière visite</th>
                      <th className="py-2 text-right font-semibold">Parcours</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredVisitors.map((visitor) => {
                      const status = visitorStatus(visitor);
                      return (
                        <tr
                          key={visitor.id}
                          onClick={() => setSelectedVisitor(visitor.id)}
                          className="cursor-pointer border-b border-slate-100 last:border-0 hover:bg-slate-50/80"
                        >
                          <td className="py-2.5 pr-3">
                            <p className="max-w-[220px] truncate font-semibold text-slate-800">
                              {visitor.email || visitor.userName || "Visiteur anonyme"}
                            </p>
                            <p className="max-w-[220px] truncate text-[11px] text-slate-500">
                              {visitor.userId ? visitor.userName || visitor.email : visitor.firstPath}
                            </p>
                          </td>
                          <td className="py-2.5 pr-3">
                            <div className="flex flex-wrap items-center gap-1">
                              <Badge tone={status.tone}>{status.label}</Badge>
                              {visitor.whatsappActive ? (
                                <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                                  <MessageCircle className="h-2.5 w-2.5" aria-hidden="true" /> WA
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="py-2.5 pr-3">
                            <p className="font-medium text-slate-700">{visitor.source}</p>
                            <p className="max-w-[150px] truncate text-[11px] text-slate-500">
                              {[visitor.medium, visitor.campaign].filter(Boolean).join(" · ") || "—"}
                            </p>
                          </td>
                          <td className="py-2.5 pr-3">
                            <p className="text-[12px] text-slate-700">{visitor.device || "—"}</p>
                            <p className="max-w-[130px] truncate text-[11px] text-slate-500">
                              {[visitor.country, visitor.browser].filter(Boolean).join(" · ") || visitor.timezone || "—"}
                            </p>
                          </td>
                          <td className="py-2.5 pr-3 text-right tabular-nums text-slate-700">
                            {formatNumber(visitor.pageviewsCount)}
                            <span className="block text-[10.5px] text-slate-400">{formatNumber(visitor.sessionsCount)} sess.</span>
                          </td>
                          <td className="whitespace-nowrap py-2.5 pr-3 text-right text-[12px] tabular-nums text-slate-500">
                            {formatDateTime(visitor.lastSeenAt)}
                          </td>
                          <td className="py-2.5 text-right">
                            <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-brand-700">
                              Voir
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </>
      ) : null}

      {selectedVisitor ? (
        <VisitorDrawer detail={detail} loading={detailLoading} onClose={() => setSelectedVisitor(null)} />
      ) : null}
    </div>
  );
}
