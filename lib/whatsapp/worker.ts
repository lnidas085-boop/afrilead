import { createHash } from "node:crypto";
import { getPublicAiStatus } from "../ai";
import { normalizePhone, samePhoneNumber } from "../phone";
import { getProfile, getProspect } from "../repo";
import { trackServerEvent } from "../analytics/server";
import { isWhatsAppAdminUser } from "./access";
import type { Prospect, WhatsAppMessage, WhatsAppSettings, WhatsAppTemperature } from "../types";
import {
  AgentAiError,
  generateAgentDecision,
  sanitizeOutgoingMessage,
  type AgentContext,
  type AgentDecision,
  type AgentJobKind,
} from "./agent";
import {
  WhatsAppError,
  getWaaIncoming,
  getWaaSessionStatus,
  isWaaConnectConfigured,
  type WaaIncomingMessage,
} from "./client";
import {
  ensureEvolutionBehaviorSettings,
  getEvolutionConnectionState,
  isEvolutionConfigured,
} from "./evolution";
import {
  cancelPendingJobs,
  claimNextDueJob,
  completeJob,
  countOutboundByKind,
  createUnknownConversation,
  enqueueJob,
  failJob,
  getAlert,
  getConversationRow,
  getConversationRowByJid,
  getConversationRowByPhone,
  getWhatsAppSettings,
  getWhatsAppSettingsRow,
  hasConfirmedAppointment,
  hasQueuedJob,
  insertAppointment,
  insertInboundMessage,
  insertOutboundMessage,
  lastOutboundAtByKinds,
  listBusyAppointments,
  listMessages,
  listStaleRunningJobs,
  listWhatsAppWorkerUserIds,
  rescheduleJob,
  touchWhatsAppHeartbeat,
  updateAlertEmailStatus,
  updateAlertStatus,
  updateConversation,
  updateOutboundMessage,
  updateProspectStatusIfCurrent,
  updateWhatsAppSessionState,
  type ConversationRow,
  type JobRow,
} from "./repo";
import { getAccountEmail, sendAlertEmail } from "./email";
import {
  PLATFORM_DAILY_NEW_LIMIT,
  queueOwnerAlert,
  sendWhatsAppTextForSettings,
} from "./service";
import {
  formatInTimezone,
  generateAvailableSlots,
  localDayRange,
  nextAllowedProactiveTime,
  isQuietHour,
  type AppointmentSlot,
} from "./time";

const TICK_MS = 3000;
const HEARTBEAT_MS = 5000;
const SESSION_REFRESH_MS = 30_000;
const STALE_JOB_MS = 5 * 60_000;
const HOT_COOLDOWN_MS = 12 * 60 * 60_000;
/** Espacement aléatoire (2 à 4 minutes) entre deux messages proactifs pour protéger le numéro. */
const PROACTIVE_MIN_GAP_MS = 2 * 60_000;
const PROACTIVE_MAX_GAP_MS = 4 * 60_000;

type WorkerState = {
  started: boolean;
  tickRunning: boolean;
  tickTimer: NodeJS.Timeout | null;
  heartbeatTimer: NodeJS.Timeout | null;
};

const globalForWorker = globalThis as unknown as { __prospectiaWaWorker?: WorkerState };

function state(): WorkerState {
  if (!globalForWorker.__prospectiaWaWorker) {
    globalForWorker.__prospectiaWaWorker = {
      started: false,
      tickRunning: false,
      tickTimer: null,
      heartbeatTimer: null,
    };
  }
  return globalForWorker.__prospectiaWaWorker;
}

/* ---------------------------------- Helpers -------------------------------- */

function textOnlyType(type: string): boolean {
  const normalized = type.toLowerCase();
  return (
    normalized === "" ||
    normalized === "conversation" ||
    normalized === "extendedtextmessage" ||
    normalized === "text" ||
    normalized === "chat"
  );
}

function isGroupOrStatus(item: WaaIncomingMessage): boolean {
  const type = item.chatType.toLowerCase();
  if (type && type !== "individual" && type !== "private" && type !== "dm") return true;
  const chatId = item.chatId.toLowerCase();
  return (
    chatId.endsWith("@g.us") ||
    chatId.endsWith("@newsletter") ||
    chatId.includes("broadcast") ||
    chatId.startsWith("status@")
  );
}

function digitsFromJid(raw: string): string {
  const beforeAt = raw.split("@")[0] ?? "";
  return beforeAt.replace(/\D/g, "");
}

function incomingEventKey(sessionId: string, item: WaaIncomingMessage): string {
  const payload = [
    sessionId,
    item.eventId,
    item.chatId,
    item.from,
    item.messageTimestamp ?? "",
    item.type,
    item.content,
  ].join("|");
  return "wa:" + createHash("sha256").update(payload).digest("hex");
}

const OPT_OUT_PATTERNS: RegExp[] = [
  /^\s*(stop|arret|arrêt|desinscription|désinscription|unsubscribe|ne plus me contacter)\s*[.!]*\s*$/i,
  /\b(ne plus me contacter|ne m['’]écrivez plus|ne m['’]ecrivez plus|retirez[- ]moi de votre liste|supprimez mon (numéro|numero)|désinscrivez[- ]moi|desinscrivez[- ]moi|unsubscribe)\b/i,
];

function isOptOutMessage(content: string): boolean {
  return OPT_OUT_PATTERNS.some((pattern) => pattern.test(content.trim()));
}

function displayPhone(phone: string): string {
  return phone.startsWith("lid:") ? "Numéro masqué (WhatsApp)" : "+" + phone;
}

