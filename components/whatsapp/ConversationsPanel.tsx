"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  BellRing,
  CalendarClock,
  Check,
  CircleAlert,
  Clock,
  MessageCircle,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  UserRound,
  Users,
  XCircle,
} from "lucide-react";
import { Alert, Badge, EmptyState, SectionHeading, Skeleton, Spinner, cx } from "@/components/ui";
import Modal from "@/components/prospects/Modal";
import {
  btnGhost,
  btnPrimary,
  btnSecondary,
  btnSmall,
  btnWhatsApp,
  cardBase,
  inputBase,
  textareaBase,
} from "@/lib/ui";
import {
  WA_STATUS_LABELS,
  WA_TEMPERATURE_LABELS,
  type WhatsAppAlert,
  type WhatsAppConversationDetail,
  type WhatsAppConversationSummary,
  type WhatsAppSettings,
} from "@/lib/types";
import {
  ALERT_STATUS_LABELS,
  ALERT_TONES,
  CONVERSATION_TONES,
  TEMPERATURE_TONES,
  displayPhone,
  formatDateTime,
  formatFullDateTime,
  waFetch,
} from "./shared";

type FilterKey = "all" | "attention" | "active" | "hot" | "closed";

const SCHEDULED_KIND_LABELS: Record<"initial" | "reply" | "followup", string> = {
  initial: "Premier message",
  reply: "Réponse",
  followup: "Relance",
};

