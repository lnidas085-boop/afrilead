import { z } from "zod";
import { getPublicAiStatus } from "../ai";
import { firstIssue } from "../api";
import { normalizePhone, samePhoneNumber } from "../phone";
import { getProfile, getProspect, listProspects } from "../repo";
import { trackServerEvent } from "../analytics/server";
import {
  WHATSAPP_PROVIDER_LABELS,
  WHATSAPP_PROVIDERS,
  type Profile,
  type Prospect,
  type WhatsAppAlert,
  type WhatsAppAvailableSession,
  type WhatsAppConversationDetail,
  type WhatsAppConversationListResponse,
  type WhatsAppConversationStatus,
  type WhatsAppLaunchResponse,
  type WhatsAppLaunchSchedule,
  type WhatsAppPairingCodeResponse,
  type WhatsAppProspectCandidate,
  type WhatsAppProvider,
  type WhatsAppQrResponse,
  type WhatsAppSessionCreateResponse,
  type WhatsAppSessionInfo,
  type WhatsAppSettings,
  type WhatsAppStatusResponse,
} from "../types";
import { getAccountEmail, isAlertEmailConfigured } from "./email";
import {
  WhatsAppError,
  connectWaaSession,
  createWaaSession,
  deleteWaaSession,
  getWaaAccount,
  getWaaSessionQr,
  getWaaSessionStatus,
  isWaaConnectConfigured,
  listWaaSessions,
  requestWaaPairingCode,
  sendWaaText,
} from "./client";
import {
  EVOLUTION_CONFIG_MESSAGE,
  checkEvolutionApi,
  createEvolutionInstance,
  deleteEvolutionInstance,
  ensureEvolutionBehaviorSettings,
  evolutionInstanceNameForUser,
  getEvolutionConnectionState,
  getEvolutionQr,
  isEvolutionConfigured,
  requestEvolutionPairingCode,
  sendEvolutionText,
  setEvolutionWebhook,
} from "./evolution";
import {
  acknowledgeAlert,
  cancelPendingJobs,
  clearWhatsAppSession,
  countConversationsCreated,
  countOutboundByKind,
  createConversation,
  enqueueJob,
  getConversationRow,
  getConversationRowByPhone,
  getConversationSummary,
  getWhatsAppHeartbeat,
  getWhatsAppSettings,
  getWhatsAppSettingsContext,
  hasPendingJob,
  lastOutboundAtByKinds,
  listAlerts,
  listAlertsByConversation,
  listAppointmentsByConversation,
  listConversations,
  listMessages,
  createAlert,
  getAlert,
  insertOutboundMessage,
  saveWhatsAppSettings,
  setAlertJob,
  setWhatsAppProvider,
  setWhatsAppSession,
  updateConversation,
  updateOutboundMessage,
  updateProspectStatusIfCurrent,
  updateWhatsAppSessionState,
  type ConversationRow,
} from "./repo";
import { isQuietHour, localDayRange, nextAllowedProactiveTime, timezoneIsValid } from "./time";

/**
 * Plafond plateforme non dépassable de nouveaux prospects contactés par jour
 * (et de messages proactifs), appliqué à tous les comptes y compris administrateurs,
 * pour limiter le risque de blocage du numéro WhatsApp.
 */
export const PLATFORM_DAILY_NEW_LIMIT = 20;

export class WhatsAppServiceError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "WhatsAppServiceError";
  }
}

function mapWaaError(error: unknown): never {
  if (error instanceof WhatsAppServiceError) throw error;
  if (error instanceof WhatsAppError) {
    const status = error.status === 401 || error.status === 403 ? 400 : 502;
    throw new WhatsAppServiceError(error.message, status);
  }
  throw error;
}

/* --------------------------------- Statut ---------------------------------- */

function isProviderConfigured(provider: WhatsAppProvider): boolean {
  return provider === "evolution" ? isEvolutionConfigured() : isWaaConnectConfigured();
}

function providerConfigMessage(provider: WhatsAppProvider): string {
  return provider === "evolution"
    ? EVOLUTION_CONFIG_MESSAGE
    : "WaaConnect n'est pas configuré : ajoutez WACONNECT_API_KEY dans le fichier .env.local puis redémarrez l'application.";
}

function evolutionDisplayName(instanceName: string, liveName: string): string | undefined {
  const value = liveName.trim();
  if (!value || value === instanceName) return undefined;
  return value;
}

async function sessionInfoForUser(userId: string): Promise<WhatsAppSessionInfo | null> {
  const { row, provider } = await getWhatsAppSettingsContext(userId);
  const isEvolution = provider === "evolution";
  const id = isEvolution ? row.evolution_instance : row.session_id;
  if (!id) return null;
  return {
    id,
    name: isEvolution ? row.evolution_name : row.session_name,
    phone: isEvolution ? row.evolution_phone : row.session_phone,
    status: (isEvolution ? row.evolution_state : row.session_state) as WhatsAppSessionInfo["status"],
    error: isEvolution ? row.evolution_error : row.session_error,
    checkedAt: isEvolution ? row.evolution_checked_at : row.session_checked_at,
  };
}

async function trackSessionConnected(
  userId: string,
  sessionId: string | null | undefined,
  provider: WhatsAppProvider,
): Promise<void> {
  if (!sessionId) return;
  await trackServerEvent(
    userId,
    "whatsapp_session_connected",
    { provider },
    { dedupeKey: `whatsapp_session_connected:${userId}:${sessionId}` },
  );
}