async function ownerAlertMessage(
  userId: string,
  conversation: ConversationRow,
  reason: string,
  summary: string,
): Promise<string> {
  const profile = await getProfile(userId);
  const lines = [
    `🔔 Lead chaud — ${profile.companyName || "AfriLead"}`,
    `Prospect : ${conversation.name || displayPhone(conversation.phone)}`,
    `Téléphone : ${displayPhone(conversation.phone)}`,
    `Motif : ${reason}`,
  ];
  if (summary) lines.push(`Résumé : ${summary}`);
  lines.push(`Ouvrez AfriLead > WhatsApp IA (conversation n°${conversation.id}) pour prendre le relais.`);
  return lines.join("\n").slice(0, 1800);
}

async function markNeedsHuman(
  userId: string,
  conversationId: number,
  reason: string,
  temperature?: WhatsAppTemperature,
  summary?: string,
): Promise<void> {
  await updateConversation(userId, conversationId, {
    status: "needs_human",
    aiEnabled: false,
    statusReason: reason.slice(0, 600),
    ...(temperature ? { temperature } : {}),
    ...(summary !== undefined ? { summary } : {}),
  });
  await cancelPendingJobs(userId, conversationId, ["reply", "followup", "initial"]);
}

async function ensureReplyQueued(
  userId: string,
  conversationId: number,
  dueAt = new Date(Date.now() + 1500),
): Promise<void> {
  const row = await getConversationRow(userId, conversationId);
  if (!row) return;
  if (row.status !== "active" || !row.ai_enabled || row.prospect_id === null) return;
  if (await hasQueuedJob(userId, conversationId, "reply")) return;
  const messages = await listMessages(userId, conversationId, 5);
  const last = messages[messages.length - 1];
  if (last && last.direction === "in") {
    await enqueueJob(userId, { conversationId, type: "reply", dueAt });
  }
}

async function scheduleFollowUp(
  userId: string,
  conversationId: number,
  settings: WhatsAppSettings,
): Promise<void> {
  const row = await getConversationRow(userId, conversationId);
  if (!row) return;
  if (!settings.followupsEnabled || settings.maxFollowups <= 0) return;
  if (await hasConfirmedAppointment(userId, conversationId)) return;
  if (await hasQueuedJob(userId, conversationId, "followup")) return;
  await enqueueJob(userId, {
    conversationId,
    type: "followup",
    dueAt: new Date(Date.now() + settings.followupDelayHours * 60 * 60_000),
  });
}

/* ---------------------------- Messages entrants ---------------------------- */

async function findOrCreateConversation(
  userId: string,
  settings: WhatsAppSettings,
  item: WaaIncomingMessage,
): Promise<ConversationRow> {
  const jid = item.chatId || item.from;
  const existingJid = await getConversationRowByJid(userId, jid);
  if (existingJid) return existingJid;

  const profile = await getProfile(userId);
  const candidateRaw = item.fromPhone || (jid.endsWith("@s.whatsapp.net") ? jid : "");
  const digits = digitsFromJid(candidateRaw);
  const phone = digits ? normalizePhone(digits, profile.countryCode) : null;

  if (phone) {
    const byPhone = await getConversationRowByPhone(userId, phone);
    if (byPhone) {
      // Le contact écrit depuis un JID @lid : on mémorise le chatId pour répondre au bon endroit.
      await updateConversation(userId, Number(byPhone.id), { remoteJid: jid });
      return (await getConversationRow(userId, Number(byPhone.id))) ?? byPhone;
    }
  }

  const fallbackPhone = phone ?? `lid:${jid}`;
  try {
    const now = new Date().toISOString();
    void settings;
    return await createUnknownConversation(userId, {
      remoteJid: jid,
      phone: fallbackPhone,
      name: item.pushName || (phone ? "+" + phone : "Contact inconnu"),
      now,
    });
  } catch {
    const byPhone = await getConversationRowByPhone(userId, fallbackPhone);
    if (byPhone) return byPhone;
    throw new Error("Impossible d'enregistrer la conversation entrante");
  }
}

