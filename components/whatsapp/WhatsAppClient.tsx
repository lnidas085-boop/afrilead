"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BellRing,
  Check,
  CircleAlert,
  Cpu,
  MessageCircle,
  RefreshCw,
  Settings2,
  Smartphone,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { Alert, Badge, PageHeader, Skeleton, Spinner, cx } from "@/components/ui";
import { btnSecondary, btnSmall, cardBase } from "@/lib/ui";
import {
  WHATSAPP_PROVIDER_LABELS,
  type WhatsAppAlert,
  type WhatsAppConversationListResponse,
  type WhatsAppProvider,
  type WhatsAppStatusResponse,
} from "@/lib/types";
import SettingsPanel from "./SettingsPanel";
import ProspectsPanel from "./ProspectsPanel";
import ConversationsPanel from "./ConversationsPanel";
import {
  ALERT_STATUS_LABELS,
  ALERT_TONES,
  SESSION_LABELS,
  SESSION_TONES,
  formatDateTime,
  waFetch,
} from "./shared";

type TabKey = "config" | "prospects" | "conversations";

function AlertBanner({
  alert,
  busy,
  onAck,
  onOpen,
}: {
  alert: WhatsAppAlert;
  busy: boolean;
  onAck: () => void;
  onOpen: () => void;
}) {
  return (
    <div className="rounded-2xl bg-amber-50/90 p-4 ring-1 ring-amber-200">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <BellRing className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-amber-950">
              {alert.reason}
              <Badge tone="emerald">Alerte in-app</Badge>
              <Badge tone={ALERT_TONES[alert.status]}>WhatsApp : {ALERT_STATUS_LABELS[alert.status]}</Badge>
              <Badge tone={ALERT_TONES[alert.emailStatus]}>E-mail : {ALERT_STATUS_LABELS[alert.emailStatus]}</Badge>
            </p>
            {alert.summary ? (
              <p className="mt-1 text-xs leading-relaxed text-amber-900/90">{alert.summary}</p>
            ) : null}
            {alert.error ? (
              <p
                className={
                  alert.status === "failed"
                    ? "mt-1 flex items-start gap-1.5 text-[11px] font-medium text-rose-700"
                    : "mt-1 flex items-start gap-1.5 text-[11px] text-amber-800/80"
                }
              >
                <CircleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                {alert.error}
              </p>
            ) : null}
            {alert.emailError ? (
              <p
                className={
                  alert.emailStatus === "failed"
                    ? "mt-1 flex items-start gap-1.5 text-[11px] font-medium text-rose-700"
                    : "mt-1 flex items-start gap-1.5 text-[11px] text-amber-800/80"
                }
              >
                <CircleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                E-mail : {alert.emailError}
              </p>
            ) : null}
            <p className="mt-1 text-[11px] text-amber-800/70">{formatDateTime(alert.createdAt)}</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {alert.conversationId !== null ? (
            <button type="button" onClick={onOpen} className={cx(btnSecondary, btnSmall)}>
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Voir la conversation
            </button>
          ) : null}
          <button
            type="button"
            onClick={onAck}
            disabled={busy}
            className={cx(btnSecondary, btnSmall)}
          >
            {busy ? <Spinner className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" aria-hidden="true" />}
            Marquer comme traitée
          </button>
        </div>
      </div>
    </div>
  );
}

export default function WhatsAppClient() {
  const [status, setStatus] = useState<WhatsAppStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [probeBusy, setProbeBusy] = useState(false);
  const [probeResult, setProbeResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [providerBusy, setProviderBusy] = useState(false);
  const [providerError, setProviderError] = useState<string | null>(null);

  const [tab, setTab] = useState<TabKey>("config");

  const [conversations, setConversations] = useState<WhatsAppConversationListResponse>({
    conversations: [],
    alerts: [],
  });
  const [convLoading, setConvLoading] = useState(true);
  const [convError, setConvError] = useState<string | null>(null);
  const [focusConversationId, setFocusConversationId] = useState<number | null>(null);
  const [ackBusyId, setAckBusyId] = useState<number | null>(null);
  const [ackError, setAckError] = useState<string | null>(null);

  const refreshStatus = useCallback(async () => {
    const result = await waFetch<WhatsAppStatusResponse>("/api/whatsapp/status");
    setStatusLoading(false);
    if (!result.ok || !result.data) {
      setStatusError(result.error ?? "Impossible de charger l'état de l'agent WhatsApp.");
      return;
    }
    setStatusError(null);
    setStatus(result.data);
  }, []);

  const refreshConversations = useCallback(async () => {
    const result = await waFetch<WhatsAppConversationListResponse>("/api/whatsapp/conversations");
    setConvLoading(false);
    if (!result.ok || !result.data) {
      setConvError(result.error ?? "Impossible de charger les conversations WhatsApp.");
      return;
    }
    setConvError(null);
    setConversations(result.data);
  }, []);

  const runProbe = useCallback(async () => {
    setProbeBusy(true);
    setProbeResult(null);
    const result = await waFetch<WhatsAppStatusResponse>("/api/whatsapp/status?probe=1");
    setProbeBusy(false);
    if (!result.ok || !result.data) {
      setProbeResult({
        ok: false,
        message: result.error ?? "Impossible de tester la connexion du fournisseur WhatsApp.",
      });
      return;
    }
    setStatus(result.data);
    setStatusError(null);
    setStatusLoading(false);
    setProbeResult(
      result.data.probe ?? { ok: false, message: "Aucune réponse du fournisseur WhatsApp." },
    );
  }, []);

  const selectProvider = async (provider: WhatsAppProvider) => {
    if (!status || status.provider === provider) return;
    setProviderBusy(true);
    setProviderError(null);
    setProbeResult(null);
    const result = await waFetch<WhatsAppStatusResponse>("/api/whatsapp/provider", {
      method: "POST",
      body: JSON.stringify({ provider }),
    });
    setProviderBusy(false);
    if (!result.ok || !result.data) {
      setProviderError(result.error ?? "Impossible de changer de fournisseur WhatsApp.");
      return;
    }
    setStatus(result.data);
    setStatusError(null);
    setStatusLoading(false);
  };

  useEffect(() => {
    void refreshStatus();
    void refreshConversations();
  }, [refreshStatus, refreshConversations]);

  useEffect(() => {
    const timer = setInterval(() => void refreshStatus(), 6000);
    return () => clearInterval(timer);
  }, [refreshStatus]);

  useEffect(() => {
    const timer = setInterval(() => void refreshConversations(), 4000);
    return () => clearInterval(timer);
  }, [refreshConversations]);

  const acknowledgeAlert = async (id: number) => {
    setAckBusyId(id);
    setAckError(null);
    const result = await waFetch<{ alert: WhatsAppAlert }>(`/api/whatsapp/alerts/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ action: "ack" }),
    });
    setAckBusyId(null);
    if (!result.ok) {
      setAckError(result.error ?? "Impossible de marquer l'alerte comme traitée.");
      return;
    }
    await refreshConversations();
  };

  const handleFocusHandled = useCallback(() => setFocusConversationId(null), []);

  const openConversationFromAlert = (conversationId: number) => {
    setTab("conversations");
    setFocusConversationId(conversationId);
    void refreshConversations();
  };

  const openAlerts = conversations.alerts.filter((alert) => !alert.acknowledgedAt);
  const session = status?.session ?? null;
  const providerLabel = status ? WHATSAPP_PROVIDER_LABELS[status.provider] : "fournisseur";
  const needsAttentionCount = conversations.conversations.filter(
    (item) => item.status === "needs_human",
  ).length;

  const tabs: Array<{
    key: TabKey;
    label: string;
    icon: typeof Settings2;
    count?: number;
    alert?: boolean;
  }> = [
    { key: "config", label: "Configuration", icon: Settings2 },
    { key: "prospects", label: "Prospects à contacter", icon: Users },
    {
      key: "conversations",
      label: "Conversations",
      icon: MessageCircle,
      count: conversations.conversations.length,
      alert: needsAttentionCount > 0,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        icon={MessageCircle}
        eyebrow="Agent WhatsApp autonome"
        title="WhatsApp IA"
        stackUntilXl
        description="Vous sélectionnez les prospects, l'agent engage la conversation à partir de votre profil — sans rien inventer —, argumente, détecte les leads chauds et vous alerte. Aucune prise de rendez-vous n'est possible sans autorisation explicite. Le traitement des messages dépend du fournisseur actif (webhook et tâches planifiées pour Evolution API, moteur local pour WaaConnect)."
        actions={
          <>
            <button
              type="button"
              onClick={() => void runProbe()}
              disabled={probeBusy || !status}
              className={btnSecondary}
            >
              {probeBusy ? <Spinner /> : <Cpu className="h-4 w-4" aria-hidden="true" />}
              Tester {providerLabel}
            </button>
            <button
              type="button"
              onClick={() => {
                void refreshStatus();
                void refreshConversations();
              }}
              className={btnSecondary}
              aria-label="Actualiser l'état de l'agent WhatsApp"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Actualiser
            </button>
          </>
        }
      />

      {statusLoading && !status ? (
        <div className="space-y-3" aria-label="Chargement de l'état WhatsApp">
          <Skeleton className="h-20 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      ) : !status ? (
        <Alert
          tone="danger"
          title="Impossible de charger l'agent WhatsApp"
          action={
            <button
              type="button"
              onClick={() => {
                setStatusLoading(true);
                void refreshStatus();
              }}
              className={btnSecondary}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Réessayer
            </button>
          }
        >
          {statusError ?? "Le serveur local ne répond pas."}
        </Alert>
      ) : (
        <>
          {status.isAdmin && status.availableProviders.length > 1 ? (
            <div className={cx(cardBase, "flex flex-wrap items-center justify-between gap-3 p-3")}>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900">Fournisseur WhatsApp (accès administrateur)</p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Chaque fournisseur conserve sa propre session. Les conversations et réglages sont partagés.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {status.availableProviders.map((provider) => {
                  const active = status.provider === provider;
                  return (
                    <button
                      key={provider}
                      type="button"
                      onClick={() => void selectProvider(provider)}
                      disabled={providerBusy || active}
                      aria-pressed={active}
                      className={cx(
                        "rounded-xl px-3 py-1.5 text-xs font-semibold ring-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-default",
                        active
                          ? "bg-slate-900 text-white ring-slate-900"
                          : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50 disabled:opacity-60",
                      )}
                    >
                      {WHATSAPP_PROVIDER_LABELS[provider]}
                      {status.configuredProviders[provider] ? "" : " (non configuré)"}
                    </button>
                  );
                })}
              </div>
              {providerError ? (
                <p className="w-full text-xs font-medium text-rose-700" role="alert">
                  {providerError}
                </p>
              ) : null}
            </div>
          ) : null}

          {/* Bandeau d'état synthétique */}
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={status.configured ? "emerald" : "amber"} icon={Sparkles}>
              {status.configured ? `${providerLabel} configuré` : `${providerLabel} non configuré`}
            </Badge>
            <Badge tone={session ? SESSION_TONES[session.status] : "slate"} icon={Smartphone}>
              {session ? `${SESSION_LABELS[session.status]}${session.phone ? ` · +${session.phone}` : ""}` : "Aucune session"}
            </Badge>
            <Badge tone={status.settings.enabled ? "emerald" : "slate"}>
              {status.settings.enabled ? "Agent activé" : "Agent désactivé"}
            </Badge>
            <Badge tone={status.worker.active ? "brand" : "amber"} icon={Cpu}>
              {status.worker.active
                ? status.worker.listening
                  ? "Moteur en écoute"
                  : "Moteur actif"
                : "Moteur inactif"}
            </Badge>
            <Badge tone={status.ai.configured ? "emerald" : "amber"}>
              {status.ai.configured ? `IA prête · ${status.ai.model}` : "IA indisponible"}
            </Badge>
            <Badge tone={status.settings.appointmentsEnabled ? "violet" : "slate"}>
              {status.settings.appointmentsEnabled ? "Rendez-vous autorisés" : "Rendez-vous interdits"}
            </Badge>
          </div>

          {statusError ? (
            <Alert tone="warning" title="Actualisation de l'état impossible">
              {statusError}
            </Alert>
          ) : null}

          {probeResult ? (
            <Alert
              tone={probeResult.ok ? "success" : "warning"}
              title={probeResult.ok ? `Test ${providerLabel} réussi` : `Test ${providerLabel} en échec`}
              action={
                <button
                  type="button"
                  onClick={() => setProbeResult(null)}
                  aria-label="Fermer le résultat du test"
                  className={cx(btnSecondary, btnSmall)}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Fermer
                </button>
              }
            >
              {probeResult.message}
            </Alert>
          ) : null}

          {!status.worker.active ? (
            <Alert tone="warning" title="Moteur d'arrière-plan inactif">
              Le processus qui reçoit les messages et envoie les réponses n&apos;a pas émis de battement de
              cœur récent. Vérifiez que l&apos;application tourne (npm run dev ou npm start) et redémarrez-la
              si le problème persiste. L&apos;agent ne peut ni répondre ni envoyer de message sans ce moteur.
            </Alert>
          ) : null}

          {status.settings.enabled && (!session || session.status !== "CONNECTED") ? (
            <Alert tone="warning" title="Session WhatsApp déconnectée">
              L&apos;agent est activé mais la session WhatsApp n&apos;est pas connectée. Aucun message ne sera
              envoyé ou reçu tant que le QR code n&apos;aura pas été scanné dans l&apos;onglet Configuration.
            </Alert>
          ) : null}

          {ackError ? (
            <Alert tone="danger" title="Action impossible">
              {ackError}
            </Alert>
          ) : null}

          {openAlerts.length > 0 ? (
            <section className="space-y-2.5" aria-label="Alertes à traiter">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <BellRing className="h-4 w-4 text-amber-500" aria-hidden="true" />
                  Alertes à traiter
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                    {openAlerts.length}
                  </span>
                </h2>
                <p className="text-[11px] text-slate-500">
                  Leads chauds et rendez-vous confirmés : alerte toujours visible ici, complétée par e-mail
                  {status.alerts.emailConfigured
                    ? ` (${status.alerts.accountEmail || "adresse du compte"})`
                    : " (service e-mail non configuré)"}
                  {status.settings.ownerPhone
                    ? ` et WhatsApp (+${status.settings.ownerPhone}).`
                    : " ; WhatsApp désactivé (aucun numéro de responsable)."}
                </p>
              </div>
              {openAlerts.slice(0, 5).map((alert) => (
                <AlertBanner
                  key={alert.id}
                  alert={alert}
                  busy={ackBusyId === alert.id}
                  onAck={() => void acknowledgeAlert(alert.id)}
                  onOpen={() => {
                    if (alert.conversationId !== null) openConversationFromAlert(alert.conversationId);
                  }}
                />
              ))}
              {openAlerts.length > 5 ? (
                <p className="text-xs text-slate-500">
                  {openAlerts.length - 5} autre{openAlerts.length - 5 > 1 ? "s" : ""} alerte
                  {openAlerts.length - 5 > 1 ? "s" : ""} non traitée{openAlerts.length - 5 > 1 ? "s" : ""} :
                  ouvrez l&apos;onglet Conversations pour les consulter.
                </p>
              ) : null}
            </section>
          ) : null}

          {/* Onglets */}
          <div
            role="tablist"
            aria-label="Sections de l'agent WhatsApp"
            className={cx(cardBase, "flex flex-col gap-1 p-1.5 sm:flex-row sm:items-center")}
          >
            {tabs.map((item) => {
              const Icon = item.icon;
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(item.key)}
                  className={cx(
                    "inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                    active
                      ? "bg-slate-900 text-white shadow-[0_8px_20px_-12px_rgba(15,23,42,0.7)]"
                      : "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {item.label}
                  {typeof item.count === "number" ? (
                    <span
                      className={cx(
                        "rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums",
                        active ? "bg-white/15 text-white" : "bg-slate-100 text-slate-600",
                      )}
                    >
                      {item.count}
                    </span>
                  ) : null}
                  {item.alert ? (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full bg-rose-500"
                      title="Intervention requise"
                      aria-label="Intervention requise"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>

          {convError && tab === "conversations" ? (
            <Alert tone="warning" title="Synchronisation des conversations interrompue">
              {convError}
            </Alert>
          ) : null}

          {tab === "config" ? (
            <SettingsPanel key={status.provider} status={status} onStatusRefresh={refreshStatus} />
          ) : tab === "prospects" ? (
            <ProspectsPanel
              status={status}
              onChanged={refreshConversations}
              onOpenConversations={() => {
                setTab("conversations");
                void refreshConversations();
              }}
            />
          ) : (
            <ConversationsPanel
              conversations={conversations.conversations}
              loading={convLoading}
              error={convError}
              focusConversationId={focusConversationId}
              onFocusHandled={handleFocusHandled}
              onChanged={refreshConversations}
              settings={status.settings}
              sessionConnected={Boolean(session && session.status === "CONNECTED")}
              onOpenProspects={() => setTab("prospects")}
            />
          )}
        </>
      )}
    </div>
  );
}