export async function getWhatsAppStatus(
  userId: string,
  probe = false,
): Promise<WhatsAppStatusResponse> {
  const { row, settings, provider, isAdmin, availableProviders } = await getWhatsAppSettingsContext(userId);
  const configuredProviders: Record<WhatsAppProvider, boolean> = {
    waaconnect: isWaaConnectConfigured(),
    evolution: isEvolutionConfigured(),
  };
  const configured = configuredProviders[provider];
  const ai = await getPublicAiStatus();
  const accountEmail = (await getAccountEmail(userId)) ?? "";
  const heartbeat = await getWhatsAppHeartbeat();
  const heartbeatMs = heartbeat ? Date.parse(heartbeat) : NaN;
  const localWorkerActive = Number.isFinite(heartbeatMs) && Date.now() - heartbeatMs < 25_000;
  // Evolution API fonctionne par webhook + tâches planifiées : pas de heartbeat local requis.
  const workerActive = provider === "evolution" ? true : localWorkerActive;
  let probeResult: { ok: boolean; message: string } | undefined;

  if (probe) {
    if (!configured) {
      probeResult = { ok: false, message: providerConfigMessage(provider) };
    } else if (provider === "evolution") {
      try {
        const api = await checkEvolutionApi();
        if (!settings.sessionId) {
          probeResult = {
            ok: true,
            message: `Connexion WhatsApp OK (${api.instances} session(s) sur le serveur). Créez votre session WhatsApp pour associer votre numéro.`,
          };
        } else {
          const live = await getEvolutionConnectionState(settings.sessionId);
          const displayName = evolutionDisplayName(settings.sessionId, live.name);
          await updateWhatsAppSessionState(userId, "evolution", {
            state: live.status,
            phone: live.phone || undefined,
            name: displayName,
            error: live.lastError,
          });
          if (live.status === "CONNECTED") {
            await trackSessionConnected(userId, settings.sessionId, "evolution");
            await ensureEvolutionBehaviorSettings(settings.sessionId).catch(() => undefined);
          }
          probeResult =
            live.status === "CONNECTED"
              ? { ok: true, message: "Connexion WhatsApp OK : la session WhatsApp est connectée." }
              : {
                  ok: false,
                  message: `Le service WhatsApp répond, mais la session WhatsApp n'est pas connectée (état : ${live.status}).`,
                };
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "Erreur de connexion WhatsApp inconnue.";
        if (settings.sessionId && error instanceof WhatsAppError && (error.status === 401 || error.status === 403)) {
          await updateWhatsAppSessionState(userId, "evolution", { state: "ERROR", error: message });
        }
        probeResult = { ok: false, message };
      }
    } else {
      try {
        const account = await getWaaAccount();
        if (!settings.sessionId) {
          probeResult = {
            ok: true,
            message: `Connexion WaaConnect OK (compte ${account.email || "connecté"}). Créez une session WhatsApp pour associer votre numéro.`,
          };
        } else {
          const live = await getWaaSessionStatus(settings.sessionId);
          await updateWhatsAppSessionState(userId, "waaconnect", {
            state: live.status,
            phone: live.phone || undefined,
            name: live.name || undefined,
            error: live.lastError,
          });
          if (live.status === "CONNECTED") await trackSessionConnected(userId, settings.sessionId, "waaconnect");
          probeResult =
            live.status === "CONNECTED"
              ? { ok: true, message: "Connexion WaaConnect OK : la session WhatsApp est connectée." }
              : {
                  ok: false,
                  message: `WaaConnect répond, mais la session WhatsApp n'est pas connectée (état : ${live.status}).`,
                };
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "Erreur WaaConnect inconnue.";
        if (settings.sessionId && error instanceof WhatsAppError && (error.status === 401 || error.status === 403)) {
          await updateWhatsAppSessionState(userId, "waaconnect", { state: "ERROR", error: message });
        }
        probeResult = { ok: false, message };
      }
    }
  }

  const latest = probe ? await getWhatsAppSettingsContext(userId) : null;
  const activeRow = latest?.row ?? row;
  const activeSettings = latest?.settings ?? settings;
  const isEvolution = provider === "evolution";
  const sessionId = isEvolution ? activeRow.evolution_instance : activeRow.session_id;
  const session: WhatsAppSessionInfo | null = sessionId
    ? {
        id: sessionId,
        name: isEvolution ? activeRow.evolution_name : activeRow.session_name,
        phone: isEvolution ? activeRow.evolution_phone : activeRow.session_phone,
        status: (isEvolution ? activeRow.evolution_state : activeRow.session_state) as WhatsAppSessionInfo["status"],
        error: isEvolution ? activeRow.evolution_error : activeRow.session_error,
        checkedAt: isEvolution ? activeRow.evolution_checked_at : activeRow.session_checked_at,
      }
    : null;

  return {
    configured,
    provider,
    isAdmin,
    availableProviders,
    configuredProviders,
    session,
    settings: activeSettings,
    worker: {
      active: workerActive,
      lastHeartbeat: heartbeat,
      listening:
        workerActive &&
        activeSettings.enabled &&
        Boolean(sessionId) &&
        (provider === "evolution" || localWorkerActive),
    },
    ai: { configured: ai.configured, model: ai.model },
    alerts: {
      emailConfigured: isAlertEmailConfigured(),
      accountEmail,
    },
    ...(probeResult ? { probe: probeResult } : {}),
  };
}

/** Sélectionne le fournisseur actif (réservé aux administrateurs). */
export async function selectWhatsAppProvider(
  userId: string,
  rawProvider: unknown,
): Promise<WhatsAppStatusResponse> {
  const { isAdmin, availableProviders } = await getWhatsAppSettingsContext(userId);
  if (!isAdmin) {
    throw new WhatsAppServiceError("Le choix du fournisseur WhatsApp est réservé aux administrateurs.", 403);
  }
  const provider = (WHATSAPP_PROVIDERS as readonly string[]).includes(String(rawProvider))
    ? (rawProvider as WhatsAppProvider)
    : null;
  if (!provider) throw new WhatsAppServiceError("Fournisseur WhatsApp invalide.");
  if (!availableProviders.includes(provider)) {
    throw new WhatsAppServiceError("Fournisseur WhatsApp non disponible pour ce compte.", 403);
  }
  await setWhatsAppProvider(userId, provider);
  return getWhatsAppStatus(userId);
}

/* ------------------------------- Session Waa ------------------------------- */

export async function createWhatsAppSession(
  userId: string,
  nameInput?: string,
): Promise<WhatsAppSessionCreateResponse> {
  const { settings, provider } = await getWhatsAppSettingsContext(userId);
  const name = (nameInput ?? "").trim().slice(0, 80) || "AfriLead — Agent WhatsApp";

  if (provider === "evolution") {
    if (!isEvolutionConfigured()) throw new WhatsAppServiceError(EVOLUTION_CONFIG_MESSAGE);
    if (settings.sessionId) {
      throw new WhatsAppServiceError(
        "Une session WhatsApp est déjà enregistrée pour ce compte. Utilisez « Se connecter / Afficher le QR code ».",
      );
    }
    const instanceName = evolutionInstanceNameForUser(userId);
    let instance: Awaited<ReturnType<typeof createEvolutionInstance>> | null = null;
    try {
      instance = await createEvolutionInstance(instanceName);
    } catch (error) {
      if (error instanceof WhatsAppError && error.status === 409) {
        try {
          const existing = await getEvolutionConnectionState(instanceName);
          instance = { ...existing, qrCode: null };
        } catch {
          mapWaaError(error);
        }
      } else {
        mapWaaError(error);
      }
    }
    if (!instance) throw new WhatsAppServiceError("Impossible de créer la session WhatsApp. Réessayez.", 502);
    const initialState =
      instance.status === "CONNECTED"
        ? "CONNECTED"
        : instance.qrCode
          ? "QR_READY"
          : instance.status === "UNKNOWN"
            ? "CONNECTING"
            : instance.status;
    await setWhatsAppSession(userId, "evolution", {
      id: instanceName,
      name,
      phone: instance.phone || undefined,
      state: initialState,
      error: null,
    });
    try {
      await setEvolutionWebhook(instanceName);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Configuration du webhook impossible.";
      await updateWhatsAppSessionState(userId, "evolution", { state: initialState, error: message });
    }
    await ensureEvolutionBehaviorSettings(instanceName).catch(() => undefined);
    const info = await sessionInfoForUser(userId);
    if (!info) throw new WhatsAppServiceError("Session introuvable après création.", 500);
    return { session: info, qrCode: instance.qrCode };
  }

  if (!isWaaConnectConfigured()) {
    throw new WhatsAppServiceError(
      "WaaConnect n'est pas configuré : ajoutez WACONNECT_API_KEY dans le fichier .env.local puis redémarrez l'application.",
    );
  }
  if (settings.sessionId) {
    throw new WhatsAppServiceError(
      "Une session WhatsApp est déjà enregistrée dans l'application. Utilisez le bouton « Se connecter / Afficher le QR code ».",
    );
  }
  let session: Awaited<ReturnType<typeof createWaaSession>>;
  try {
    session = await createWaaSession(name);
  } catch (error) {
    if (error instanceof WhatsAppError && error.status === 400 && /session limit/i.test(error.message)) {
      throw new WhatsAppServiceError(
        "Votre forfait WaaConnect a atteint sa limite de sessions. Réutilisez la session existante proposée ci-dessous, ou supprimez-en une dans votre tableau de bord WaaConnect.",
        409,
      );
    }
    mapWaaError(error);
  }
  if (!session.id) {
    throw new WhatsAppServiceError("WaaConnect n'a pas renvoyé d'identifiant de session.", 502);
  }
  await setWhatsAppSession(userId, "waaconnect", {
    id: session.id,
    name: session.name || name,
    phone: session.phone || undefined,
    state: session.status,
    error: session.lastError,
  });
  try {
    const connected = await connectWaaSession(session.id);
    await updateWhatsAppSessionState(userId, "waaconnect", {
      state: connected.status,
      phone: connected.phone || undefined,
      name: connected.name || name,
      error: connected.lastError,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Connexion impossible.";
    await updateWhatsAppSessionState(userId, "waaconnect", { state: "ERROR", error: message });
  }
  const info = await sessionInfoForUser(userId);
  if (!info) throw new WhatsAppServiceError("Session introuvable après création.", 500);
  return { session: info, qrCode: null };
}

/** Liste les sessions déjà présentes dans le compte WaaConnect (pour les réutiliser). */
export async function listWhatsAppAvailableSessions(userId: string): Promise<WhatsAppAvailableSession[]> {
  const { provider } = await getWhatsAppSettingsContext(userId);
  if (provider !== "waaconnect") return [];
  if (!isWaaConnectConfigured()) {
    throw new WhatsAppServiceError(
      "WaaConnect n'est pas configuré : ajoutez WACONNECT_API_KEY dans le fichier .env.local puis redémarrez l'application.",
    );
  }
  try {
    const sessions = await listWaaSessions();
    return sessions.map((item) => ({
      id: item.id,
      name: item.name,
      status: item.status,
      phone: item.phone,
      lastError: item.lastError,
    }));
  } catch (error) {
    mapWaaError(error);
  }
}

/** Rattache l'application à une session WaaConnect existante et relance la connexion si besoin. */
export async function useExistingWhatsAppSession(
  userId: string,
  sessionIdInput: string,
): Promise<WhatsAppSessionCreateResponse> {
  const { settings, provider } = await getWhatsAppSettingsContext(userId);
  if (provider !== "waaconnect") {
    throw new WhatsAppServiceError(
      "Une session WhatsApp dédiée est créée automatiquement : aucune session existante à rattacher.",
    );
  }
  if (!isWaaConnectConfigured()) {
    throw new WhatsAppServiceError(
      "WaaConnect n'est pas configuré : ajoutez WACONNECT_API_KEY dans le fichier .env.local puis redémarrez l'application.",
    );
  }
  const sessionId = sessionIdInput.trim();
  if (!sessionId) throw new WhatsAppServiceError("Identifiant de session manquant.");
  if (settings.sessionId) {
    throw new WhatsAppServiceError(
      "Une session WhatsApp est déjà enregistrée dans l'application.",
    );
  }
  let selected: Awaited<ReturnType<typeof listWaaSessions>>[number] | undefined;
  try {
    const sessions = await listWaaSessions();
    selected = sessions.find((item) => item.id === sessionId);
  } catch (error) {
    mapWaaError(error);
  }
  if (!selected) {
    throw new WhatsAppServiceError(
      "Session WaaConnect introuvable sur votre compte. Vérifiez qu'elle n'a pas été supprimée dans votre tableau de bord WaaConnect.",
      404,
    );
  }
  const name = selected.name || "Session WhatsApp";
  await setWhatsAppSession(userId, "waaconnect", {
    id: selected.id,
    name,
    phone: selected.phone || undefined,
    state: selected.status,
    error: selected.lastError,
  });
  if (selected.status !== "CONNECTED") {
    try {
      const connected = await connectWaaSession(selected.id);
      await updateWhatsAppSessionState(userId, "waaconnect", {
        state: connected.status,
        phone: connected.phone || undefined,
        name: connected.name || name,
        error: connected.lastError,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Connexion impossible.";
      await updateWhatsAppSessionState(userId, "waaconnect", { state: "ERROR", error: message });
    }
  }
  const info = await sessionInfoForUser(userId);
  if (!info) throw new WhatsAppServiceError("Session introuvable après association.", 500);
  return { session: info, qrCode: null };
}

export async function connectWhatsAppSession(userId: string): Promise<WhatsAppSessionInfo> {
  const settings = await getWhatsAppSettings(userId);
  if (!settings.sessionId) {
    throw new WhatsAppServiceError("Créez d'abord une session WhatsApp.");
  }
  if (settings.provider === "evolution") {
    if (!isEvolutionConfigured()) throw new WhatsAppServiceError(EVOLUTION_CONFIG_MESSAGE);
    try {
      await setEvolutionWebhook(settings.sessionId);
    } catch {
      // Le webhook pourra être reconfiguré lors d'une prochaine connexion.
    }
    try {
      const live = await getEvolutionConnectionState(settings.sessionId);
      const displayName = evolutionDisplayName(settings.sessionId, live.name);
      if (live.status === "CONNECTED") {
        await updateWhatsAppSessionState(userId, "evolution", {
          state: "CONNECTED",
          phone: live.phone || undefined,
          name: displayName,
          error: null,
        });
        await trackSessionConnected(userId, settings.sessionId, "evolution");
        await ensureEvolutionBehaviorSettings(settings.sessionId).catch(() => undefined);
      } else {
        const qr = await getEvolutionQr(settings.sessionId);
        const state = qr.status !== "UNKNOWN" ? qr.status : "CONNECTING";
        await updateWhatsAppSessionState(userId, "evolution", {
          state,
          phone: live.phone || undefined,
          name: displayName,
          error: null,
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Connexion impossible.";
      await updateWhatsAppSessionState(userId, "evolution", { state: "ERROR", error: message });
      mapWaaError(error);
    }
    const info = await sessionInfoForUser(userId);
    if (!info) throw new WhatsAppServiceError("Session introuvable.", 500);
    return info;
  }

  try {
    const session = await connectWaaSession(settings.sessionId);
    await updateWhatsAppSessionState(userId, "waaconnect", {
      state: session.status,
      phone: session.phone || undefined,
      name: session.name || undefined,
      error: session.lastError,
    });
    if (session.status === "CONNECTED") await trackSessionConnected(userId, settings.sessionId, "waaconnect");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Connexion impossible.";
    await updateWhatsAppSessionState(userId, "waaconnect", { state: "ERROR", error: message });
    mapWaaError(error);
  }
  const info = await sessionInfoForUser(userId);
  if (!info) throw new WhatsAppServiceError("Session introuvable.", 500);
  return info;
}

export async function getWhatsAppQrCode(userId: string): Promise<WhatsAppQrResponse> {
  const settings = await getWhatsAppSettings(userId);
  if (!settings.sessionId) {
    throw new WhatsAppServiceError("Créez d'abord une session WhatsApp.");
  }
  if (settings.provider === "evolution") {
    if (!isEvolutionConfigured()) throw new WhatsAppServiceError(EVOLUTION_CONFIG_MESSAGE);
    try {
      const live = await getEvolutionConnectionState(settings.sessionId);
      const displayName = evolutionDisplayName(settings.sessionId, live.name);
      await updateWhatsAppSessionState(userId, "evolution", {
        state: live.status,
        phone: live.phone || undefined,
        name: displayName,
        error: live.lastError,
      });
      if (live.status === "CONNECTED") {
        await trackSessionConnected(userId, settings.sessionId, "evolution");
        await ensureEvolutionBehaviorSettings(settings.sessionId).catch(() => undefined);
        return { status: "CONNECTED", qrCode: null, phone: live.phone, error: null };
      }
      const qr = await getEvolutionQr(settings.sessionId);
      const state = qr.status !== "UNKNOWN" ? qr.status : live.status;
      await updateWhatsAppSessionState(userId, "evolution", {
        state,
        phone: live.phone || undefined,
        error: live.lastError,
      });
      return {
        status: state,
        qrCode: qr.qrCode,
        phone: live.phone || settings.sessionPhone,
        error: live.lastError,
      };
    } catch (error) {
      if (error instanceof WhatsAppError) {
        await updateWhatsAppSessionState(userId, "evolution", { state: "ERROR", error: error.message });
      }
      mapWaaError(error);
    }
  }

  try {
    const status = await getWaaSessionStatus(settings.sessionId);
    await updateWhatsAppSessionState(userId, "waaconnect", {
      state: status.status,
      phone: status.phone || undefined,
      name: status.name || undefined,
      error: status.lastError,
    });
    if (status.status === "CONNECTED") {
      await trackSessionConnected(userId, settings.sessionId, "waaconnect");
      return { status: "CONNECTED", qrCode: null, phone: status.phone, error: null };
    }
    const qr = await getWaaSessionQr(settings.sessionId);
    const state = qr.status !== "UNKNOWN" ? qr.status : status.status;
    await updateWhatsAppSessionState(userId, "waaconnect", {
      state,
      phone: status.phone || undefined,
      error: status.lastError,
    });
    return {
      status: state,
      qrCode: qr.qrCode,
      phone: status.phone,
      error: status.lastError,
    };
  } catch (error) {
    if (error instanceof WhatsAppError) {
      await updateWhatsAppSessionState(userId, "waaconnect", { state: "ERROR", error: error.message });
    }
    mapWaaError(error);
  }
}

/**
 * Supprime la session côté fournisseur puis détache l'application.
 * Refusé tant que l'agent est activé pour éviter toute suppression accidentelle.
 */
export async function deleteWhatsAppSession(userId: string): Promise<void> {
  const settings = await getWhatsAppSettings(userId);
  if (settings.enabled) {
    throw new WhatsAppServiceError(
      "Désactivez puis enregistrez l'agent avant de supprimer la session WhatsApp.",
    );
  }
  if (!settings.sessionId) {
    throw new WhatsAppServiceError("Aucune session WhatsApp enregistrée dans l'application.");
  }
  if (settings.provider === "evolution") {
    if (isEvolutionConfigured()) {
      try {
        await deleteEvolutionInstance(settings.sessionId);
      } catch (error) {
        if (!(error instanceof WhatsAppError && error.status === 404)) {
          mapWaaError(error);
        }
      }
    }
    await clearWhatsAppSession(userId, "evolution");
    return;
  }
  if (isWaaConnectConfigured()) {
    try {
      await deleteWaaSession(settings.sessionId);
    } catch (error) {
      // Session déjà supprimée côté WaaConnect : on nettoie quand même l'association locale.
      if (!(error instanceof WhatsAppError && error.status === 404)) {
        mapWaaError(error);
      }
    }
  }
  await clearWhatsAppSession(userId, "waaconnect");
}

/** Demande un code de pairing pour le numéro de l'agent (alternative au QR). */
export async function requestWhatsAppPairingCode(
  userId: string,
  phoneInput: string,
): Promise<WhatsAppPairingCodeResponse> {
  const settings = await getWhatsAppSettings(userId);
  if (!isProviderConfigured(settings.provider)) {
    throw new WhatsAppServiceError(providerConfigMessage(settings.provider));
  }
  if (!settings.sessionId) {
    throw new WhatsAppServiceError("Créez d'abord une session WhatsApp.");
  }
  const profile = await getProfile(userId);
  const normalized = normalizePhone(phoneInput, profile.countryCode || "33");
  if (!normalized) {
    throw new WhatsAppServiceError(
      "Numéro de téléphone invalide. Utilisez le format international, par exemple +33 6 12 34 56 78.",
    );
  }
  if (settings.provider === "evolution") {
    try {
      await setEvolutionWebhook(settings.sessionId).catch(() => {});
      const result = await requestEvolutionPairingCode(settings.sessionId, normalized);
      if (!result.pairingCode) {
        throw new WhatsAppServiceError("Aucun code de pairing n'a été généré. Réessayez.", 502);
      }
      await updateWhatsAppSessionState(userId, "evolution", {
        state: result.status === "UNKNOWN" ? "CONNECTING" : result.status,
        error: null,
      });
      return { pairingCode: result.pairingCode };
    } catch (error) {
      mapWaaError(error);
    }
  }
  const current = await sessionInfoForUser(userId);
  if (current && current.status !== "CONNECTING" && current.status !== "QR_READY") {
    try {
      const connected = await connectWaaSession(settings.sessionId);
      await updateWhatsAppSessionState(userId, "waaconnect", {
        state: connected.status,
        phone: connected.phone || undefined,
        name: connected.name || undefined,
        error: connected.lastError,
      });
    } catch (error) {
      mapWaaError(error);
    }
  }
  try {
    const pairingCode = await requestWaaPairingCode(settings.sessionId, normalized);
    if (!pairingCode) {
      throw new WhatsAppServiceError("WaaConnect n'a pas renvoyé de code de pairing.", 502);
    }
    return { pairingCode };
  } catch (error) {
    mapWaaError(error);
  }
}

/** Envoie un message texte via le fournisseur actif des réglages. */
export async function sendWhatsAppTextForSettings(
  settings: WhatsAppSettings,
  to: string,
  message: string,
  options: { typingMs?: number } = {},
): Promise<{ id: string }> {
  if (!isProviderConfigured(settings.provider)) {
    throw new WhatsAppServiceError(providerConfigMessage(settings.provider));
  }
  if (!settings.sessionId) {
    throw new WhatsAppServiceError("Aucune session WhatsApp active.");
  }
  if (settings.provider === "evolution") {
    return sendEvolutionText(settings.sessionId, to, message, options);
  }
  return sendWaaText(settings.sessionId, to, message, options);
}

/** Libellé du fournisseur actif pour les messages d'erreur. */
export function providerLabel(provider: WhatsAppProvider): string {
  return WHATSAPP_PROVIDER_LABELS[provider];
}

const settingsInputSchema = z.object({
  enabled: z.boolean(),
  ownerPhone: z.string().max(40),
  customPrompt: z.string().max(8000, "Les instructions personnalisées sont limitées à 8000 caractères."),
  appointmentsEnabled: z.boolean(),
  availabilityDays: z
    .array(z.number().int().min(1).max(7))
    .min(1, "Sélectionnez au moins un jour de disponibilité.")
    .max(7),
  availabilityStartHour: z.number().int().min(0).max(23),
  availabilityEndHour: z.number().int().min(1).max(24),
  timezone: z.string().trim().min(1).max(80),
  dailyNewLimit: z.number().int().min(1).max(PLATFORM_DAILY_NEW_LIMIT),
  dailyMessageLimit: z.number().int().min(1).max(PLATFORM_DAILY_NEW_LIMIT),
  followupsEnabled: z.boolean(),
  maxFollowups: z.number().int().min(0).max(5),
  followupDelayHours: z.number().int().min(1).max(336),
  quietStartHour: z.number().int().min(0).max(23),
  quietEndHour: z.number().int().min(0).max(23),
});

export async function saveWhatsAppSettingsFromInput(
  userId: string,
  raw: unknown,
): Promise<WhatsAppSettings> {
  const parsed = settingsInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new WhatsAppServiceError(firstIssue(parsed.error));
  }
  const input = parsed.data;
  if (input.availabilityEndHour <= input.availabilityStartHour) {
    throw new WhatsAppServiceError("L'heure de fin des disponibilités doit être après l'heure de début.");
  }
  if (!timezoneIsValid(input.timezone)) {
    throw new WhatsAppServiceError("Fuseau horaire invalide (exemple : Europe/Paris).");
  }
  const profile = await getProfile(userId);
  const rawOwner = input.ownerPhone.trim();
  const ownerPhone = rawOwner ? normalizePhone(rawOwner, profile.countryCode) ?? "" : "";
  if (rawOwner && !ownerPhone) {
    throw new WhatsAppServiceError(
      "Numéro WhatsApp du responsable invalide. Utilisez un numéro avec indicatif international, ex. +33 6 12 34 56 78.",
    );
  }
  const current = await getWhatsAppSettings(userId);
  // Le numéro WhatsApp du responsable est optionnel : les alertes restent
  // toujours disponibles dans l'application et par e-mail. S'il est renseigné,
  // il doit être distinct du numéro de l'agent pour éviter les boucles.
  if (ownerPhone && samePhoneNumber(current.sessionPhone, ownerPhone, profile.countryCode)) {
    throw new WhatsAppServiceError(
      "Le numéro du responsable est identique au numéro WhatsApp de l'agent : utilisez un autre numéro ou laissez le champ vide (alertes in-app et e-mail).",
    );
  }
  if (input.enabled && !current.sessionId) {
    throw new WhatsAppServiceError("Créez et connectez une session WhatsApp avant d'activer l'agent.");
  }
  const days = Array.from(new Set(input.availabilityDays)).sort((a, b) => a - b);
  return saveWhatsAppSettings(userId, {
    enabled: input.enabled,
    ownerPhone,
    customPrompt: input.customPrompt.trim(),
    appointmentsEnabled: input.appointmentsEnabled,
    availabilityDays: days,
    availabilityStartHour: input.availabilityStartHour,
    availabilityEndHour: input.availabilityEndHour,
    timezone: input.timezone,
    dailyNewLimit: input.dailyNewLimit,
    dailyMessageLimit: input.dailyMessageLimit,
    followupsEnabled: input.followupsEnabled,
    maxFollowups: input.maxFollowups,
    followupDelayHours: input.followupDelayHours,
    quietStartHour: input.quietStartHour,
    quietEndHour: input.quietEndHour,
  });
}

/* ------------------------------ Prospects éligibles ------------------------ */

function eligibilityFor(
  prospect: Prospect,
  profile: Profile,
  conversationsByPhone: Map<string, ConversationRow>,
  conversationsByProspect: Map<number, ConversationRow>,
): { phoneNormalized: string | null; eligible: boolean; reason: string | null; conversation: ConversationRow | null } {
  const phoneNormalized = normalizePhone(prospect.phone, profile.countryCode);
  const conversation =
    conversationsByProspect.get(prospect.id) ??
    (phoneNormalized ? conversationsByPhone.get(phoneNormalized) ?? null : null);
  if (!prospect.phone.trim()) {
    return { phoneNormalized, eligible: false, reason: "Numéro WhatsApp manquant", conversation };
  }
  if (!phoneNormalized) {
    return { phoneNormalized, eligible: false, reason: "Numéro de téléphone invalide", conversation };
  }
  if (conversation) {
    const labels: Record<WhatsAppConversationStatus, string> = {
      active: "Conversation déjà en cours avec l'agent",
      paused: "Conversation en pause (déjà existante)",
      needs_human: "Conversation nécessitant une intervention manuelle",
      opted_out: "Prospect désinscrit — ne pas recontacter",
      closed: "Conversation clôturée (déjà existante)",
    };
    return {
      phoneNormalized,
      eligible: false,
      reason: labels[conversation.status as WhatsAppConversationStatus] ?? "Conversation déjà existante",
      conversation,
    };
  }
  if (prospect.status === "Client") {
    return { phoneNormalized, eligible: false, reason: "Prospect déjà client", conversation: null };
  }
  if (prospect.status === "Rendez-vous") {
    return { phoneNormalized, eligible: false, reason: "Rendez-vous déjà planifié", conversation: null };
  }
  return { phoneNormalized, eligible: true, reason: null, conversation: null };
}

async function conversationRowsByUser(
  userId: string,
  limit: number,
): Promise<{ byPhone: Map<string, ConversationRow>; byProspect: Map<number, ConversationRow> }> {
  const conversations = await listConversations(userId, limit);
  const rows = (
    await Promise.all(conversations.map((summary) => getConversationRow(userId, summary.id)))
  ).filter((row): row is ConversationRow => row !== null);
  const byPhone = new Map<string, ConversationRow>();
  const byProspect = new Map<number, ConversationRow>();
  for (const row of rows) {
    byPhone.set(row.phone, row);
    if (row.prospect_id !== null) byProspect.set(Number(row.prospect_id), row);
  }
  return { byPhone, byProspect };
}

export async function listWhatsAppProspects(userId: string): Promise<WhatsAppProspectCandidate[]> {
  const profile = await getProfile(userId);
  const { byPhone, byProspect } = await conversationRowsByUser(userId, 500);
  return (await listProspects(userId)).map((prospect) => {
    const result = eligibilityFor(prospect, profile, byPhone, byProspect);
    return {
      id: prospect.id,
      name: prospect.name,
      sector: prospect.sector,
      city: prospect.city,
      phone: prospect.phone,
      phoneNormalized: result.phoneNormalized,
      prospectStatus: prospect.status,
      eligible: result.eligible,
      reason: result.reason,
      conversationId: result.conversation ? Number(result.conversation.id) : null,
      conversationStatus: result.conversation
        ? (result.conversation.status as WhatsAppConversationStatus)
        : null,
    };
  });
}

/* ------------------------------- Lancement --------------------------------- */

const launchSchema = z.object({
  prospectIds: z
    .array(z.number().int().positive())
    .min(1, "Sélectionnez au moins un prospect à contacter.")
    .max(50, "Trop de prospects sélectionnés (50 maximum par lancement)."),
});

async function assertSessionConnected(userId: string, settings: WhatsAppSettings): Promise<void> {
  if (!isProviderConfigured(settings.provider)) {
    throw new WhatsAppServiceError(providerConfigMessage(settings.provider));
  }
  if (!settings.sessionId) {
    throw new WhatsAppServiceError("Créez et connectez une session WhatsApp avant de lancer l'agent.");
  }
  if (settings.provider === "evolution") {
    let live: Awaited<ReturnType<typeof getEvolutionConnectionState>>;
    try {
      live = await getEvolutionConnectionState(settings.sessionId);
    } catch (error) {
      mapWaaError(error);
    }
    const displayName = evolutionDisplayName(settings.sessionId, live.name);
    await updateWhatsAppSessionState(userId, "evolution", {
      state: live.status,
      phone: live.phone || undefined,
      name: displayName,
      error: live.lastError,
    });
    if (live.status !== "CONNECTED") {
      throw new WhatsAppServiceError(
        `La session WhatsApp n'est pas connectée (état : ${live.status}). Scannez le QR code dans l'onglet Configuration puis réessayez.`,
      );
    }
    return;
  }
  let live: Awaited<ReturnType<typeof getWaaSessionStatus>>;
  try {
    live = await getWaaSessionStatus(settings.sessionId);
  } catch (error) {
    mapWaaError(error);
  }
  await updateWhatsAppSessionState(userId, "waaconnect", {
    state: live.status,
    phone: live.phone || undefined,
    name: live.name || undefined,
    error: live.lastError,
  });
  if (live.status !== "CONNECTED") {
    throw new WhatsAppServiceError(
      `La session WhatsApp n'est pas connectée (état : ${live.status}). Scannez le QR code dans l'onglet Configuration puis réessayez.`,
    );
  }
}

export async function launchWhatsAppConversations(
  userId: string,
  raw: unknown,
): Promise<WhatsAppLaunchResponse> {
  const parsed = launchSchema.safeParse(raw);
  if (!parsed.success) {
    throw new WhatsAppServiceError(firstIssue(parsed.error));
  }
  const ids = Array.from(new Set(parsed.data.prospectIds));
  const settings = await getWhatsAppSettings(userId);
  if (!settings.enabled) {
    throw new WhatsAppServiceError(
      "L'agent WhatsApp est désactivé. Activez-le dans l'onglet Configuration après avoir vérifié la session et les instructions.",
    );
  }
  await assertSessionConnected(userId, settings);
  const profile = await getProfile(userId);
  if (!profile.companyName.trim() || !(profile.offer.trim() || profile.activity.trim())) {
    throw new WhatsAppServiceError(
      "Complétez votre profil entreprise (nom de l'entreprise, activité ou offre) avant de contacter des prospects : l'agent ne doit rien inventer.",
    );
  }
  const ai = await getPublicAiStatus();
  if (!ai.configured) {
    throw new WhatsAppServiceError(
      "Aucun fournisseur d'IA n'est disponible. Configurez FREEMODEL_API_KEY ou ARENA_API_KEY côté serveur avant de lancer l'agent WhatsApp.",
    );
  }
  const now = new Date();
  const { start, end } = localDayRange(now, settings.timezone);
  const createdToday = await countConversationsCreated(userId, start.toISOString(), end.toISOString());
  // Plafond plateforme appliqué à tous les comptes (y compris administrateur) : 20 nouveaux contacts/jour max.
  const effectiveDailyNewLimit = Math.min(settings.dailyNewLimit, PLATFORM_DAILY_NEW_LIMIT);
  let remaining = Math.max(0, effectiveDailyNewLimit - createdToday);

  const { byPhone, byProspect } = await conversationRowsByUser(userId, 1000);

  const launched: WhatsAppLaunchResponse["launched"] = [];
  const skipped: WhatsAppLaunchResponse["skipped"] = [];
  for (const prospectId of ids) {
    const prospect = await getProspect(userId, prospectId);
    if (!prospect) {
      skipped.push({ prospectId, name: `#${prospectId}`, reason: "Prospect introuvable" });
      continue;
    }
    const eligibility = eligibilityFor(prospect, profile, byPhone, byProspect);
    if (!eligibility.eligible || !eligibility.phoneNormalized) {
      skipped.push({ prospectId, name: prospect.name, reason: eligibility.reason ?? "Prospect non éligible" });
      continue;
    }
    if (remaining <= 0) {
      skipped.push({
        prospectId,
        name: prospect.name,
        reason: `Plafond quotidien de nouveaux contacts atteint (${effectiveDailyNewLimit}/jour)`,
      });
      continue;
    }
    const conversation = await createConversation(userId, {
      prospectId: prospect.id,
      remoteJid: eligibility.phoneNormalized,
      phone: eligibility.phoneNormalized,
      name: prospect.name,
    });
    byPhone.set(eligibility.phoneNormalized, conversation);
    byProspect.set(prospect.id, conversation);
    await enqueueJob(userId, {
      conversationId: Number(conversation.id),
      type: "initial",
      dueAt: new Date(Date.now() + 1000),
      payload: { kind: "initial" },
    });
    remaining -= 1;
    launched.push({ prospectId: prospect.id, conversationId: Number(conversation.id), name: prospect.name });
  }
  const schedule: WhatsAppLaunchSchedule = {
    firstSendAt: null,
    quietHoursActive: false,
    quietEndsAt: null,
    minGapMinutes: 2,
    maxGapMinutes: 4,
  };
  if (launched.length > 0) {
    const tz = settings.timezone;
    const quietActive = isQuietHour(now, tz, settings.quietStartHour, settings.quietEndHour);
    let candidate = quietActive
      ? nextAllowedProactiveTime(now, tz, settings.quietStartHour, settings.quietEndHour)
      : new Date(now);
    const quietEndsAt = quietActive ? candidate.toISOString() : null;
    // Plafond quotidien de messages proactifs : report au lendemain si atteint.
    const sentToday = await countOutboundByKind(
      userId,
      start.toISOString(),
      end.toISOString(),
      ["initial", "followup"],
    );
    const effectiveMessageLimit = Math.min(settings.dailyMessageLimit, PLATFORM_DAILY_NEW_LIMIT);
    if (sentToday >= effectiveMessageLimit) {
      const tomorrow = new Date(end.getTime() + 1000);
      candidate = nextAllowedProactiveTime(tomorrow, tz, settings.quietStartHour, settings.quietEndHour);
    }
    // Cadence anti-rafale : même calcul que le worker pour le premier message lancé.
    const lastProactive = await lastOutboundAtByKinds(userId, ["initial", "followup"]);
    const lastMs = lastProactive ? Date.parse(lastProactive) : NaN;
    if (Number.isFinite(lastMs)) {
      const conversationId = launched[0].conversationId;
      const span = 4 * 60_000 - 2 * 60_000 + 1;
      const jitter = (Math.abs(Math.trunc(conversationId)) * 9301 + 49297) % span;
      const nextAllowed = lastMs + 2 * 60_000 + jitter;
      if (nextAllowed > candidate.getTime()) candidate = new Date(nextAllowed);
    }
    schedule.firstSendAt = candidate.toISOString();
    schedule.quietHoursActive = quietActive;
    schedule.quietEndsAt = quietEndsAt;
  }
  if (launched.length > 0) {
    await trackServerEvent(userId, "whatsapp_campaign_launched", {
      launched: launched.length,
      skipped: skipped.length,
    });
  }
  return { launched, skipped, schedule };
}

/* ------------------------------- Conversations ----------------------------- */

export async function listWhatsAppConversations(
  userId: string,
): Promise<WhatsAppConversationListResponse> {
  const [conversations, alerts] = await Promise.all([
    listConversations(userId),
    listAlerts(userId, 40),
  ]);
  return { conversations, alerts };
}

export async function getWhatsAppConversation(
  userId: string,
  id: number,
): Promise<WhatsAppConversationDetail> {
  const summary = await getConversationSummary(userId, id);
  if (!summary) throw new WhatsAppServiceError("Conversation introuvable.", 404);
  const [messages, appointments, alerts] = await Promise.all([
    listMessages(userId, id),
    listAppointmentsByConversation(userId, id),
    listAlertsByConversation(userId, id),
  ]);
  return { ...summary, messages, appointments, alerts };
}

export async function updateWhatsAppConversation(
  userId: string,
  id: number,
  raw: unknown,
): Promise<WhatsAppConversationDetail> {
  const parsed = z.object({ action: z.enum(["pause", "resume", "close"]) }).safeParse(raw);
  if (!parsed.success) throw new WhatsAppServiceError(firstIssue(parsed.error));
  const row = await getConversationRow(userId, id);
  if (!row) throw new WhatsAppServiceError("Conversation introuvable.", 404);
  const status = row.status as WhatsAppConversationStatus;
  if (parsed.data.action === "pause") {
    await updateConversation(userId, id, {
      status: "paused",
      aiEnabled: false,
      statusReason: "Mis en pause manuellement.",
    });
    await cancelPendingJobs(userId, id);
  } else if (parsed.data.action === "close") {
    await updateConversation(userId, id, {
      status: "closed",
      aiEnabled: false,
      statusReason: "Clôturée manuellement.",
    });
    await cancelPendingJobs(userId, id);
  } else {
    if (status === "opted_out") {
      throw new WhatsAppServiceError(
        "Ce prospect s'est désinscrit : la reprise automatique est interdite.",
      );
    }
    await updateConversation(userId, id, { status: "active", aiEnabled: true, statusReason: null });
    const hasJob =
      (await hasPendingJob(userId, id, "reply")) ||
      (await hasPendingJob(userId, id, "initial")) ||
      (await hasPendingJob(userId, id, "followup"));
    if (!hasJob) {
      const messages = await listMessages(userId, id, 200);
      const last = messages[messages.length - 1];
      if (!last) {
        await enqueueJob(userId, { conversationId: id, type: "initial", dueAt: new Date(Date.now() + 1000) });
      } else if (last.direction === "in") {
        await enqueueJob(userId, { conversationId: id, type: "reply", dueAt: new Date(Date.now() + 1000) });
      } else if (status === "needs_human" || status === "paused") {
        // Dernier message sortant : pas de relance automatique immédiate.
      }
    }
  }
  return getWhatsAppConversation(userId, id);
}

function typingDelay(message: string): number {
  return Math.max(600, Math.min(3000, Math.round(message.length * 18)));
}

export async function sendManualWhatsAppReply(
  userId: string,
  id: number,
  rawMessage: unknown,
): Promise<WhatsAppConversationDetail> {
  const parsed = z
    .object({
      message: z
        .string()
        .trim()
        .min(1, "Écrivez un message avant l'envoi.")
        .max(4000, "Message trop long (4000 caractères maximum)."),
    })
    .safeParse(rawMessage);
  if (!parsed.success) throw new WhatsAppServiceError(firstIssue(parsed.error));
  const conversation = await getConversationRow(userId, id);
  if (!conversation) throw new WhatsAppServiceError("Conversation introuvable.", 404);
  const status = conversation.status as WhatsAppConversationStatus;
  if (status === "opted_out") {
    throw new WhatsAppServiceError("Ce prospect s'est désinscrit : aucun envoi manuel n'est autorisé.");
  }
  if (status === "closed") {
    throw new WhatsAppServiceError("Cette conversation est clôturée : rouvrez-la (Reprendre) avant d'envoyer un message.");
  }
  const settings = await getWhatsAppSettings(userId);
  await assertSessionConnected(userId, settings);
  const text = parsed.data.message;
  const messageId = await insertOutboundMessage(userId, {
    conversationId: id,
    sender: "owner",
    content: text,
    status: "sending",
    kind: "manual",
  });
  try {
    const sent = await sendWhatsAppTextForSettings(settings, conversation.remote_jid, text, {
      typingMs: typingDelay(text),
    });
    await updateOutboundMessage(userId, messageId, { status: "sent", waMessageId: sent.id || null, error: null });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Envoi impossible.";
    await updateOutboundMessage(userId, messageId, { status: "failed", error: message });
    mapWaaError(error);
  }
  const now = new Date().toISOString();
  await updateConversation(userId, id, {
    status: "paused",
    aiEnabled: false,
    statusReason: "Réponse manuelle envoyée — IA en pause.",
    lastOutboundAt: now,
  });
  await cancelPendingJobs(userId, id);
  if (conversation.prospect_id !== null) {
    await updateProspectStatusIfCurrent(
      userId,
      Number(conversation.prospect_id),
      ["Nouveau", "À contacter"],
      "Contacté",
    );
  }
  return getWhatsAppConversation(userId, id);
}

/* ---------------------------------- Alertes -------------------------------- */

export async function acknowledgeWhatsAppAlert(
  userId: string,
  id: number,
): Promise<WhatsAppAlert> {
  const alert = await getAlert(userId, id);
  if (!alert) throw new WhatsAppServiceError("Alerte introuvable.", 404);
  const updated = await acknowledgeAlert(userId, id);
  if (!updated) throw new WhatsAppServiceError("Alerte introuvable.", 404);
  return updated;
}

/**
 * Crée une alerte lead chaud (visible immédiatement in-app) et planifie sa
 * notification optionnelle par WhatsApp et par e-mail au responsable.
 */
export async function queueOwnerAlert(
  userId: string,
  input: {
    conversationId: number;
    prospectId: number | null;
    reason: string;
    summary: string;
    message: string;
  },
): Promise<WhatsAppAlert> {
  const alert = await createAlert(userId, {
    conversationId: input.conversationId,
    prospectId: input.prospectId,
    reason: input.reason,
    summary: input.summary,
  });
  const jobId = await enqueueJob(userId, {
    conversationId: null,
    type: "owner_alert",
    dueAt: new Date(Date.now() + 500),
    payload: { alertId: alert.id, message: input.message },
  });
  await setAlertJob(userId, alert.id, jobId);
  return alert;
}