export async function processIncomingItem(
  userId: string,
  settings: WhatsAppSettings,
  item: WaaIncomingMessage,
): Promise<void> {
  if (item.fromMe) return;
  if (!item.chatId && !item.from) return;
  if (isGroupOrStatus(item)) return;

  const jid = item.chatId || item.from;
  const key = incomingEventKey(item.sessionId || settings.sessionId, item);
  const isText = textOnlyType(item.type) && item.content.trim().length > 0;

  // Les messages du numéro responsable (alertes, réponses personnelles) ne sont pas traités par l'agent.
  if (settings.ownerPhone) {
    const senderRaw = item.fromPhone || (jid.endsWith("@s.whatsapp.net") ? jid : item.from);
    const senderDigits = digitsFromJid(senderRaw);
    const senderPhone = senderDigits
      ? normalizePhone(senderDigits, (await getProfile(userId)).countryCode)
      : null;
    if (senderPhone && senderPhone === settings.ownerPhone) return;
  }

  // Vérifie d'abord si le message a déjà été enregistré (déduplication).
  // On cherche la conversation sans la créer pour éviter les doublons de contacts inconnus.
  const existingByJid = await getConversationRowByJid(userId, jid);
  let row: ConversationRow | null = existingByJid;
  if (!row) {
    row = await findOrCreateConversation(userId, settings, item);
  }
  if (!row) return;

  const receivedAt =
    item.receivedAt ||
    (item.messageTimestamp ? new Date(item.messageTimestamp * 1000).toISOString() : new Date().toISOString());
  const content = isText ? item.content.trim().slice(0, 8000) : "[Message non textuel reçu — non pris en charge par l'agent]";
  const inserted = await insertInboundMessage(userId, {
    conversationId: Number(row.id),
    content,
    eventKey: key,
    meta: { type: item.type, pushName: item.pushName, waEventId: item.eventId },
  });
  if (!inserted) return;

  const fresh = (await getConversationRow(userId, Number(row.id))) ?? row;
  await updateConversation(userId, Number(row.id), {
    lastInboundAt: receivedAt,
    ...(item.pushName && (!fresh.name || fresh.name === "Contact inconnu") ? { name: item.pushName } : {}),
  });

  // Un message du prospect annule les relances en attente et réinitialise le compteur de relances.
  await cancelPendingJobs(userId, Number(row.id), ["followup"]);
  await updateConversation(userId, Number(row.id), { followupsSent: 0 });

  if (fresh.prospect_id === null) {
    await updateConversation(userId, Number(row.id), {
      status: "needs_human",
      aiEnabled: false,
      statusReason: "Message d'un contact inconnu — traiter manuellement.",
    });
    return;
  }
  if (!isText) {
    await markNeedsHuman(userId, Number(row.id), "Message non textuel reçu : intervention manuelle requise.");
    return;
  }
  const status = fresh.status;
  if (status === "opted_out") return;
  if (status === "closed") return;

  await trackServerEvent(
    userId,
    "whatsapp_reply_received",
    {
      conversationId: Number(row.id),
      prospectId: fresh.prospect_id === null ? null : Number(fresh.prospect_id),
    },
    { dedupeKey: `whatsapp_reply:${key}` },
  );

  if (isOptOutMessage(content)) {
    await updateConversation(userId, Number(row.id), {
      status: "opted_out",
      aiEnabled: false,
      statusReason: "Désinscription demandée par le prospect — ne plus contacter.",
      lastInboundAt: receivedAt,
    });
    await cancelPendingJobs(userId, Number(row.id));
    await trackServerEvent(
      userId,
      "whatsapp_opted_out",
      { conversationId: Number(row.id) },
      { dedupeKey: `whatsapp_optout:${row.id}:${key}` },
    );
    return;
  }

  if (status === "paused" || status === "needs_human" || !fresh.ai_enabled) {
    if (status === "needs_human") {
      await updateConversation(userId, Number(row.id), {
        statusReason: "Nouveau message reçu — intervention manuelle requise.",
      });
    }
    return;
  }

  // Conversation active : planifie la réponse (annule un éventuel premier message non encore envoyé).
  await cancelPendingJobs(userId, Number(row.id), ["initial"]);
  await ensureReplyQueued(userId, Number(row.id), new Date(Date.now() + 1500));
}

/* ----------------------------- Jobs de réponse ----------------------------- */

class AgentSendError extends Error {}

async function proactiveDelay(
  userId: string,
  settings: WhatsAppSettings,
  conversationId: number,
  now: Date,
): Promise<Date | null> {
  const tz = settings.timezone;
  if (isQuietHour(now, tz, settings.quietStartHour, settings.quietEndHour)) {
    return nextAllowedProactiveTime(now, tz, settings.quietStartHour, settings.quietEndHour);
  }
  const { start, end } = localDayRange(now, tz);
  const sentToday = await countOutboundByKind(userId, start.toISOString(), end.toISOString(), ["initial", "followup"]);
  // Plafond plateforme appliqué à tous les comptes (y compris administrateur).
  const effectiveMessageLimit = Math.min(settings.dailyMessageLimit, PLATFORM_DAILY_NEW_LIMIT);
  if (sentToday >= effectiveMessageLimit) {
    const tomorrow = new Date(end.getTime() + 1000);
    return nextAllowedProactiveTime(tomorrow, tz, settings.quietStartHour, settings.quietEndHour);
  }
  // Cadence anti-rafale : au minimum 2 à 4 minutes entre deux messages proactifs.
  const lastProactive = await lastOutboundAtByKinds(userId, ["initial", "followup"]);
  const lastMs = lastProactive ? Date.parse(lastProactive) : NaN;
  if (Number.isFinite(lastMs)) {
    const span = PROACTIVE_MAX_GAP_MS - PROACTIVE_MIN_GAP_MS + 1;
    const jitter = (Math.abs(Math.trunc(conversationId)) * 9301 + 49297) % span;
    const gap = PROACTIVE_MIN_GAP_MS + jitter;
    const nextAllowed = lastMs + gap;
    if (nextAllowed > now.getTime()) {
      return new Date(nextAllowed);
    }
  }
  return null;
}

async function sendAgentMessage(userId: string, input: {
  conversation: ConversationRow;
  settings: WhatsAppSettings;
  text: string;
  kind: "initial" | "reply" | "followup";
}): Promise<void> {
  const { conversation, settings, kind } = input;
  const text = sanitizeOutgoingMessage(input.text);
  if (!text) throw new AgentSendError("Message vide : envoi annulé.");
  const messageId = await insertOutboundMessage(userId, {
    conversationId: Number(conversation.id),
    sender: "agent",
    content: text,
    status: "sending",
    kind,
  });
  const typingMs = Math.max(700, Math.min(3000, Math.round(text.length * 18)));
  try {
    const sent = await sendWhatsAppTextForSettings(settings, conversation.remote_jid, text, { typingMs });
    await updateOutboundMessage(userId, messageId, { status: "sent", waMessageId: sent.id || null, error: null });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Envoi impossible.";
    await updateOutboundMessage(userId, messageId, { status: "failed", error: detail });
    throw new AgentSendError(`Échec de l'envoi WhatsApp : ${detail}`);
  }
  const now = new Date().toISOString();
  await updateConversation(userId, Number(conversation.id), { lastOutboundAt: now });
  if (conversation.prospect_id !== null) {
    await updateProspectStatusIfCurrent(
      userId,
      Number(conversation.prospect_id),
      ["Nouveau", "À contacter"],
      "Contacté",
    );
  }
  const eventName =
    kind === "initial"
      ? "whatsapp_initial_sent"
      : kind === "followup"
        ? "whatsapp_followup_sent"
        : "whatsapp_reply_sent";
  await trackServerEvent(
    userId,
    eventName,
    {
      conversationId: Number(conversation.id),
      prospectId: conversation.prospect_id === null ? null : Number(conversation.prospect_id),
      kind,
    },
    { dedupeKey: `whatsapp_out:${messageId}` },
  );
}