const FILTER_LABELS: Record<FilterKey, string> = {
  all: "Toutes",
  attention: "Intervention requise",
  active: "Actives",
  hot: "Chauds",
  closed: "Clôturées / désinscrits",
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function SenderBubble({
  message,
}: {
  message: WhatsAppConversationDetail["messages"][number];
}) {
  if (message.sender === "system") {
    return (
      <div className="flex justify-center">
        <p className="max-w-md rounded-full bg-slate-200/80 px-3 py-1 text-center text-[11px] font-medium text-slate-600">
          {message.content}
        </p>
      </div>
    );
  }
  const outgoing = message.direction === "out";
  const senderLabel =
    message.sender === "prospect"
      ? "Prospect"
      : message.sender === "owner"
        ? "Vous (message manuel)"
        : "Agent IA";
  const bubbleClass =
    message.sender === "owner"
      ? "bg-slate-900 text-white rounded-br-md"
      : message.sender === "agent"
        ? "bg-gradient-to-br from-brand-600 via-brand-600 to-violet-600 text-white rounded-br-md"
        : "bg-white text-slate-800 ring-1 ring-slate-900/[0.06] rounded-bl-md";
  return (
    <div className={cx("flex flex-col", outgoing ? "items-end" : "items-start")}>
      <div className="mb-1 flex flex-wrap items-center gap-1.5 px-1 text-[10.5px] text-slate-500">
        <span className="font-semibold text-slate-600">{senderLabel}</span>
        <span aria-hidden="true">·</span>
        <span>{formatDateTime(message.createdAt)}</span>
        {outgoing && message.status === "sending" ? (
          <span className="inline-flex items-center gap-1 font-medium text-amber-600">
            <Clock className="h-3 w-3" aria-hidden="true" />
            Envoi…
          </span>
        ) : null}
        {outgoing && message.status === "sent" ? (
          <span className="inline-flex items-center gap-0.5 font-medium text-emerald-600">
            <Check className="h-3 w-3" aria-hidden="true" />
            Envoyé
          </span>
        ) : null}
      </div>
      <div
        className={cx(
          "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed shadow-sm sm:max-w-[75%]",
          bubbleClass,
        )}
      >
        {message.content}
      </div>
      {outgoing && message.status === "failed" ? (
        <p className="mt-1 flex items-start gap-1.5 px-1 text-[11px] font-medium text-rose-700" role="alert">
          <CircleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          Échec de l&apos;envoi{message.error ? ` : ${message.error}` : "."}
        </p>
      ) : null}
    </div>
  );
}

export default function ConversationsPanel({
  conversations,
  loading,
  error,
  focusConversationId,
  onFocusHandled,
  onChanged,
  settings,
  sessionConnected,
  onOpenProspects,
}: {
  conversations: WhatsAppConversationSummary[];
  loading: boolean;
  error: string | null;
  focusConversationId: number | null;
  onFocusHandled: () => void;
  onChanged: () => Promise<void> | void;
  settings: WhatsAppSettings;
  sessionConnected: boolean;
  onOpenProspects: () => void;
}) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<WhatsAppConversationDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [query, setQuery] = useState("");

  const activeIdRef = useRef<number | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);

  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  /* Sélection automatique quand la liste arrive ou change. */
  useEffect(() => {
    if (conversations.length === 0) {
      setSelectedId(null);
      setDetail(null);
      activeIdRef.current = null;
      return;
    }
    setSelectedId((current) => {
      if (current !== null && conversations.some((item) => item.id === current)) return current;
      const attention = conversations.find((item) => item.status === "needs_human");
      return (attention ?? conversations[0]).id;
    });
  }, [conversations]);

  /* Focus demandé depuis une alerte. */
  useEffect(() => {
    if (focusConversationId === null) return;
    activeIdRef.current = focusConversationId;
    setSelectedId(focusConversationId);
    onFocusHandled();
  }, [focusConversationId, onFocusHandled]);

  /* Vide les champs de réponse quand on change de conversation. */
  useEffect(() => {
    setReplyText("");
    setSendError(null);
    setActionError(null);
  }, [selectedId]);

  const loadDetail = useCallback(async (id: number, silent: boolean) => {
    if (!silent) {
      setDetailLoading(true);
      setDetailError(null);
    }
    const response = await waFetch<{ conversation: WhatsAppConversationDetail }>(
      `/api/whatsapp/conversations/${id}`,
    );
    if (activeIdRef.current !== id) return;
    if (!silent) setDetailLoading(false);
    if (!response.ok || !response.data) {
      if (silent) return;
      setDetailError(response.error ?? "Impossible de charger la conversation.");
      return;
    }
    setDetailError(null);
    setDetail(response.data.conversation);
  }, []);

  /* Charge le détail à la sélection + rafraîchissement périodique. */
  useEffect(() => {
    activeIdRef.current = selectedId;
    if (selectedId === null) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    setDetail(null);
    void loadDetail(selectedId, false);
    const timer = setInterval(() => void loadDetail(selectedId, true), 3000);
    return () => clearInterval(timer);
  }, [selectedId, loadDetail]);

  /* Défilement vers le dernier message. */
  const lastMessageKey = detail
    ? `${detail.id}:${detail.messages.length}:${detail.messages[detail.messages.length - 1]?.id ?? 0}:${detail.messages[detail.messages.length - 1]?.status ?? ""}`
    : "";
  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [lastMessageKey]);

  const counts = useMemo(() => {
    const result: Record<FilterKey, number> = {
      all: conversations.length,
      attention: 0,
      active: 0,
      hot: 0,
      closed: 0,
    };
    for (const item of conversations) {
      if (item.status === "needs_human") result.attention += 1;
      if (item.status === "active") result.active += 1;
      if (item.status === "closed" || item.status === "opted_out") result.closed += 1;
      if (item.temperature === "hot" && item.status !== "closed" && item.status !== "opted_out") {
        result.hot += 1;
      }
    }
    return result;
  }, [conversations]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return conversations.filter((item) => {
      if (filter === "attention" && item.status !== "needs_human") return false;
      if (filter === "active" && item.status !== "active") return false;
      if (filter === "hot" && item.temperature !== "hot") return false;
      if (filter === "closed" && item.status !== "closed" && item.status !== "opted_out") {
        return false;
      }
      if (!needle) return true;
      return [item.name, item.phone, item.summary, item.lastMessage ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [conversations, filter, query]);

  const runAction = async (action: "pause" | "resume" | "close") => {
    if (selectedId === null) return;
    setActionBusy(action);
    setActionError(null);
    const response = await waFetch<{ conversation: WhatsAppConversationDetail }>(
      `/api/whatsapp/conversations/${selectedId}`,
      {
        method: "PATCH",
        body: JSON.stringify({ action }),
      },
    );
    setActionBusy(null);
    setConfirmClose(false);
    if (!response.ok || !response.data) {
      setActionError(response.error ?? "Action impossible.");
      return;
    }
    setDetail(response.data.conversation);
    await onChanged();
    void loadDetail(selectedId, true);
  };

  const sendReply = async (event?: FormEvent) => {
    event?.preventDefault();
    if (selectedId === null) return;
    const message = replyText.trim();
    if (!message || sending) return;
    setSending(true);
    setSendError(null);
    const response = await waFetch<{ conversation: WhatsAppConversationDetail }>(
      `/api/whatsapp/conversations/${selectedId}/messages`,
      {
        method: "POST",
        body: JSON.stringify({ message }),
      },
    );
    setSending(false);
    if (!response.ok || !response.data) {
      setSendError(response.error ?? "Envoi impossible.");
      await loadDetail(selectedId, true);
      await onChanged();
      return;
    }
    setReplyText("");
    setDetail(response.data.conversation);
    await onChanged();
    void loadDetail(selectedId, true);
  };

  const selectedSummary = conversations.find((item) => item.id === selectedId) ?? null;
  const conversation = detail ?? null;
  const status = conversation?.status ?? selectedSummary?.status ?? null;
  const isOptedOut = status === "opted_out";
  const isClosed = status === "closed";
  const canReply = Boolean(conversation) && !isOptedOut && !isClosed;

  return (
    <div className="space-y-5">
      {error ? (
        <Alert tone="warning" title="Synchronisation des conversations interrompue">
          {error}
        </Alert>
      ) : null}

      {conversations.length === 0 ? (
        <section className={cx(cardBase, "p-2")}>
          <EmptyState
            icon={MessageCircle}
            title="Aucune conversation WhatsApp"
            description="Choisissez des prospects dans l'onglet « Prospects à contacter » puis confirmez le lancement. L'agent envoie le premier message et la conversation apparaît ici."
          >
            <button type="button" onClick={onOpenProspects} className={btnPrimary}>
              <Users className="h-4 w-4" aria-hidden="true" />
              Choisir des prospects
            </button>
          </EmptyState>
        </section>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
          {/* Liste des conversations */}
          <section className={cx(cardBase, "flex min-h-0 flex-col p-4 sm:p-5")} aria-label="Liste des conversations">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <MessageCircle className="h-4 w-4 text-brand-600" aria-hidden="true" />
                Conversations
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-slate-600">
                  {conversations.length}
                </span>
              </h2>
              {loading ? <Spinner className="h-4 w-4 text-slate-400" /> : null}
            </div>

            <div className="relative mt-3">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Rechercher…"
                aria-label="Rechercher une conversation"
                className={cx(inputBase, "py-2 pl-9 text-xs")}
              />
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {(Object.keys(FILTER_LABELS) as FilterKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  aria-pressed={filter === key}
                  className={cx(
                    "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                    filter === key
                      ? "bg-slate-900 text-white ring-slate-900"
                      : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50",
                  )}
                >
                  {FILTER_LABELS[key]}
                  <span
                    className={cx(
                      "rounded-full px-1 text-[10px] font-bold tabular-nums",
                      filter === key ? "bg-white/15" : "bg-slate-100 text-slate-500",
                    )}
                  >
                    {counts[key]}
                  </span>
                </button>
              ))}
            </div>

            <div className="mt-3 max-h-[560px] space-y-1.5 overflow-y-auto pr-1 xl:max-h-[calc(100vh-300px)]">
              {filtered.length === 0 ? (
                <p className="rounded-xl bg-slate-50 px-3 py-6 text-center text-xs text-slate-500">
                  Aucune conversation ne correspond à ce filtre.
                </p>
              ) : (
                filtered.map((item) => {
                  const active = item.id === selectedId;
                  const hot = item.temperature === "hot";
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      aria-current={active ? "true" : undefined}
                      className={cx(
                        "flex w-full items-start gap-3 rounded-2xl p-3 text-left ring-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                        active
                          ? "bg-brand-50/70 ring-brand-300"
                          : "bg-white ring-slate-200/80 hover:bg-slate-50 hover:ring-slate-300",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cx(
                          "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[11px] font-bold uppercase text-white ring-1 ring-inset ring-white/20",
                          item.status === "needs_human"
                            ? "bg-gradient-to-br from-rose-500 to-rose-600"
                            : item.status === "active"
                              ? "bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500"
                              : "bg-gradient-to-br from-slate-400 to-slate-500",
                        )}
                      >
                        {initials(item.name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-2">
                          <span className="truncate text-[13px] font-bold text-slate-900">{item.name}</span>
                          <span className="shrink-0 text-[10.5px] text-slate-400">
                            {formatDateTime(item.lastMessageAt ?? item.updatedAt)}
                          </span>
                        </span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-1">
                          <Badge tone={CONVERSATION_TONES[item.status]} className="px-2 py-0.5 text-[10px]">
                            {WA_STATUS_LABELS[item.status]}
                          </Badge>
                          {item.temperature !== "cold" ? (
                            <Badge
                              tone={TEMPERATURE_TONES[item.temperature]}
                              className="px-2 py-0.5 text-[10px]"
                            >
                              {WA_TEMPERATURE_LABELS[item.temperature]}
                            </Badge>
                          ) : null}
                          {item.hasAppointment ? (
                            <Badge tone="violet" className="px-2 py-0.5 text-[10px]">
                              RDV
                            </Badge>
                          ) : null}
                        </span>
                        <span className="mt-1 block truncate text-[11.5px] leading-relaxed text-slate-500">
                          {item.lastMessage ?? "Aucun message échangé pour le moment"}
                        </span>
                        {item.scheduledAt && item.status === "active" ? (
                          <span className="mt-1 inline-flex items-center gap-1 text-[10.5px] font-semibold text-brand-700">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {SCHEDULED_KIND_LABELS[item.scheduledKind ?? "initial"]} prévu{" "}
                            {formatDateTime(item.scheduledAt)}
                          </span>
                        ) : null}
                        {hot && item.status !== "closed" && item.status !== "opted_out" ? (
                          <span className="mt-1 inline-flex items-center gap-1 text-[10.5px] font-semibold text-rose-600">
                            <Sparkles className="h-3 w-3" aria-hidden="true" />
                            Lead chaud détecté
                          </span>
                        ) : null}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          {/* Détail de la conversation */}
          <section
            className={cx(cardBase, "flex min-h-0 flex-col p-4 sm:p-5")}
            aria-label="Détail de la conversation"
            aria-live="polite"
          >
            {detailError ? (
              <Alert
                tone="warning"
                title="Conversation indisponible"
                className="mb-4"
                action={
                  selectedId !== null ? (
                    <button
                      type="button"
                      onClick={() => void loadDetail(selectedId, false)}
                      className={cx(btnSecondary, btnSmall)}
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      Réessayer
                    </button>
                  ) : null
                }
              >
                {detailError}
              </Alert>
            ) : null}

            {!conversation ? (
              detailLoading || selectedId !== null ? (
                <div className="space-y-3" aria-label="Chargement de la conversation">
                  <Skeleton className="h-16 w-full rounded-2xl" />
                  <Skeleton className="h-24 w-full rounded-2xl" />
                  <Skeleton className="h-64 w-full rounded-2xl" />
                </div>
              ) : (
                <EmptyState
                  icon={MessageCircle}
                  title="Sélectionnez une conversation"
                  description="Choisissez une conversation à gauche pour consulter le fil et prendre la main si nécessaire."
                />
              )
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 text-sm font-bold uppercase text-white shadow-[0_10px_20px_-10px_rgba(124,58,237,0.8)]"
                    >
                      {initials(conversation.name)}
                    </span>
                    <div className="min-w-0">
                      <h2 className="break-words text-base font-bold leading-tight text-slate-900 sm:text-lg">
                        {conversation.name}
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">{displayPhone(conversation.phone)}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <Badge tone={CONVERSATION_TONES[conversation.status]}>
                          {WA_STATUS_LABELS[conversation.status]}
                        </Badge>
                        <Badge tone={TEMPERATURE_TONES[conversation.temperature]}>
                          {WA_TEMPERATURE_LABELS[conversation.temperature]}
                        </Badge>
                        {conversation.followupsSent > 0 ? (
                          <Badge tone="slate">
                            {conversation.followupsSent} relance{conversation.followupsSent > 1 ? "s" : ""}
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {conversation.status === "active" ? (
                      <button
                        type="button"
                        onClick={() => void runAction("pause")}
                        disabled={actionBusy !== null}
                        className={cx(btnSecondary, btnSmall)}
                      >
                        {actionBusy === "pause" ? (
                          <Spinner className="h-3.5 w-3.5" />
                        ) : (
                          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Mettre en pause
                      </button>
                    ) : null}
                    {conversation.status === "paused" ||
                    conversation.status === "needs_human" ||
                    conversation.status === "closed" ? (
                      <button
                        type="button"
                        onClick={() => void runAction("resume")}
                        disabled={actionBusy !== null}
                        className={cx(btnPrimary, btnSmall)}
                      >
                        {actionBusy === "resume" ? (
                          <Spinner className="h-3.5 w-3.5" />
                        ) : conversation.status === "closed" ? (
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {conversation.status === "closed" ? "Rouvrir" : "Reprendre l'agent"}
                      </button>
                    ) : null}
                    {conversation.status !== "closed" && conversation.status !== "opted_out" ? (
                      <button
                        type="button"
                        onClick={() => setConfirmClose(true)}
                        disabled={actionBusy !== null}
                        className={cx(btnGhost, btnSmall, "text-rose-600 hover:bg-rose-50 hover:text-rose-700")}
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        Clôturer
                      </button>
                    ) : null}
                  </div>
                </div>

                {actionError ? (
                  <Alert tone="danger" className="mt-3">
                    {actionError}
                  </Alert>
                ) : null}

                {conversation.scheduledAt && conversation.status === "active" ? (
                  <div className="mt-3 flex items-start gap-2 rounded-xl bg-brand-50/70 px-3 py-2 text-xs leading-relaxed text-brand-900 ring-1 ring-brand-100">
                    <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" aria-hidden="true" />
                    <p>
                      {SCHEDULED_KIND_LABELS[conversation.scheduledKind ?? "initial"]} prévu le{" "}
                      <strong>
                        {formatFullDateTime(conversation.scheduledAt, settings.timezone)}
                      </strong>
                      . Les heures calmes, la cadence anti-rafale et le plafond quotidien peuvent décaler
                      légèrement cet horaire.
                    </p>
                  </div>
                ) : null}

                {conversation.statusReason ? (
                  <Alert
                    tone={
                      conversation.status === "needs_human"
                        ? "danger"
                        : conversation.status === "opted_out"
                          ? "warning"
                          : "info"
                    }
                    title={
                      conversation.status === "needs_human"
                        ? "Intervention requise"
                        : conversation.status === "opted_out"
                          ? "Prospect désinscrit"
                          : "Information"
                    }
                    className="mt-4"
                  >
                    <p>{conversation.statusReason}</p>
                    {conversation.status === "needs_human" ? (
                      <p className="mt-1 text-xs">
                        L&apos;agent est en pause sur cette conversation : lisez le dernier message, répondez
                        manuellement si besoin, puis cliquez sur « Reprendre l&apos;agent » pour qu&apos;il
                        reprenne la main sur le dernier message du prospect.
                      </p>
                    ) : null}
                  </Alert>
                ) : null}

                {conversation.summary ? (
                  <div className="mt-4 rounded-2xl bg-slate-50/80 px-4 py-3 ring-1 ring-slate-200/80">
                    <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                      <Sparkles className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
                      Résumé de la conversation
                    </p>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-slate-700">{conversation.summary}</p>
                  </div>
                ) : null}

                {conversation.appointments.length > 0 ? (
                  <div className="mt-3 space-y-2">
                    {conversation.appointments.map((appointment) => (
                      <div
                        key={appointment.id}
                        className={cx(
                          "flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[13px] ring-1",
                          appointment.status === "confirmed"
                            ? "bg-violet-50/80 text-violet-900 ring-violet-200"
                            : "bg-slate-50 text-slate-600 ring-slate-200",
                        )}
                      >
                        <CalendarClock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <div className="min-w-0">
                          <p className="font-semibold">
                            {appointment.status === "confirmed" ? "Rendez-vous confirmé" : "Rendez-vous annulé"}{" "}
                            — {formatFullDateTime(appointment.startsAt, settings.timezone)}
                          </p>
                          <p className="mt-0.5 text-xs opacity-80">
                            Durée : 30 minutes · Fuseau {settings.timezone}
                            {appointment.notes ? ` · ${appointment.notes}` : ""}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}

                {conversation.alerts.length > 0 ? (
                  <details className="mt-3 rounded-2xl bg-white ring-1 ring-slate-200/80">
                    <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                      <BellRing className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                      Alertes liées à cette conversation ({conversation.alerts.length})
                    </summary>
                    <ul className="space-y-2 border-t border-slate-100 px-4 py-3">
                      {conversation.alerts.map((alert) => (
                        <ConversationAlertRow key={alert.id} alert={alert} />
                      ))}
                    </ul>
                  </details>
                ) : null}

                {/* Fil des messages */}
                <div
                  ref={scrollRef}
                  className="mt-4 max-h-[460px] min-h-[180px] space-y-3 overflow-y-auto rounded-2xl bg-slate-50/70 p-4 ring-1 ring-slate-200/80"
                  aria-label="Fil des messages"
                >
                  {conversation.messages.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-500">
                      Aucun message échangé pour le moment. Le premier message de l&apos;agent est en préparation.
                    </p>
                  ) : (
                    conversation.messages.map((message) => <SenderBubble key={message.id} message={message} />)
                  )}
                </div>

                {/* Zone de réponse manuelle */}
                <div className="mt-4">
                  {isOptedOut ? (
                    <Alert tone="warning" title="Prospect désinscrit">
                      Ce prospect a demandé à ne plus être contacté. Aucun message automatique ni manuel ne peut
                      être envoyé.
                    </Alert>
                  ) : isClosed ? (
                    <Alert tone="info" title="Conversation clôturée">
                      Rouvrez la conversation avec « Rouvrir » (en haut à droite) pour envoyer un message ou
                      relancer l&apos;agent.
                    </Alert>
                  ) : (
                    <form onSubmit={(event) => void sendReply(event)}>
                      <label htmlFor="wa-manual-reply" className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
                        <UserRound className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                        Réponse manuelle du responsable
                      </label>
                      <textarea
                        id="wa-manual-reply"
                        value={replyText}
                        onChange={(event) => setReplyText(event.target.value)}
                        rows={3}
                        maxLength={4000}
                        placeholder="Écrivez votre message… L'envoi manuel met l'IA en pause sur cette conversation."
                        className={cx(textareaBase, "min-h-[92px] text-[13px]")}
                        disabled={sending}
                      />
                      {sendError ? (
                        <p
                          className="mt-2 flex items-start gap-1.5 text-xs font-medium text-rose-700"
                          role="alert"
                        >
                          <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          {sendError}
                        </p>
                      ) : null}
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                        <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500">
                          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          {sessionConnected
                            ? "L'envoi manuel met l'IA en pause et annule les relances prévues. « Reprendre l'agent » réactive la conversation."
                            : "Session WhatsApp non connectée : vérifiez la connexion dans l'onglet Configuration."}
                        </p>
                        <button
                          type="submit"
                          disabled={!canReply || sending || !replyText.trim() || !sessionConnected}
                          className={cx(btnWhatsApp, btnSmall)}
                        >
                          {sending ? (
                            <Spinner className="h-3.5 w-3.5" />
                          ) : (
                            <Send className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          {sending ? "Envoi…" : "Envoyer le message"}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      <Modal
        open={confirmClose}
        onClose={() => {
          if (actionBusy === null) setConfirmClose(false);
        }}
        title="Clôturer cette conversation ?"
        subtitle="L'agent ne répondra plus et toutes les tâches en attente seront annulées. Vous pourrez la rouvrir plus tard."
        maxWidth="max-w-md"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmClose(false)}
              disabled={actionBusy !== null}
              className={btnSecondary}
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={() => void runAction("close")}
              disabled={actionBusy !== null}
              className={btnPrimary}
            >
              {actionBusy === "close" ? <Spinner /> : <XCircle className="h-4 w-4" aria-hidden="true" />}
              Clôturer la conversation
            </button>
          </div>
        }
      >
        <p className="text-sm leading-relaxed text-slate-600">
          La conversation restera visible dans l&apos;historique avec son statut « Clôturée ». Aucun message
          automatique ni relance ne sera envoyé tant qu&apos;elle n&apos;est pas rouverte.
        </p>
      </Modal>
    </div>
  );
}

function ConversationAlertRow({ alert }: { alert: WhatsAppAlert }) {
  return (
    <li className="rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200/70">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-xs font-semibold text-slate-800">{alert.reason}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="emerald">In-app</Badge>
          <Badge tone={ALERT_TONES[alert.status]}>WhatsApp : {ALERT_STATUS_LABELS[alert.status]}</Badge>
          <Badge tone={ALERT_TONES[alert.emailStatus]}>E-mail : {ALERT_STATUS_LABELS[alert.emailStatus]}</Badge>
        </div>
      </div>
      {alert.summary ? (
        <p className="mt-1 text-[11.5px] leading-relaxed text-slate-600">{alert.summary}</p>
      ) : null}
      {alert.error ? (
        <p
          className={
            alert.status === "failed"
              ? "mt-1 flex items-start gap-1.5 text-[11px] font-medium text-rose-700"
              : "mt-1 flex items-start gap-1.5 text-[11px] text-slate-500"
          }
        >
          <CircleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          WhatsApp : {alert.error}
        </p>
      ) : null}
      {alert.emailError ? (
        <p
          className={
            alert.emailStatus === "failed"
              ? "mt-1 flex items-start gap-1.5 text-[11px] font-medium text-rose-700"
              : "mt-1 flex items-start gap-1.5 text-[11px] text-slate-500"
          }
        >
          <CircleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          E-mail : {alert.emailError}
        </p>
      ) : null}
    </li>
  );
}
