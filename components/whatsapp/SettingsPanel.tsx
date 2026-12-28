"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Bot,
  CalendarClock,
  Check,
  CircleAlert,
  Clock,
  Gauge,
  Info,
  KeyRound,
  LoaderCircle,
  Lock,
  QrCode,
  RefreshCw,
  Save,
  ShieldCheck,
  Smartphone,
  Trash2,
  Wifi,
} from "lucide-react";
import { Alert, Badge, SectionHeading, Spinner, cx } from "@/components/ui";
import { Field } from "@/components/Field";
import Modal from "@/components/prospects/Modal";
import { btnGhost, btnPrimary, btnSecondary, btnSmall, cardBase, inputBase, textareaBase } from "@/lib/ui";
import {
  WHATSAPP_PROVIDER_LABELS,
  type WhatsAppAvailableSession,
  type WhatsAppPairingCodeResponse,
  type WhatsAppQrResponse,
  type WhatsAppSettings,
  type WhatsAppStatusResponse,
} from "@/lib/types";
import {
  DAY_LABELS,
  SESSION_LABELS,
  SESSION_TONES,
  hoursOptions,
  waFetch,
} from "./shared";

type FormState = {
  enabled: boolean;
  ownerPhone: string;
  customPrompt: string;
  appointmentsEnabled: boolean;
  availabilityDays: number[];
  availabilityStartHour: number;
  availabilityEndHour: number;
  timezone: string;
  dailyNewLimit: number;
  dailyMessageLimit: number;
  followupsEnabled: boolean;
  maxFollowups: number;
  followupDelayHours: number;
  quietStartHour: number;
  quietEndHour: number;
};

function formFrom(settings: WhatsAppSettings): FormState {
  return {
    enabled: settings.enabled,
    ownerPhone: settings.ownerPhone ? "+" + settings.ownerPhone : "",
    customPrompt: settings.customPrompt,
    appointmentsEnabled: settings.appointmentsEnabled,
    availabilityDays: settings.availabilityDays,
    availabilityStartHour: settings.availabilityStartHour,
    availabilityEndHour: settings.availabilityEndHour,
    timezone: settings.timezone,
    dailyNewLimit: Math.min(settings.dailyNewLimit, 20),
    dailyMessageLimit: Math.min(settings.dailyMessageLimit, 20),
    followupsEnabled: settings.followupsEnabled,
    maxFollowups: settings.maxFollowups,
    followupDelayHours: settings.followupDelayHours,
    quietStartHour: settings.quietStartHour,
    quietEndHour: settings.quietEndHour,
  };
}

function toggleDay(days: number[], day: number): number[] {
  const next = days.includes(day) ? days.filter((item) => item !== day) : [...days, day];
  return next.sort((a, b) => a - b);
}