async function agentContextFor(
  userId: string,
  row: ConversationRow,
  settings: WhatsAppSettings,
  kind: AgentJobKind,
  now: Date,
  slots: AppointmentSlot[],
): Promise<AgentContext> {
  const prospectRow = row.prospect_id !== null ? await getProspect(userId, Number(row.prospect_id)) : null;
  const messages = (await listMessages(userId, Number(row.id), 120)).filter(
    (message) => message.status !== "failed",
  );
  return {
    kind,
    conversation: {
      id: Number(row.id),
      name: row.name,
      status: row.status as AgentContext["conversation"]["status"],
      temperature: row.temperature as WhatsAppTemperature,
      summary: row.summary,
    },
    prospect: prospectRow
      ? {
          name: prospectRow.name,
          sector: prospectRow.sector,
          city: prospectRow.city,
          email: prospectRow.email,
          phone: prospectRow.phone,
          source: prospectRow.source,
          status: prospectRow.status,
        }
      : null,
    messages,
    settings,
    slots,
    now,
  };
}

async function maybeNotifyHot(
  userId: string,
  conversation: ConversationRow,
  decision: AgentDecision,
  summary: string,
): Promise<void> {
  if (decision.temperature !== "hot") return;
  const last = conversation.last_hot_notified_at ? Date.parse(conversation.last_hot_notified_at) : NaN;
  if (Number.isFinite(last) && Date.now() - last < HOT_COOLDOWN_MS) return;
  await trackServerEvent(userId, "whatsapp_lead_hot", {
    conversationId: Number(conversation.id),
    prospectId: conversation.prospect_id === null ? null : Number(conversation.prospect_id),
  });
  const reason = decision.humanReason
    ? `Lead chaud (${decision.humanReason.slice(0, 120)})`
    : "Lead chaud — intérêt marqué détecté";
  await queueOwnerAlert(userId, {
    conversationId: Number(conversation.id),
    prospectId: conversation.prospect_id === null ? null : Number(conversation.prospect_id),
    reason,
    summary,
    message: await ownerAlertMessage(userId, conversation, reason, summary),
  });
  await updateConversation(userId, Number(conversation.id), { lastHotNotifiedAt: new Date().toISOString() });
}

async function notifyAppointment(
  userId: string,
  conversation: ConversationRow,
  summary: string,
  slotLabel: string,
): Promise<void> {
  const reason = "Rendez-vous fixé";
  await queueOwnerAlert(userId, {
    conversationId: Number(conversation.id),
    prospectId: conversation.prospect_id === null ? null : Number(conversation.prospect_id),
    reason,
    summary: `Rendez-vous confirmé : ${slotLabel}${summary ? " — " + summary : ""}`,
    message: await ownerAlertMessage(userId, conversation, `Rendez-vous fixé (${slotLabel})`, summary),
  });
}

