import { z } from "zod";
import { generateDemoDraft, type GeneratedContent } from "./demo";
import { buildSystemPrompt, buildUserPrompt } from "./prompt";
import type { AiBackend, AiStatusPublic, Draft, Instructions, Profile, Prospect } from "./types";

export type { AiBackend };
export type PublicAiStatus = AiStatusPublic;

export class AiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiError";
  }
}

type ProviderConfig = {
  provider: "freemodel" | "arena";
  label: string;
  apiKey: string;
  baseUrl: string;
  model: string;
};

function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function freemodelConfig(): ProviderConfig | null {
  const apiKey = (process.env.FREEMODEL_API_KEY ?? "").trim();
  if (!apiKey) return null;
  return {
    provider: "freemodel",
    label: "FreeModel",
    apiKey,
    baseUrl: trimSlash((process.env.FREEMODEL_BASE_URL ?? "").trim() || "https://freemodel.in/v1"),
    model: (process.env.FREEMODEL_MODEL ?? "").trim() || "deepseek-v4.1-flash-1017",
  };
}

function arenaConfig(): ProviderConfig | null {
  const apiKey = (process.env.ARENA_API_KEY ?? "").trim();
  if (!apiKey) return null;
  return {
    provider: "arena",
    label: "Arena",
    apiKey,
    baseUrl: trimSlash((process.env.ARENA_BASE_URL ?? "").trim() || "https://api.arena.ai/v1"),
    model: (process.env.ARENA_MODEL ?? "").trim() || "deepseek-v4p1-flash-1214",
  };
}

/**
 * Ordre des fournisseurs IA configurés côté serveur.
 * Arena est le fournisseur principal, FreeModel le secours automatique.
 * `AI_PROVIDER=freemodel` inverse l'ordre (FreeModel en premier).
 */
function providerChain(): ProviderConfig[] {
  const free = freemodelConfig();
  const arena = arenaConfig();
  const forced = (process.env.AI_PROVIDER ?? "").trim().toLowerCase();
  if (forced === "freemodel") return [free, arena].filter((item): item is ProviderConfig => item !== null);
  return [arena, free].filter((item): item is ProviderConfig => item !== null);
}

/**
 * Détermine le fournisseur d'IA actif :
 * - AI_PROVIDER=demo → mode démo forcé (aucun appel IA) ;
 * - clé Arena présente → Arena (avec FreeModel en secours si configuré) ;
 * - sinon clé FreeModel → FreeModel ;
 * - sinon mode démo.
 */
export function getAiBackend(): AiBackend {
  const provider = (process.env.AI_PROVIDER ?? "").trim().toLowerCase();
  if (provider === "demo" || provider === "none" || provider === "off") return "demo";
  const chain = providerChain();
  return chain.length > 0 ? chain[0].provider : "demo";
}

/** Informations publiques sur la configuration IA (jamais de clé). */
export async function getPublicAiStatus(): Promise<PublicAiStatus> {
  const backend = getAiBackend();
  if (backend === "demo") {
    return { configured: false, model: "Mode démo", provider: "demo" };
  }
  const chain = providerChain();
  const primary = chain[0];
  return { configured: true, model: primary.model, provider: primary.provider };
}

const aiResponseSchema = z.object({
  objet: z.string().trim().min(1),
  email: z.string().trim().min(1),
  whatsapp: z.string().trim().min(1),
});

export function parseJsonLoose(raw: string): unknown {
  let text = raw.trim();
  // Retire d'éventuelles balises de code ```json ... ```
  const fenced = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) text = fenced[1].trim();
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(text.slice(start, end + 1));
    }
    throw new Error("JSON invalide");
  }
}

function sanitizeProviderMessage(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 220);
}

export type ProviderMessage = { role: "system" | "user" | "assistant"; content: string };