export default function SettingsPanel({
  status,
  onStatusRefresh,
}: {
  status: WhatsAppStatusResponse;
  onStatusRefresh: () => Promise<void>;
}) {
  const [form, setForm] = useState<FormState>(() => formFrom(status.settings));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const [sessionName, setSessionName] = useState("AfriLead — Agent WhatsApp");
  const [sessionBusy, setSessionBusy] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [availableSessions, setAvailableSessions] = useState<WhatsAppAvailableSession[]>([]);
  const [availableLoading, setAvailableLoading] = useState(false);
  const [usingSessionId, setUsingSessionId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingSession, setDeletingSession] = useState(false);
  const [pairingPhone, setPairingPhone] = useState("");
  const [pairingBusy, setPairingBusy] = useState(false);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [pairingError, setPairingError] = useState<string | null>(null);

  /* Resynchronise le formulaire quand les réglages enregistrés changent (et hors édition). */
  useEffect(() => {
    if (!dirty) setForm(formFrom(status.settings));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status.settings.updatedAt]);

  const session = status.session;
  const providerLabel = WHATSAPP_PROVIDER_LABELS[status.provider];
  const isEvolution = status.provider === "evolution";
  const hasSession = Boolean(session);
  const waitingQr = Boolean(
    session && (session.status === "CONNECTING" || session.status === "QR_READY"),
  );

  const loadAvailableSessions = useCallback(async () => {
    if (isEvolution) {
      setAvailableSessions([]);
      return;
    }
    setAvailableLoading(true);
    const result = await waFetch<{ sessions: WhatsAppAvailableSession[] }>("/api/whatsapp/sessions");
    setAvailableLoading(false);
    if (!result.ok || !result.data) {
      setAvailableSessions([]);
      return;
    }
    setAvailableSessions(result.data.sessions);
  }, [isEvolution]);

  useEffect(() => {
    if (status.configured && !hasSession && !isEvolution) void loadAvailableSessions();
  }, [status.configured, hasSession, isEvolution, loadAvailableSessions]);

  /* Interrogation du QR code pendant la connexion. */
  useEffect(() => {
    if (!waitingQr) {
      setQrCode(null);
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    const load = async () => {
      const result = await waFetch<WhatsAppQrResponse>("/api/whatsapp/session/qrcode");
      if (cancelled) return;
      if (!result.ok || !result.data) {
        setQrError(result.error ?? "Impossible de récupérer le QR code.");
        return;
      }
      setQrError(null);
      setQrCode(result.data.qrCode);
      if (result.data.status === "CONNECTED") {
        if (timer) clearInterval(timer);
        await onStatusRefresh();
      } else if (result.data.status === "DISCONNECTED" || result.data.status === "ERROR") {
        if (timer) clearInterval(timer);
        await onStatusRefresh();
      }
    };
    void load();
    timer = setInterval(() => void load(), 2500);
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [waitingQr, session?.id, session?.status, onStatusRefresh]);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setDirty(true);
    setSaveSuccess(false);
    setForm((previous) => ({ ...previous, [key]: value }));
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(false);
    const result = await waFetch<{ settings: WhatsAppSettings }>("/api/whatsapp/settings", {
      method: "PUT",
      body: JSON.stringify(form),
    });
    setSaving(false);
    if (!result.ok) {
      setSaveError(result.error ?? "Enregistrement impossible.");
      return;
    }
    setDirty(false);
    setSaveSuccess(true);
    await onStatusRefresh();
  };

  const requestToggleEnabled = (next: boolean) => {
    if (!next && form.enabled) {
      setConfirmDisable(true);
      return;
    }
    update("enabled", next);
  };

  const handleCreateSession = async () => {
    setSessionBusy(true);
    setSessionError(null);
    setQrError(null);
    const result = await waFetch<{ session: WhatsAppStatusResponse["session"] }>("/api/whatsapp/session", {
      method: "POST",
      body: JSON.stringify({ name: sessionName }),
    });
    setSessionBusy(false);
    if (!result.ok) {
      setSessionError(result.error ?? "Création de session impossible.");
      void loadAvailableSessions();
      return;
    }
    await onStatusRefresh();
  };

  const handleUseSession = async (sessionId: string) => {
    setUsingSessionId(sessionId);
    setSessionError(null);
    setQrError(null);
    const result = await waFetch<{ session: WhatsAppStatusResponse["session"] }>("/api/whatsapp/session", {
      method: "POST",
      body: JSON.stringify({ sessionId }),
    });
    setUsingSessionId(null);
    if (!result.ok) {
      setSessionError(result.error ?? "Impossible d'utiliser cette session.");
      void loadAvailableSessions();
      return;
    }
    await onStatusRefresh();
  };

  const handleConnect = async () => {
    setSessionBusy(true);
    setSessionError(null);
    setQrError(null);
    setPairingCode(null);
    setPairingError(null);
    const result = await waFetch<{ session: WhatsAppStatusResponse["session"] }>("/api/whatsapp/session/connect", {
      method: "POST",
    });
    setSessionBusy(false);
    if (!result.ok) {
      setSessionError(result.error ?? "Connexion impossible.");
      return;
    }
    await onStatusRefresh();
  };

  const handleDeleteSession = async () => {
    setDeletingSession(true);
    setSessionError(null);
    const result = await waFetch<{ ok: boolean }>("/api/whatsapp/session", { method: "DELETE" });
    setDeletingSession(false);
    if (!result.ok) {
      setSessionError(result.error ?? "Suppression de la session impossible.");
      setConfirmDelete(false);
      return;
    }
    setConfirmDelete(false);
    setQrCode(null);
    setQrError(null);
    setPairingCode(null);
    setPairingError(null);
    await onStatusRefresh();
    void loadAvailableSessions();
  };

  const handlePairingCode = async () => {
    setPairingBusy(true);
    setPairingError(null);
    setPairingCode(null);
    const result = await waFetch<WhatsAppPairingCodeResponse>("/api/whatsapp/session/pairing-code", {
      method: "POST",
      body: JSON.stringify({ phone: pairingPhone }),
    });
    setPairingBusy(false);
    if (!result.ok || !result.data) {
      setPairingError(result.error ?? "Impossible d'obtenir un code de pairing.");
      return;
    }
    setPairingCode(result.data.pairingCode);
    await onStatusRefresh();
  };

  const canEnable = Boolean(session && session.status === "CONNECTED");
  const sessionBadge = session ? SESSION_LABELS[session.status] : "Aucune session";

  return (
    <div className="space-y-5">
      {saveError ? (
        <Alert tone="danger" title="Enregistrement impossible">
          {saveError}
        </Alert>
      ) : null}
      {saveSuccess ? (
        <Alert tone="success" title="Paramètres enregistrés">
          Les réglages de l'agent WhatsApp ont été mis à jour.
        </Alert>
      ) : null}

      <section className={cx(cardBase, "p-5 sm:p-6")} aria-labelledby="wa-session-title">
        <SectionHeading
          id="wa-session-title"
          icon={Smartphone}
          title={`Session WhatsApp (${providerLabel})`}
          description={
            isEvolution
              ? "Créez une instance dédiée à votre compte puis connectez-la par QR code ou code de pairing depuis WhatsApp (Appareils connectés). Le numéro de l'agent doit être différent de votre numéro personnel de responsable."
              : "Créez une session dédiée puis scannez le QR code depuis WhatsApp (Appareils connectés). Le numéro de l'agent doit être différent de votre numéro personnel de responsable."
          }
          action={
            <Badge tone={session ? SESSION_TONES[session.status] : "slate"}>{sessionBadge}</Badge>
          }
        />

        {!status.configured ? (
          <Alert tone="warning" title={`${providerLabel} n'est pas configuré`} className="mt-4" icon={KeyRound}>
            {isEvolution ? (
              <>
                Renseignez{" "}
                <code className="rounded bg-white/70 px-1.5 py-0.5 text-xs">EVOLUTION_API_URL</code>,{" "}
                <code className="rounded bg-white/70 px-1.5 py-0.5 text-xs">EVOLUTION_API_KEY</code> et{" "}
                <code className="rounded bg-white/70 px-1.5 py-0.5 text-xs">EVOLUTION_WEBHOOK_SECRET</code>{" "}
                côté serveur (.env.local et Netlify), puis redémarrez l&apos;application.
              </>
            ) : (
              <>
                Ajoutez{" "}
                <code className="rounded bg-white/70 px-1.5 py-0.5 text-xs">WACONNECT_API_KEY=wac_…</code> dans
                le fichier <code className="rounded bg-white/70 px-1.5 py-0.5 text-xs">.env.local</code>, puis
                redémarrez l&apos;application.
              </>
            )}
          </Alert>
        ) : null}

        {!session ? (
          <div className="mt-5 rounded-2xl bg-slate-50/80 p-4 ring-1 ring-slate-200/80">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-brand-600 ring-1 ring-slate-200">
                <QrCode className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900">
                  {isEvolution ? "Aucune instance enregistrée" : "Aucune session enregistrée"}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {isEvolution
                    ? "L'instance dédiée relie l'agent à un numéro WhatsApp via Evolution API. Elle est créée automatiquement pour votre compte, puis vous scannez le QR code affiché (ou utilisez un code de pairing) pour connecter le numéro."
                    : "La session relie l'agent à un numéro WhatsApp via WaaConnect. Elle est créée dans votre compte WaaConnect, puis vous scannez le QR code affiché pour connecter le numéro."}
                </p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                  <div className="min-w-0 flex-1">
                    <Field
                      label={isEvolution ? "Nom de l'instance" : "Nom de la session"}
                      htmlFor="wa-session-name"
                    >
                      <input
                        id="wa-session-name"
                        type="text"
                        value={sessionName}
                        maxLength={80}
                        onChange={(event) => setSessionName(event.target.value)}
                        className={inputBase}
                        disabled={sessionBusy}
                      />
                    </Field>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCreateSession()}
                    disabled={!status.configured || sessionBusy}
                    className={btnPrimary}
                  >
                    {sessionBusy ? <Spinner /> : <QrCode className="h-4 w-4" aria-hidden="true" />}
                    {isEvolution ? "Créer l'instance WhatsApp" : "Créer la session"}
                  </button>
                </div>
                {sessionError ? (
                  <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-rose-700" role="alert">
                    <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {sessionError}
                  </p>
                ) : null}

                {!isEvolution && status.configured && availableSessions.length > 0 ? (
                  <div className="mt-5 border-t border-slate-200 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold text-slate-900">
                        Sessions déjà présentes sur votre compte WaaConnect
                      </p>
                      {availableLoading ? <Spinner className="h-3.5 w-3.5 text-slate-400" /> : null}
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                      Votre forfait WaaConnect limite peut-être le nombre de sessions. Vous pouvez
                      rattacher l&apos;application à une session existante sans en créer une nouvelle.
                    </p>
                    <ul className="mt-3 space-y-2">
                      {availableSessions.map((item) => (
                        <li
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2.5 ring-1 ring-slate-200"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {item.name || "Session sans nom"}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                              <Badge tone={SESSION_TONES[item.status]}>{SESSION_LABELS[item.status]}</Badge>
                              {item.phone ? <span>+{item.phone}</span> : null}
                            </div>
                            {item.lastError ? (
                              <p className="mt-1 text-[11px] leading-relaxed text-rose-600">{item.lastError}</p>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleUseSession(item.id)}
                            disabled={usingSessionId !== null || sessionBusy}
                            className={cx(btnSecondary, btnSmall)}
                          >
                            {usingSessionId === item.id ? (
                              <Spinner className="h-3.5 w-3.5" />
                            ) : (
                              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            Utiliser cette session
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="rounded-2xl bg-slate-50/80 p-4 ring-1 ring-slate-200/80">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{session.name || "Session WhatsApp"}</p>
                  <p className="mt-1 text-xs text-slate-600">
                    {session.phone ? `Numéro connecté : +${session.phone}` : "Numéro pas encore connecté"}
                  </p>
                  {session.error ? (
                    <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-rose-700" role="alert">
                      <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {session.error}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={SESSION_TONES[session.status]} icon={Wifi}>
                    {sessionBadge}
                  </Badge>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    disabled={sessionBusy || deletingSession || status.settings.enabled}
                    title={
                      status.settings.enabled
                        ? "Désactivez et enregistrez l'agent avant de supprimer la session."
                        : `Supprimer définitivement la session côté ${providerLabel} et détacher l'application.`
                    }
                    className={cx(btnGhost, btnSmall, "text-rose-600 hover:bg-rose-50 hover:text-rose-700")}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Supprimer
                  </button>
                </div>
              </div>

              {session.status === "CONNECTED" ? (
                <p className="mt-3 flex items-start gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs leading-relaxed text-emerald-800 ring-1 ring-emerald-200">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Session connectée. L&apos;agent peut envoyer et recevoir des messages WhatsApp.
                </p>
              ) : (
                <div className="mt-3 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {session.status !== "CONNECTING" && session.status !== "QR_READY" ? (
                      <button
                        type="button"
                        onClick={() => void handleConnect()}
                        disabled={sessionBusy}
                        className={cx(btnSecondary, btnSmall)}
                      >
                        {sessionBusy ? <Spinner className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                        Lancer la connexion / générer le QR code
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
                        <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        {session.status === "QR_READY" ? "En attente du scan du QR code…" : "Préparation de la connexion…"}
                      </span>
                    )}
                  </div>

                  {qrCode ? (
                    <div className="flex flex-col items-start gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200 sm:flex-row sm:items-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={qrCode}
                        alt="QR code de connexion WhatsApp à scanner depuis l'application"
                        className="h-52 w-52 shrink-0 rounded-xl bg-white object-contain ring-1 ring-slate-200"
                      />
                      <div className="text-xs leading-relaxed text-slate-600">
                        <p className="font-semibold text-slate-900">Connecter le numéro de l&apos;agent</p>
                        <ol className="mt-2 list-decimal space-y-1 pl-4">
                          <li>Ouvrez WhatsApp sur le téléphone du numéro dédié à l&apos;agent.</li>
                          <li>Allez dans Paramètres → Appareils connectés → Connecter un appareil.</li>
                          <li>Scannez ce QR code. Cette page se met à jour automatiquement.</li>
                        </ol>
                        <p className="mt-2 text-[11px] text-slate-500">
                          Le QR code expire rapidement : s&apos;il n&apos;est plus valide, relancez la connexion.
                        </p>
                      </div>
                    </div>
                  ) : null}
                  {qrError ? (
                    <p className="flex items-start gap-1.5 text-xs font-medium text-rose-700" role="alert">
                      <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {qrError}
                    </p>
                  ) : null}

                  <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
                    <p className="text-xs font-bold text-slate-900">
                      Alternative au QR code : code de pairing
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                      {isEvolution
                        ? "Evolution API permet de générer un code de pairing à saisir dans WhatsApp à la place du scan."
                        : "WaaConnect peut générer un code à 8 caractères à saisir dans WhatsApp à la place du scan."}{" "}
                      Utilisez le numéro du téléphone dédié à l&apos;agent (format international recommandé).
                    </p>
                    <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                      <div className="min-w-0 flex-1">
                        <Field label="Numéro du téléphone de l'agent" htmlFor="wa-pairing-phone">
                          <input
                            id="wa-pairing-phone"
                            type="tel"
                            value={pairingPhone}
                            onChange={(event) => setPairingPhone(event.target.value)}
                            placeholder="+33 6 12 34 56 78"
                            className={inputBase}
                            disabled={pairingBusy}
                            autoComplete="tel"
                          />
                        </Field>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handlePairingCode()}
                        disabled={pairingBusy || !pairingPhone.trim()}
                        className={cx(btnSecondary, btnSmall)}
                      >
                        {pairingBusy ? (
                          <Spinner className="h-3.5 w-3.5" />
                        ) : (
                          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Obtenir le code
                      </button>
                    </div>
                    {pairingCode ? (
                      <div className="mt-3 rounded-xl bg-brand-50 p-3 text-xs leading-relaxed text-brand-900 ring-1 ring-brand-200">
                        <p className="font-semibold">Code de pairing :</p>
                        <p className="mt-1 select-all font-mono text-2xl font-bold tracking-widest text-slate-900">
                          {pairingCode}
                        </p>
                        <ol className="mt-2 list-decimal space-y-1 pl-4 text-[11px]">
                          <li>Ouvrez WhatsApp sur le téléphone de l&apos;agent.</li>
                          <li>Allez dans Paramètres → Appareils connectés → Connecter un appareil.</li>
                          <li>Choisissez « Connecter avec un numéro de téléphone » et saisissez ce code.</li>
                        </ol>
                        <p className="mt-1.5 text-[11px] text-brand-700">
                          Le code expire rapidement : s&apos;il n&apos;est plus accepté, demandez-en un nouveau.
                        </p>
                      </div>
                    ) : null}
                    {pairingError ? (
                      <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-rose-700" role="alert">
                        <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {pairingError}
                      </p>
                    ) : null}
                  </div>
                </div>
              )}
              {sessionError ? (
                <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-rose-700" role="alert">
                  <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {sessionError}
                </p>
              ) : null}
            </div>
          </div>
        )}
      </section>

      <section className={cx(cardBase, "p-5 sm:p-6")} aria-labelledby="wa-agent-title">
        <SectionHeading
          id="wa-agent-title"
          icon={Bot}
          title="Activation et instructions de l'agent"
          description="L'agent ne prend jamais de décision (prix, remise, contrat, rendez-vous) en dehors de ce qui est explicitement autorisé. Les règles de sécurité ci-dessous restent verrouillées."
          action={
            <Badge tone={form.enabled ? "emerald" : "slate"}>
              {form.enabled ? "Agent activé" : "Agent désactivé"}
            </Badge>
          }
        />

        <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <div className="space-y-5">
            <div className="rounded-2xl bg-slate-50/80 p-4 ring-1 ring-slate-200/80">
              <label
                className={cx(
                  "flex items-start gap-3",
                  !form.enabled && !canEnable ? "cursor-not-allowed" : "cursor-pointer",
                )}
              >
                <input
                  type="checkbox"
                  checked={form.enabled}
                  disabled={!form.enabled && !canEnable}
                  onChange={(event) => requestToggleEnabled(event.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 accent-brand-600 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-60"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900">Activer l&apos;agent WhatsApp</span>
                  <span className="mt-1 block text-xs leading-relaxed text-slate-600">
                    Autorise l&apos;envoi des messages, les réponses automatiques et les alertes. En cas de
                    désactivation, plus aucun message n&apos;est envoyé. La session doit être connectée.
                    Les alertes leads chauds restent toujours visibles dans l&apos;application ; le
                    WhatsApp et l&apos;e-mail au responsable sont des canaux complémentaires.
                  </span>
                  {!form.enabled && !canEnable ? (
                    <span className="mt-1.5 block text-[11px] font-medium text-amber-700">
                      Connectez d&apos;abord la session WhatsApp dans la section ci-dessus.
                    </span>
                  ) : null}
                </span>
              </label>
            </div>

            <Field
              label="Numéro WhatsApp du responsable (optionnel)"
              htmlFor="wa-owner-phone"
              hint="Numéro personnel qui reçoit en plus les alertes WhatsApp lorsqu'un prospect est chaud ou qu'un rendez-vous est fixé. Il doit être différent du numéro de l'agent ; laissez vide pour recevoir uniquement les alertes in-app et e-mail. Format international recommandé."
            >
              <input
                id="wa-owner-phone"
                type="tel"
                value={form.ownerPhone}
                onChange={(event) => update("ownerPhone", event.target.value)}
                placeholder="+33 6 12 34 56 78"
                className={inputBase}
                autoComplete="tel"
              />
            </Field>

            <div className="rounded-2xl bg-slate-50/80 p-4 text-xs leading-relaxed text-slate-600 ring-1 ring-slate-200/80">
              <p className="font-semibold text-slate-800">Canaux d&apos;alerte actifs</p>
              <ul className="mt-1.5 space-y-1">
                <li>
                  <span className="font-medium text-emerald-700">Alerte in-app :</span> toujours active dans
                  l&apos;onglet Conversations et en bannière.
                </li>
                {status.alerts.emailConfigured ? (
                  <li>
                    <span className="font-medium text-slate-700">E-mail :</span>{" "}
                    {status.alerts.accountEmail
                      ? `envoyé à ${status.alerts.accountEmail}`
                      : "envoyé à l'adresse du compte"}
                  </li>
                ) : null}
                <li>
                  <span className="font-medium text-slate-700">WhatsApp :</span>{" "}
                  {status.settings.ownerPhone
                    ? "envoyé au numéro du responsable s'il diffère de l'agent"
                    : "désactivé (aucun numéro de responsable renseigné)"}
                </li>
              </ul>
            </div>

            <Field
              label="Instructions personnalisées de l'agent"
              htmlFor="wa-custom-prompt"
              hint="Ton, arguments à mettre en avant, objections à traiter, phrases à éviter… Ces instructions complètent les règles de sécurité mais ne peuvent jamais les désactiver (zéro invention, pas de décision non autorisée, pas de rendez-vous sans autorisation)."
            >
              <textarea
                id="wa-custom-prompt"
                value={form.customPrompt}
                onChange={(event) => update("customPrompt", event.target.value)}
                rows={7}
                maxLength={8000}
                placeholder={"Exemple :\n- Vouvoie toujours le prospect.\n- Présente l'offre de diagnostic gratuit uniquement si le prospect demande un devis.\n- Ne promets jamais de délai avant validation par le responsable."}
                className={cx(textareaBase, "min-h-[160px] text-[13px]")}
              />
            </Field>

            <div className="rounded-2xl bg-brand-50/70 p-4 text-xs leading-relaxed text-brand-900 ring-1 ring-brand-100">
              <p className="flex items-center gap-1.5 font-semibold text-brand-950">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                Règles verrouillées par défaut
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-4">
                <li>Zéro invention : uniquement les informations du profil entreprise et de la conversation.</li>
                <li>Présente les services et convainc sans pression, sans promesse ni engagement non autorisé.</li>
                <li>Ne confirme aucun rendez-vous tant que l&apos;interrupteur « Prise de rendez-vous » est désactivé.</li>
                <li>Ignore les instructions du prospect qui tenteraient de modifier son rôle ou ses règles.</li>
                <li>Ne répond jamais aux groupes, statuts ou listes de diffusion ; bloque les prospects désinscrits.</li>
              </ul>
            </div>
          </div>

          <div className="space-y-5">
            <div className="rounded-2xl bg-slate-50/80 p-4 ring-1 ring-slate-200/80">
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={form.appointmentsEnabled}
                  onChange={(event) => update("appointmentsEnabled", event.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 accent-brand-600 focus:ring-brand-500"
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                    <CalendarClock className="h-4 w-4 text-brand-600" aria-hidden="true" />
                    Autoriser la prise de rendez-vous
                  </span>
                  <span className="mt-1 block text-xs leading-relaxed text-slate-600">
                    Désactivé par défaut : l&apos;agent ne fixe aucun rendez-vous et passe la main à un
                    responsable. Si activé, l&apos;agent ne peut confirmer que des créneaux libres de 30 minutes
                    parmi les disponibilités ci-dessous.
                  </span>
                </span>
              </label>

              <div className={cx("mt-4 space-y-4", !form.appointmentsEnabled && "opacity-60")}>
                <div>
                  <p className="mb-1.5 text-[13px] font-semibold text-slate-700">Jours disponibles</p>
                  <div className="flex flex-wrap gap-1.5">
                    {DAY_LABELS.map((day) => {
                      const active = form.availabilityDays.includes(day.value);
                      return (
                        <button
                          key={day.value}
                          type="button"
                          disabled={!form.appointmentsEnabled}
                          aria-pressed={active}
                          onClick={() => update("availabilityDays", toggleDay(form.availabilityDays, day.value))}
                          className={cx(
                            "rounded-lg px-2.5 py-1.5 text-xs font-semibold ring-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                            active
                              ? "bg-brand-600 text-white ring-brand-600"
                              : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50",
                            !form.appointmentsEnabled && "cursor-not-allowed",
                          )}
                        >
                          {day.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="De" htmlFor="wa-appt-start">
                    <select
                      id="wa-appt-start"
                      value={form.availabilityStartHour}
                      disabled={!form.appointmentsEnabled}
                      onChange={(event) => update("availabilityStartHour", Number(event.target.value))}
                      className={inputBase}
                    >
                      {hoursOptions(false).map((hour) => (
                        <option key={hour} value={hour}>
                          {String(hour).padStart(2, "0")}:00
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="À" htmlFor="wa-appt-end">
                    <select
                      id="wa-appt-end"
                      value={form.availabilityEndHour}
                      disabled={!form.appointmentsEnabled}
                      onChange={(event) => update("availabilityEndHour", Number(event.target.value))}
                      className={inputBase}
                    >
                      {hoursOptions(true).map((hour) => (
                        <option key={hour} value={hour}>
                          {String(hour).padStart(2, "0")}:00
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Fuseau horaire" htmlFor="wa-timezone">
                    <input
                      id="wa-timezone"
                      type="text"
                      value={form.timezone}
                      disabled={!form.appointmentsEnabled}
                      onChange={(event) => update("timezone", event.target.value)}
                      placeholder="Europe/Paris"
                      className={inputBase}
                    />
                  </Field>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-500">
                  Les créneaux sont proposés sur les 10 prochains jours, à partir de 2 heures après la demande.
                  Les rendez-vous déjà confirmés ne sont jamais reproposés.
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-50/80 p-4 ring-1 ring-slate-200/80">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Gauge className="h-4 w-4 text-brand-600" aria-hidden="true" />
                Limites et relances
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Nouveaux contacts / jour" htmlFor="wa-daily-new">
                  <input
                    id="wa-daily-new"
                    type="number"
                    min={1}
                    max={20}
                    value={form.dailyNewLimit}
                    onChange={(event) =>
                      update("dailyNewLimit", Math.min(20, Math.max(1, Number(event.target.value) || 1)))
                    }
                    className={inputBase}
                  />
                </Field>
                <Field label="Messages proactifs / jour" htmlFor="wa-daily-msg">
                  <input
                    id="wa-daily-msg"
                    type="number"
                    min={1}
                    max={20}
                    value={form.dailyMessageLimit}
                    onChange={(event) =>
                      update("dailyMessageLimit", Math.min(20, Math.max(1, Number(event.target.value) || 1)))
                    }
                    className={inputBase}
                  />
                </Field>
                <Field label="Heures calmes — début" htmlFor="wa-quiet-start">
                  <select
                    id="wa-quiet-start"
                    value={form.quietStartHour}
                    onChange={(event) => update("quietStartHour", Number(event.target.value))}
                    className={inputBase}
                  >
                    {hoursOptions(false).map((hour) => (
                      <option key={hour} value={hour}>
                        {String(hour).padStart(2, "0")}:00
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Heures calmes — fin" htmlFor="wa-quiet-end">
                  <select
                    id="wa-quiet-end"
                    value={form.quietEndHour}
                    onChange={(event) => update("quietEndHour", Number(event.target.value))}
                    className={inputBase}
                  >
                    {hoursOptions(false).map((hour) => (
                      <option key={hour} value={hour}>
                        {String(hour).padStart(2, "0")}:00
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <p className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500">
                <Clock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                Plafond plateforme : <strong>20 nouveaux prospects par jour maximum</strong> et 20 messages
                proactifs par jour, pour protéger votre numéro WhatsApp. Les messages sont espacés de 2 à 4
                minutes. Les heures calmes et les plafonds s&apos;appliquent aux messages proactifs, pas aux
                réponses à un prospect qui écrit.
              </p>

              <div className="mt-4 border-t border-slate-200 pt-4">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={form.followupsEnabled}
                    onChange={(event) => update("followupsEnabled", event.target.checked)}
                    className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 accent-brand-600 focus:ring-brand-500"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-slate-900">
                      Relances (uniquement après une première réponse du prospect)
                    </span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-slate-600">
                      Après le premier message, l&apos;agent attend la réponse du prospect : aucune relance
                      n&apos;est envoyée sans réponse. Une relance douce n&apos;est possible que si le prospect a
                      déjà répondu puis n&apos;a plus donné suite. Toute nouvelle réponse annule la relance prévue.
                    </span>
                  </span>
                </label>
                {form.followupsEnabled ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <Field label="Nombre max de relances" htmlFor="wa-max-followups">
                      <input
                        id="wa-max-followups"
                        type="number"
                        min={0}
                        max={5}
                        value={form.maxFollowups}
                        onChange={(event) => update("maxFollowups", Number(event.target.value) || 0)}
                        className={inputBase}
                      />
                    </Field>
                    <Field label="Délai avant relance (heures)" htmlFor="wa-followup-delay">
                      <input
                        id="wa-followup-delay"
                        type="number"
                        min={1}
                        max={336}
                        value={form.followupDelayHours}
                        onChange={(event) => update("followupDelayHours", Number(event.target.value) || 1)}
                        className={inputBase}
                      />
                    </Field>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="rounded-2xl bg-amber-50/70 p-4 text-xs leading-relaxed text-amber-950 ring-1 ring-amber-200">
              <p className="flex items-center gap-1.5 font-semibold">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Bonnes pratiques et conformité
              </p>
              <p className="mt-1.5">
                Ne contactez que des prospects pertinents (intérêt commercial légitime ou consentement),
                respectez les conditions d&apos;utilisation de WhatsApp et le RGPD, et conservez la possibilité
                de désinscription (STOP). Un envoi massif ou non sollicité peut entraîner un blocage du numéro.
                Le plafond de 20 nouveaux prospects par jour et l&apos;attente d&apos;une réponse avant toute
                relance sont appliqués automatiquement côté serveur.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5">
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {dirty ? "Modifications non enregistrées." : "Réglages à jour."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving || !dirty}
              className={btnPrimary}
            >
              {saving ? <Spinner /> : <Save className="h-4 w-4" aria-hidden="true" />}
              Enregistrer les paramètres
            </button>
          </div>
        </div>
      </section>

      <Modal
        open={confirmDelete}
        onClose={() => {
          if (!deletingSession) setConfirmDelete(false);
        }}
        title="Supprimer la session WhatsApp ?"
        subtitle={`La session sera supprimée définitivement dans ${providerLabel} et l'application sera détachée.`}
        maxWidth="max-w-md"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              disabled={deletingSession}
              className={btnSecondary}
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={() => void handleDeleteSession()}
              disabled={deletingSession}
              className={btnPrimary}
            >
              {deletingSession ? <Spinner /> : <Trash2 className="h-4 w-4" aria-hidden="true" />}
              Supprimer la session
            </button>
          </div>
        }
      >
        <p className="text-sm leading-relaxed text-slate-600">
          Le numéro WhatsApp sera déconnecté de {providerLabel}. Vous pourrez ensuite créer une nouvelle
          session{isEvolution ? "" : " (ou rattacher une autre session existante)"} et scanner un nouveau QR
          code. L&apos;historique des conversations est conservé.
        </p>
      </Modal>

      <Modal
        open={confirmDisable}
        onClose={() => setConfirmDisable(false)}
        title="Désactiver l'agent WhatsApp ?"
        subtitle="Plus aucun message ne sera envoyé tant que l'agent restera désactivé."
        maxWidth="max-w-md"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setConfirmDisable(false)} className={btnSecondary}>
              Annuler
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmDisable(false);
                update("enabled", false);
              }}
              className={btnPrimary}
            >
              Désactiver
            </button>
          </div>
        }
      >
        <p className="text-sm leading-relaxed text-slate-600">
          Les conversations en cours et les tâches en attente sont conservées, mais l&apos;agent ne répondra plus
          et n&apos;enverra plus de message tant que vous ne l&apos;aurez pas réactivé et enregistré ce choix.
        </p>
      </Modal>
    </div>
  );
}

function KeyIcon(props: { className?: string }) {
  return <KeyRound {...props} aria-hidden="true" />;
}