async function sendDecisionReply(userId: string, input: {
  row: ConversationRow;
  settings: WhatsAppSettings;
  decision: AgentDecision;
  kind: AgentJobKind;
  slots: AppointmentSlot[];
}): Promise<void> {
  const { row, settings, decision, kind, slots } = input;
  const conversationId = Number(row.id);
  const summary = decision.summary.slice(0, 800);
  const temperature = decision.temperature;

  await updateConversation(userId, conversationId, { temperature, summary });

  if (decision.optOut) {
    await updateConversation(userId, conversationId, {
      status: "opted_out",
      aiEnabled: false,
      statusReason: "Désinscription détectée par l'IA — ne plus contacter.",
    });
    await cancelPendingJobs(userId, conversationId);
    await trackServerEvent(userId, "whatsapp_opted_out", {
      conversationId,
      detectedBy: "ia",
    });
    return;
  }

  let humanReason = decision.humanReason;
  let needsHuman = decision.needsHuman;
  let matchedSlot: AppointmentSlot | null = null;

  if (decision.appointmentAction === "confirm") {
    if (!settings.appointmentsEnabled) {
      needsHuman = true;
      humanReason = "Confirmation de rendez-vous demandée par l'IA alors que la prise de rendez-vous est interdite.";
    } else if (kind !== "reply") {
      needsHuman = true;
      humanReason = "Confirmation de rendez-vous hors réponse à un message du prospect.";
    } else if (!decision.appointmentSlot) {
      needsHuman = true;
      humanReason = "Confirmation de rendez-vous sans créneau valide.";
    } else {
      matchedSlot = slots.find((slot) => slot.startsAt === decision.appointmentSlot) ?? null;
      if (!matchedSlot) {
        needsHuman = true;
        humanReason = "Créneau de rendez-vous invalide ou indisponible.";
      }
    }
  }

  if (needsHuman) {
    await markNeedsHuman(
      userId,
      conversationId,
      humanReason || "Intervention humaine requise.",
      temperature,
      summary,
    );
    await trackServerEvent(userId, "whatsapp_needs_human", {
      conversationId,
      reason: (humanReason || "Intervention humaine requise.").slice(0, 180),
      temperature,
    });
    const fresh = (await getConversationRow(userId, conversationId)) ?? row;
    if (decision.appointmentAction === "confirm" || temperature === "hot") {
      await maybeNotifyHot(userId, fresh, { ...decision, temperature: "hot", humanReason }, summary);
    }
    return;
  }

  const replyText = decision.reply ? sanitizeOutgoingMessage(decision.reply) : "";
  if (!replyText) {
    await markNeedsHuman(userId, conversationId, "L'IA n'a pas fourni de réponse exploitable.", temperature, summary);
    return;
  }

  // Ne pas envoyer de confirmation si le créneau a été réservé entre-temps.
  if (matchedSlot) {
    const busy = await listBusyAppointments(userId);
    const conflict = busy.some((item) => {
      const busyStart = Date.parse(item.startsAt);
      const busyEnd = Date.parse(item.endsAt);
      const start = Date.parse(matchedSlot.startsAt);
      const end = Date.parse(matchedSlot.endsAt);
      return start < busyEnd && end > busyStart;
    });
    if (conflict) {
      await markNeedsHuman(userId, conversationId, "Le créneau choisi vient d'être réservé.", temperature, summary);
      return;
    }
  }

  await sendAgentMessage(userId, { conversation: row, settings, text: replyText, kind });

  const freshAfterSend = (await getConversationRow(userId, conversationId)) ?? row;
  if (matchedSlot) {
    await insertAppointment(userId, {
      conversationId,
      prospectId: freshAfterSend.prospect_id === null ? null : Number(freshAfterSend.prospect_id),
      startsAt: matchedSlot.startsAt,
      endsAt: matchedSlot.endsAt,
      notes: "Rendez-vous confirmé par l'agent WhatsApp",
    });
    if (freshAfterSend.prospect_id !== null) {
      await updateProspectStatusIfCurrent(
        userId,
        Number(freshAfterSend.prospect_id),
        ["Nouveau", "À contacter", "Contacté", "Relancé", "Rendez-vous"],
        "Rendez-vous",
      );
    }
    await notifyAppointment(userId, freshAfterSend, summary, matchedSlot.label);
    await trackServerEvent(userId, "whatsapp_appointment_booked", {
      conversationId,
      prospectId: freshAfterSend.prospect_id === null ? null : Number(freshAfterSend.prospect_id),
      slot: matchedSlot.startsAt,
    });
  }

  await cancelsNoFollowUpIfAppointment(userId, conversationId);
  if (!(await hasConfirmedAppointment(userId, conversationId))) {
    if (kind === "initial") {
      // Après le premier message, l'agent attend la réponse du prospect : aucune relance automatique.
    } else if (kind === "followup") {
      const nextCount = Number(freshAfterSend.followups_sent) + 1;
      await updateConversation(userId, conversationId, { followupsSent: nextCount });
      if (nextCount < settings.maxFollowups) await scheduleFollowUp(userId, conversationId, settings);
    } else {
      // Relance possible uniquement après une première réponse du prospect.
      await scheduleFollowUp(userId, conversationId, settings);
    }
  }

  if (!matchedSlot) await maybeNotifyHot(userId, freshAfterSend, decision, summary);
  if (kind !== "followup") {
    // Un nouveau message a pu arriver pendant la génération : on planifie la suite.
    await ensureReplyQueued(userId, conversationId, new Date(Date.now() + 800));
  }
}

async function cancelsNoFollowUpIfAppointment(userId: string, conversationId: number): Promise<void> {
  if (await hasConfirmedAppointment(userId, conversationId)) {
    await cancelPendingJobs(userId, conversationId, ["followup"]);
  }
}