async function callProvider(
  config: ProviderConfig,
  messages: ProviderMessage[],
  useJsonFormat: boolean,
  options: { temperature?: number; timeoutMs?: number } = {},
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? 60_000;
  const body: Record<string, unknown> = {
    model: config.model,
    messages,
    temperature: options.temperature ?? 0.4,
  };
  if (useJsonFormat) body.response_format = { type: "json_object" };

  try {
    return await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (error) {
    const name = (error as { name?: string })?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      throw new AiError(
        `${config.label} n'a pas répondu à temps (${Math.round(timeoutMs / 1000)} secondes).`,
      );
    }
    throw new AiError(`Impossible de joindre ${config.label}. Réessayez dans quelques instants.`);
  }
}

async function readProviderError(response: Response, config: ProviderConfig): Promise<string> {
  let providerText = "";
  try {
    const data = (await response.json()) as { error?: { message?: string } | string; message?: string };
    if (typeof data.error === "string") providerText = data.error;
    else if (data.error && typeof data.error.message === "string") providerText = data.error.message;
    else if (typeof data.message === "string") providerText = data.message;
  } catch {
    try {
      providerText = await response.text();
    } catch {
      providerText = "";
    }
  }
  return httpErrorMessage(response.status, providerText, config);
}

function httpErrorMessage(status: number, providerText: string, config: ProviderConfig): string {
  if (status === 401 || status === 403) {
    return `${config.label} a refusé la clé API. Vérifiez la clé configurée côté serveur.`;
  }
  if (status === 404) {
    return `${config.label} : modèle ou adresse de l'API introuvable (${config.model}).`;
  }
  if (status === 429) {
    return `${config.label} limite temporairement les requêtes (quota atteint ou trop de demandes).`;
  }
  if (status >= 500) {
    return `${config.label} rencontre une erreur temporaire.`;
  }
  const detail = sanitizeProviderMessage(providerText);
  return `${config.label} a refusé la requête (HTTP ${status})${detail ? " : " + detail : "."}`;
}

function extractChoiceContent(payload: unknown): string {
  const content = (payload as { choices?: { message?: { content?: unknown } }[] })?.choices?.[0]?.message
    ?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new AiError("Le fournisseur d'IA a renvoyé une réponse vide. Réessayez.");
  }
  return content;
}

/**
 * Envoie une requête au fournisseur principal puis, en cas d'échec, au fournisseur
 * de secours (Arena) s'il est configuré. Retourne le texte de la réponse.
 */
async function completeWithFallback(
  messages: ProviderMessage[],
  useJsonFormat: boolean,
  options: { temperature?: number; timeoutMs?: number } = {},
): Promise<string> {
  const chain = providerChain();
  if (chain.length === 0) {
    throw new AiError(
      "Aucun fournisseur d'IA n'est configuré : ajoutez FREEMODEL_API_KEY ou ARENA_API_KEY côté serveur.",
    );
  }
  let lastError: AiError | null = null;
  for (let index = 0; index < chain.length; index += 1) {
    const config = chain[index];
    try {
      let response = await callProvider(config, messages, useJsonFormat, options);
      if (response.status === 400 && useJsonFormat) {
        // Certains fournisseurs compatibles n'acceptent pas response_format : on réessaie sans.
        response = await callProvider(config, messages, false, options);
      }
      if (!response.ok) {
        throw new AiError(await readProviderError(response, config));
      }
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new AiError("La réponse du fournisseur d'IA est illisible. Réessayez.");
      }
      return extractChoiceContent(payload);
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      lastError = error;
      if (index < chain.length - 1) {
        console.warn(`[ai] ${config.label} indisponible, bascule vers ${chain[index + 1].label} : ${error.message}`);
      }
    }
  }
  throw lastError ?? new AiError("Aucun fournisseur d'IA n'est configuré.");
}

/** Ancien domaine public : ne doit jamais réapparaître dans un brouillon. */
const LEGACY_APP_LINK = /(?:https?:\/\/)?(?:www\.)?afrilead\.netlify\.app(?:\/[^\s)]*)?/gi;

function draftOfficialSite(profile: Profile): string {
  const raw = (profile.website || process.env.APP_URL || "https://afrilead-ten.vercel.app").trim();
  const noTrailing = raw.replace(/\/+$/, "");
  return /^https?:\/\//i.test(noTrailing) ? noTrailing : `https://${noTrailing}`;
}

