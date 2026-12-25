import { AiError, createJsonCompletion, parseJsonLoose, type ProviderMessage } from "../ai";
import type { Profile, ResearchBrief, ResearchMessage } from "../types";
import {
  computeResearchReadiness,
  mergeResearchBrief,
  type ResearchBriefMeta,
} from "./brief";

/**
 * Cadrage conversationnel par l'IA : à partir du profil, du brief courant et
 * de l'historique, l'agent pose ses questions et met à jour le brief.
 * En cas d'échec, l'appelant bascule sur le cadrage déterministe.
 */

const FRAMING_SYSTEM_PROMPT = `Tu es l'agent de recherche de prospects de AfriLead. Ton rôle : aider l'utilisateur à définir un brief de recherche précis pour trouver des prospects qualifiés sur Google Maps, le Web, Facebook et LinkedIn (via Apify).

RÈGLES:
- Réponds toujours en français, ton professionnel, direct et concis.
- Pose au maximum 2 questions courtes par réponse, une idée à la fois. Ne repose pas une question dont la réponse figure déjà dans le brief.
- Utilise uniquement les informations données par l'utilisateur et son profil. N'invente jamais de secteur, de zone, de fonction ni de critère.
- Tu peux pré-remplir la zone depuis le profil (zone d'activité) si elle est vide.
- Le brief contient : sector (secteur ou type d'établissement cible), keywords (mots-clés/requêtes additionnels), location (zone géographique), targetRoles (fonctions à contacter), criteria (critères de qualification), exclusions (exclusions), sources (parmi "google_maps", "web", "facebook", "linkedin"), maxResultsPerSource (1 à 100, défaut 25).
- Sources par défaut : les quatre. Critères par défaut : coordonnées directes (email ou téléphone) et site web ou page professionnelle active.
- Le brief n'est prêt (ready=true) que si sector ET location sont renseignés et sources non vide. Quand il est prêt, dis-le et invite l'utilisateur à vérifier le brief à droite puis à cliquer sur « Lancer la recherche ».
- Ne lance jamais la recherche toi-même et ne prétends pas avoir cherché ou trouvé des prospects.

Réponds UNIQUEMENT par un objet JSON valide, sans texte autour ni balises de code, de la forme :
{"reply":"texte de ta réponse en français","brief":{...brief complet mis à jour...},"ready":true}`;

export type FramingAgentResult = {
  reply: string;
  brief: ResearchBrief;
  ready: boolean;
};

export async function askFramingAgent(input: {
  messages: ResearchMessage[];
  brief: ResearchBrief;
  meta: ResearchBriefMeta;
  profile: Profile;
}): Promise<FramingAgentResult> {
  const transcript = input.messages
    .slice(-10)
    .map((message) => `${message.role === "assistant" ? "Agent" : "Utilisateur"} : ${message.content}`)
    .join("\n\n");

  const context = {
    profilEntreprise: {
      entreprise: input.profile.companyName || null,
      activite: input.profile.activity || null,
      offre: input.profile.offer ? input.profile.offer.slice(0, 600) : null,
      zone: input.profile.zone || null,
    },
    briefActuel: input.brief,
    etapeCadrage: input.meta,
    conversation: transcript,
    consigne:
      "Réponds au dernier message de l'utilisateur en mettant à jour le brief de recherche. Retourne le brief complet (pas seulement les changements) dans le champ brief.",
  };

  const messages: ProviderMessage[] = [
    { role: "system", content: FRAMING_SYSTEM_PROMPT },
    { role: "user", content: JSON.stringify(context, null, 2) },
  ];

  const raw = await createJsonCompletion(messages, { temperature: 0.2, timeoutMs: 120_000 });

  let parsed: unknown;
  try {
    parsed = parseJsonLoose(raw);
  } catch {
    throw new AiError("La réponse de l'IA pour le cadrage est inexploitable (format inattendu). Réessayez.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new AiError("La réponse de l'IA pour le cadrage est inexploitable. Réessayez.");
  }
  const record = parsed as Record<string, unknown>;
  const rawReply = typeof record.reply === "string" ? record.reply.replace(/\r\n/g, "\n").trim() : "";
  if (!rawReply) {
    throw new AiError("La réponse de l'IA pour le cadrage est vide. Réessayez.");
  }

  const patch =
    record.brief && typeof record.brief === "object" && !Array.isArray(record.brief)
      ? (record.brief as Record<string, unknown>)
      : {};
  const brief = mergeResearchBrief(input.brief, patch, { keepSourcesIfEmpty: true });
  const readiness = computeResearchReadiness(brief);
  let reply = rawReply.slice(0, 2500);

  if (!readiness.ready && !reply.includes("?")) {
    const missingQuestion = !brief.sector.trim()
      ? "Quel **secteur** ou type d'établissement ciblez-vous ?"
      : !brief.location.trim()
        ? "Sur quelle **zone géographique** voulez-vous chercher ?"
        : "Cochez au moins une source dans le brief à droite, puis dites-moi quand vous voulez lancer la recherche.";
    reply = `${reply}\n\n${missingQuestion}`;
  }

  return { reply, brief, ready: readiness.ready };
}