async function processConversationJob(
  userId: string,
  job: JobRow,
  row: ConversationRow,
  settings: WhatsAppSettings,
): Promise<void> {
  const conversationId = Number(row.id);
  const type = job.type as "initial" | "reply" | "followup";
  if (row.prospect_id === null) {
    if (type !== "initial") {
      await markNeedsHuman(userId, conversationId, "Contact inconnu : intervention manuelle requise.");
    }
    await completeJob(userId, Number(job.id));
    return;
  }

  if (type === "initial" || type === "followup") {
    if (row.status !== "active" || !row.ai_enabled) {
      await completeJob(userId, Number(job.id));
      return;
    }
    if (type === "followup") {
      if (!settings.followupsEnabled || Number(row.followups_sent) >= settings.maxFollowups) {
        await completeJob(userId, Number(job.id));
        return;
      }
      if (await hasConfirmedAppointment(userId, conversationId)) {
        await completeJob(userId, Number(job.id));
        return;
      }
      const lastMessages = await listMessages(userId, conversationId, 50);
      const last = lastMessages[lastMessages.length - 1];
      if (last && last.direction === "in") {
        await completeJob(userId, Number(job.id));
        await ensureReplyQueued(userId, conversationId);
        return;
      }
      // Jamais de relance tant que le prospect n'a pas répondu au moins une fois.
      if (!last || !lastMessages.some((message) => message.direction === "in")) {
        await completeJob(userId, Number(job.id));
        return;
      }
    }
    const now = new Date();
    const delayUntil = await proactiveDelay(userId, settings, conversationId, now);
    if (delayUntil) {
      await rescheduleJob(userId, Number(job.id), delayUntil);
      return;
    }
  } else if (type === "reply") {
    if (row.status !== "active" || !row.ai_enabled) {
      await completeJob(userId, Number(job.id));
      return;
    }
  }

  if (type === "initial") {
    // Le prospect a écrit avant l'envoi du premier message : on répond directement.
    const existing = await listMessages(userId, conversationId, 10);
    if (existing.some((message) => message.direction === "in")) {
      await completeJob(userId, Number(job.id));
      await ensureReplyQueued(userId, conversationId);
      return;
    }
    // Garde-fou : ne jamais envoyer un second premier message sans réponse du prospect.
    if (existing.some((message) => message.direction === "out" && message.sender === "agent")) {
      await completeJob(userId, Number(job.id));
      return;
    }
  }

  const now = new Date();
  const slots = settings.appointmentsEnabled
    ? generateAvailableSlots(settings, await listBusyAppointments(userId), now)
    : [];
  let decision: AgentDecision;
  try {
    decision = await generateAgentDecision(
      userId,
      await agentContextFor(userId, row, settings, type, now, slots),
    );
  } catch (error) {
    const message =
      error instanceof AgentAiError
        ? error.message
        : "Erreur inattendue de l'IA : " + (error instanceof Error ? error.message : "inconnue");
    // Aucune réponse de secours n'est envoyée au prospect : intervention requise.
    await markNeedsHuman(userId, conversationId, `IA indisponible — ${message}`);
    await failJob(userId, Number(job.id), message);
    return;
  }

  if (type === "followup") {
    // Un message du prospect est arrivé pendant la génération : on abandonne la relance.
    const latest = (await listMessages(userId, conversationId, 1))[0];
    if (latest && latest.direction === "in") {
      await completeJob(userId, Number(job.id));
      await ensureReplyQueued(userId, conversationId);
      return;
    }
    if (decision.optOut) {
      await updateConversation(userId, conversationId, {
        status: "opted_out",
        aiEnabled: false,
        statusReason: "Désinscription détectée par l'IA — ne plus contacter.",
      });
      await cancelPendingJobs(userId, conversationId);
      await trackServerEvent(userId, "whatsapp_opted_out", { conversationId, detectedBy: "ia", kind: "followup" });
      await completeJob(userId, Number(job.id));
      return;
    }
    if (decision.needsHuman || !decision.reply || !sanitizeOutgoingMessage(decision.reply)) {
      const reason = decision.humanReason || "L'IA n'a pas fourni de relance exploitable.";
      const summary = decision.summary.slice(0, 800);
      await markNeedsHuman(userId, conversationId, reason, decision.temperature, summary);
      const fresh = (await getConversationRow(userId, conversationId)) ?? row;
      if (decision.temperature === "hot") {
        await maybeNotifyHot(userId, fresh, { ...decision, temperature: "hot", humanReason: reason }, summary);
      }
      await failJob(userId, Number(job.id), reason);
      return;
    }
    // Une relance ne peut jamais confirmer de rendez-vous.
    decision = { ...decision, appointmentAction: "none", appointmentSlot: null, needsHuman: false };
  }

  try {
    await sendDecisionReply(userId, { row, settings, decision, kind: type, slots });
    await completeJob(userId, Number(job.id));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Échec de l'envoi.";
    if (error instanceof AgentSendError) {
      await markNeedsHuman(userId, conversationId, message, decision.temperature, decision.summary);
    }
    await failJob(userId, Number(job.id), message);
  }
}

async function processOwnerAlertJob(
  userId: string,
  job: JobRow,
  settings: WhatsAppSettings,
): Promise<void> {
  let payload: { alertId?: unknown; message?: unknown } = {};
  try {
    payload = JSON.parse(job.payload_json) as typeof payload;
  } catch {
    payload = {};
  }
  const alertId = typeof payload.alertId === "number" ? payload.alertId : Number(payload.alertId);
  const alert = Number.isInteger(alertId) && alertId > 0 ? await getAlert(userId, alertId) : null;
  if (!alert) {
    await failJob(userId, Number(job.id), "Alerte introuvable.");
    return;
  }
  const message = typeof payload.message === "string" ? payload.message : alert.summary;
  const profile = await getProfile(userId);

  // 1) Alerte in-app : toujours disponible (l'alerte est déjà enregistrée et affichée).
  // 2) WhatsApp optionnel : uniquement si un numéro de responsable distinct de l'agent est configuré.
  const ownerPhone = settings.ownerPhone
    ? normalizePhone(settings.ownerPhone.split(":")[0] ?? settings.ownerPhone, profile.countryCode) ?? ""
    : "";
  const sameAsAgent =
    Boolean(ownerPhone) &&
    samePhoneNumber(settings.sessionPhone, settings.ownerPhone, profile.countryCode);
  if (!ownerPhone || !settings.sessionId) {
    await updateAlertStatus(userId, alert.id, {
      status: "skipped",
      error: !ownerPhone
        ? "Numéro WhatsApp du responsable non configuré — alerte disponible dans l'application."
        : "Aucune session WhatsApp active — alerte disponible dans l'application.",
    });
  } else if (sameAsAgent) {
    await updateAlertStatus(userId, alert.id, {
      status: "skipped",
      error:
        "Numéro du responsable identique à celui de l'agent WhatsApp — envoi WhatsApp désactivé pour éviter les boucles. Alerte disponible dans l'application.",
    });
  } else {
    try {
      await sendWhatsAppTextForSettings(settings, ownerPhone, message, { typingMs: 0 });
      await updateAlertStatus(userId, alert.id, { status: "sent", sentAt: new Date().toISOString(), error: null });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Envoi impossible.";
      await updateAlertStatus(userId, alert.id, { status: "failed", error: detail });
    }
  }

  // 3) E-mail au titulaire du compte (Resend si configuré).
  const accountEmail = await getAccountEmail(userId);
  const emailSubject = `🔔 ${alert.reason} — ${profile.companyName || "AfriLead"}`;
  const emailText = [
    alert.reason,
    "",
    alert.summary,
    "",
    message,
    "",
    "Alerte envoyée automatiquement par l'agent WhatsApp AfriLead.",
  ]
    .filter((line, index, lines) => line !== "" || lines[index - 1] !== "")
    .join("\n");
  if (!accountEmail) {
    await updateAlertEmailStatus(userId, alert.id, {
      status: "skipped",
      error: "Aucune adresse e-mail sur le compte.",
    });
  } else {
    const result = await sendAlertEmail({ to: accountEmail, subject: emailSubject, text: emailText });
    if (result.status === "sent") {
      await updateAlertEmailStatus(userId, alert.id, {
        status: "sent",
        sentAt: new Date().toISOString(),
        error: null,
      });
    } else {
      await updateAlertEmailStatus(userId, alert.id, { status: result.status, error: result.error });
    }
  }

  await completeJob(userId, Number(job.id));
}