/**
 * Garde-fou des brouillons : le premier message WhatsApp ne contient aucun lien,
 * et l'ancien lien Netlify est remplacé par le site officiel dans l'email.
 */
function sanitizeDraft(content: GeneratedContent, profile: Profile): GeneratedContent {
  const site = draftOfficialSite(profile);
  const emailBody = content.emailBody.replace(LEGACY_APP_LINK, site);
  const whatsappMessage = content.whatsappMessage
    .replace(/(?:https?:\/\/|www\.)[^\s)]+/gi, "")
    .replace(LEGACY_APP_LINK, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+([,.])/g, "$1")
    .replace(/\s*([?!;])/g, " $1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { ...content, emailBody, whatsappMessage };
}

export async function generateDraft(
  prospect: Prospect,
  profile: Profile,
  instructions: Instructions,
  customInstructions = "",
): Promise<GeneratedContent & { generatedBy: Draft["generatedBy"] }> {
  const backend = getAiBackend();

  if (backend === "demo") {
    return {
      ...sanitizeDraft(generateDemoDraft(profile, instructions, prospect), profile),
      generatedBy: "demo",
    };
  }

  const messages: ProviderMessage[] = [
    { role: "system", content: buildSystemPrompt(instructions) },
    { role: "user", content: buildUserPrompt(profile, instructions, prospect, customInstructions) },
  ];

  const content = await completeWithFallback(messages, true, { timeoutMs: 120_000 });

  let parsed: unknown;
  try {
    parsed = parseJsonLoose(content);
  } catch {
    throw new AiError("La réponse de l'IA n'est pas exploitable (format inattendu). Relancez la génération.");
  }

  const record = (parsed ?? {}) as Record<string, unknown>;
  const candidate = {
    objet: record.objet ?? record.subject ?? record.object,
    email: record.email ?? record.corps ?? record.body,
    whatsapp: record.whatsapp ?? record.whatsapp_message ?? record.message_whatsapp,
  };
  const validated = aiResponseSchema.safeParse(candidate);
  if (!validated.success) {
    throw new AiError("La réponse de l'IA est incomplète (objet, email ou message WhatsApp manquant). Relancez la génération.");
  }

  const sanitized = sanitizeDraft(
    {
      subject: validated.data.objet.slice(0, 300),
      emailBody: validated.data.email.slice(0, 20000),
      whatsappMessage: validated.data.whatsapp.slice(0, 4000),
    },
    profile,
  );

  return {
    subject: sanitized.subject,
    emailBody: sanitized.emailBody,
    whatsappMessage: sanitized.whatsappMessage,
    generatedBy: "ia",
  };
}

/**
 * Demande une réponse JSON au fournisseur d'IA actif (FreeModel puis Arena en secours).
 * Retourne le texte brut de la réponse ; lève `AiError` en cas d'échec.
 */
export async function createJsonCompletion(
  messages: ProviderMessage[],
  options: { temperature?: number; timeoutMs?: number } = {},
): Promise<string> {
  if (getAiBackend() === "demo") throw new AiError("Aucun fournisseur d'IA n'est configuré.");
  return completeWithFallback(messages, true, {
    temperature: options.temperature ?? 0.2,
    timeoutMs: options.timeoutMs ?? 90_000,
  });
}

/**
 * Réponse texte libre du fournisseur d'IA (utilisée par l'assistant conversationnel).
 * Lève `AiError` avec un message en français en cas d'échec.
 */
export async function createChatCompletion(
  messages: ProviderMessage[],
  options: { temperature?: number; timeoutMs?: number } = {},
): Promise<string> {
  if (getAiBackend() === "demo") throw new AiError("Aucun fournisseur d'IA n'est configuré.");
  const content = await completeWithFallback(messages, false, {
    temperature: options.temperature ?? 0.5,
    timeoutMs: options.timeoutMs ?? 75_000,
  });
  return content.trim();
}