export async function processJob(userId: string, job: JobRow): Promise<void> {
  const settings = await getWhatsAppSettings(userId);
  if (job.type === "owner_alert") {
    // Les alertes déjà créées (in-app + e-mail) doivent être délivrées même si l'agent vient d'être désactivé.
    await processOwnerAlertJob(userId, job, settings);
    return;
  }
  if (!settings.enabled || !settings.sessionId) {
    await rescheduleJob(userId, Number(job.id), new Date(Date.now() + 2000));
    return;
  }
  if (job.type !== "initial" && job.type !== "reply" && job.type !== "followup") {
    await failJob(userId, Number(job.id), `Type de tâche inconnu : ${job.type}`);
    return;
  }
  if (job.conversation_id === null) {
    await failJob(userId, Number(job.id), "Tâche sans conversation.");
    return;
  }
  const row = await getConversationRow(userId, Number(job.conversation_id));
  if (!row) {
    await failJob(userId, Number(job.id), "Conversation introuvable.");
    return;
  }
  if (Date.now() - Date.parse(job.due_at) > 24 * 60 * 60_000) {
    if (job.type === "reply") {
      await markNeedsHuman(
        userId,
        Number(row.id),
        "Tâche expirée après une longue interruption — vérifiez la conversation avant de reprendre.",
      );
    } else if (job.type === "initial" || job.type === "followup") {
      await updateConversation(userId, Number(row.id), {
        status: "paused",
        aiEnabled: false,
        statusReason: "Tâche expirée après une longue interruption — vérifiez avant de reprendre.",
      });
    }
    await failJob(userId, Number(job.id), "Tâche expirée (plus de 24 h de retard).");
    return;
  }
  await processConversationJob(userId, job, row, settings);
}

/* --------------------------------- Boucle ---------------------------------- */

async function recoverStaleRunningJobs(userId: string): Promise<void> {
  const stale = await listStaleRunningJobs(userId, new Date(Date.now() - STALE_JOB_MS).toISOString());
  for (const job of stale) {
    await failJob(userId, Number(job.id), "Tâche interrompue (redémarrage).");
    if (job.conversation_id !== null && (job.type === "reply" || job.type === "initial")) {
      const row = await getConversationRow(userId, Number(job.conversation_id));
      if (row && row.status === "active") {
        await markNeedsHuman(
          userId,
          Number(row.id),
          "Tâche interrompue par un redémarrage — vérifiez la conversation avant de reprendre.",
        );
      }
    }
  }
}

async function refreshSessionIfDue(userId: string, settings: WhatsAppSettings): Promise<boolean> {
  const row = await getWhatsAppSettingsRow(userId);
  if (!settings.sessionId) return false;
  const isEvolution = settings.provider === "evolution";
  const checkedAt = isEvolution ? row.evolution_checked_at : row.session_checked_at;
  const cachedState = (isEvolution ? row.evolution_state : row.session_state) === "CONNECTED";
  const checked = checkedAt ? Date.parse(checkedAt) : NaN;
  if (Number.isFinite(checked) && Date.now() - checked < SESSION_REFRESH_MS) {
    return cachedState;
  }
  try {
    if (isEvolution) {
      const live = await getEvolutionConnectionState(settings.sessionId);
      const displayName = live.name && live.name !== settings.sessionId ? live.name : undefined;
      await updateWhatsAppSessionState(userId, "evolution", {
        state: live.status,
        phone: live.phone || undefined,
        name: displayName,
        error: live.lastError,
      });
      if (live.status === "CONNECTED") {
        await trackServerEvent(
          userId,
          "whatsapp_session_connected",
          { provider: "evolution" },
          { dedupeKey: `whatsapp_session_connected:${userId}:${settings.sessionId}` },
        );
        await ensureEvolutionBehaviorSettings(settings.sessionId).catch(() => undefined);
      }
      return live.status === "CONNECTED";
    }
    const live = await getWaaSessionStatus(settings.sessionId);
    await updateWhatsAppSessionState(userId, "waaconnect", {
      state: live.status,
      phone: live.phone || undefined,
      name: live.name || undefined,
      error: live.lastError,
    });
    if (live.status === "CONNECTED") {
      await trackServerEvent(
        userId,
        "whatsapp_session_connected",
        { provider: "waaconnect" },
        { dedupeKey: `whatsapp_session_connected:${userId}:${settings.sessionId}` },
      );
    }
    return live.status === "CONNECTED";
  } catch (error) {
    if (error instanceof WhatsAppError && (error.status === 401 || error.status === 403 || error.status === 404)) {
      await updateWhatsAppSessionState(userId, settings.provider, { state: "ERROR", error: error.message });
      return false;
    }
    // Erreur réseau passagère : on conserve l'état précédent et on réessaiera.
    return cachedState;
  }
}

async function pollIncoming(userId: string, settings: WhatsAppSettings): Promise<void> {
  let items: WaaIncomingMessage[];
  try {
    items = await getWaaIncoming(settings.sessionId, { limit: 100, waitMs: 0, consume: true });
  } catch (error) {
    if (error instanceof WhatsAppError && (error.status === 401 || error.status === 403 || error.status === 404)) {
      await updateWhatsAppSessionState(userId, "waaconnect", { state: "ERROR", error: error.message });
    }
    return;
  }
  for (const item of items) {
    try {
      await processIncomingItem(userId, settings, item);
    } catch (error) {
      console.error("[whatsapp] message entrant non traité :", error instanceof Error ? error.message : error);
    }
  }
}

async function processDueJobs(userId: string, maxJobs = 5): Promise<void> {
  for (let index = 0; index < maxJobs; index += 1) {
    const job = await claimNextDueJob(userId, new Date());
    if (!job) return;
    try {
      await processJob(userId, job);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erreur tâche WhatsApp";
      await failJob(userId, Number(job.id), message);
      if (job.conversation_id !== null && (job.type === "reply" || job.type === "initial")) {
        await markNeedsHuman(userId, Number(job.conversation_id), `Erreur interne : ${message}`);
      }
      console.error("[whatsapp] tâche en échec :", message);
    } finally {
      await touchWhatsAppHeartbeat();
    }
  }
}

/** Un cycle complet pour un utilisateur (entrants WaaConnect + tâches en attente). */
export async function runWhatsAppWorkerTickForUser(userId: string): Promise<void> {
  // Agent WhatsApp temporairement réservé au compte administrateur.
  if (!(await isWhatsAppAdminUser(userId))) return;
  const settings = await getWhatsAppSettings(userId);
  if (!settings.enabled || !settings.sessionId) return;
  const providerReady =
    settings.provider === "evolution" ? isEvolutionConfigured() : isWaaConnectConfigured();
  if (!providerReady) return;
  await recoverStaleRunningJobs(userId);
  const connected = await refreshSessionIfDue(userId, settings);
  if (!connected) return;
  // Evolution API pousse les messages via webhook ; WaaConnect nécessite un polling.
  if (settings.provider === "waaconnect") await pollIncoming(userId, settings);
  const latestSettings = await getWhatsAppSettings(userId);
  if (!latestSettings.enabled || !latestSettings.sessionId) return;
  if (latestSettings.provider !== settings.provider) return;
  await processDueJobs(userId, 5);
}

/** Un cycle complet pour tous les utilisateurs configurés — utilisé par la boucle et le cron. */
export async function runWhatsAppWorkerTick(): Promise<void> {
  await touchWhatsAppHeartbeat();
  const userIds = await listWhatsAppWorkerUserIds();
  for (const userId of userIds) {
    try {
      if (!(await isWhatsAppAdminUser(userId))) continue;
      await runWhatsAppWorkerTickForUser(userId);
    } catch (error) {
      console.error(
        `[whatsapp] utilisateur ${userId} en erreur :`,
        error instanceof Error ? error.message : error,
      );
    }
  }
}

async function tick(): Promise<void> {
  const worker = state();
  if (worker.tickRunning) return;
  worker.tickRunning = true;
  try {
    await runWhatsAppWorkerTick();
  } catch (error) {
    console.error("[whatsapp] boucle en erreur :", error instanceof Error ? error.message : error);
  } finally {
    worker.tickRunning = false;
  }
}

export function startWhatsAppWorker(): void {
  const worker = state();
  if (worker.started) return;
  worker.started = true;
  void touchWhatsAppHeartbeat().catch(() => {});
  worker.heartbeatTimer = setInterval(() => void touchWhatsAppHeartbeat().catch(() => {}), HEARTBEAT_MS);
  worker.heartbeatTimer.unref?.();
  worker.tickTimer = setInterval(() => void tick(), TICK_MS);
  worker.tickTimer.unref?.();
  setTimeout(() => void tick(), 600).unref?.();
}

export function stopWhatsAppWorker(): void {
  const worker = state();
  worker.started = false;
  if (worker.tickTimer) clearInterval(worker.tickTimer);
  if (worker.heartbeatTimer) clearInterval(worker.heartbeatTimer);
  worker.tickTimer = null;
  worker.heartbeatTimer = null;
}

/** Diagnostic utile sans exposer de secrets. */
export async function getWhatsAppWorkerHealth(userId: string): Promise<{
  configured: boolean;
  ai: boolean;
  enabled: boolean;
  sessionConfigured: boolean;
}> {
  const settings = await getWhatsAppSettings(userId);
  const ai = await getPublicAiStatus();
  return {
    configured:
      settings.provider === "evolution" ? isEvolutionConfigured() : isWaaConnectConfigured(),
    ai: ai.configured,
    enabled: settings.enabled,
    sessionConfigured: Boolean(settings.sessionId),
  };
}

/** Formate un rendez-vous pour l'affichage (réexport pour le service/UI). */
export function formatAppointmentLabel(iso: string, timeZone: string): string {
  return formatInTimezone(iso, timeZone);
}

/** Types réexportés pour les tests isolés. */
export type { Prospect, WhatsAppMessage };
