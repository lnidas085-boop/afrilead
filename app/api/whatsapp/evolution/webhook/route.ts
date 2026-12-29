import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";

// Le traitement en arrière-plan (IA + réponse Evolution) peut dépasser 10 s.
export const maxDuration = 60;
import { jsonError, serverError } from "@/lib/api";
import { getWhatsAppAccessContext } from "@/lib/whatsapp/access";
import {
  ensureEvolutionBehaviorSettings,
  evolutionConnectionFromWebhook,
  evolutionIncomingFromWebhook,
  getEvolutionWebhookSecret,
  markEvolutionMessageRead,
  parseEvolutionWebhookPayload,
} from "@/lib/whatsapp/evolution";
import {
  getWhatsAppSettingsRowByEvolutionInstance,
  settingsFromRow,
  updateWhatsAppSessionState,
} from "@/lib/whatsapp/repo";
import { processIncomingItem, runWhatsAppWorkerTickForUser } from "@/lib/whatsapp/worker";

function secretMatches(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const left = Buffer.from(provided, "utf8");
  const right = Buffer.from(expected, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export async function GET() {
  return Response.json({ ok: true, webhook: "evolution" });
}

export async function POST(request: Request) {
  try {
    const expected = getEvolutionWebhookSecret();
    if (!expected) {
      return jsonError("Webhook WhatsApp non configuré côté serveur.", 503);
    }
    const url = new URL(request.url);
    const provided =
      url.searchParams.get("secret") ?? request.headers.get("x-evolution-secret") ?? "";
    if (!secretMatches(provided, expected)) {
      return jsonError("Secret de webhook invalide.", 401);
    }

    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return jsonError("Corps de webhook invalide.");
    }

    const events = parseEvolutionWebhookPayload(payload);
    const affectedUsers = new Set<string>();
    let processed = 0;

    for (const event of events) {
      if (!event.instance) continue;
      const row = await getWhatsAppSettingsRowByEvolutionInstance(event.instance);
      if (!row) continue;
      const userId = row.user_id;

      const connection = evolutionConnectionFromWebhook(event);
      if (connection) {
        await updateWhatsAppSessionState(userId, "evolution", {
          state: connection.state,
          phone: connection.phone || undefined,
          error: connection.error,
        });
        if (connection.state === "CONNECTED") {
          await ensureEvolutionBehaviorSettings(event.instance).catch(() => undefined);
        }
        continue;
      }

      if (event.event !== "messages.upsert") continue;
      const ctx = await getWhatsAppAccessContext(userId, row.provider);
      // Agent WhatsApp temporairement réservé au compte administrateur : les
      // messages des autres comptes sont ignorés (données conservées).
      if (!ctx.isAdmin) continue;
      // Si l'admin a sélectionné WaaConnect, les événements Evolution sont ignorés
      // pour ne pas envoyer de réponses via le mauvais fournisseur.
      if (ctx.provider !== "evolution") continue;
      const incoming = evolutionIncomingFromWebhook(event);
      if (!incoming) continue;
      const settings = settingsFromRow(row, "evolution", ctx.isAdmin);
      await processIncomingItem(userId, settings, incoming);
      if (!incoming.fromMe) {
        // Marque le message comme lu (coche bleue) et fait apparaître l'agent comme actif.
        await markEvolutionMessageRead(event.instance, {
          remoteJid: incoming.chatId,
          id: incoming.eventId,
          fromMe: false,
        }).catch(() => undefined);
      }
      processed += 1;
      affectedUsers.add(userId);
    }

    if (affectedUsers.size > 0) {
      const users = Array.from(affectedUsers);
      after(async () => {
        // Laisse le temps au job de réponse (délai anti-double message) d'être dû.
        await new Promise((resolve) => setTimeout(resolve, 1800));
        for (const userId of users) {
          try {
            await runWhatsAppWorkerTickForUser(userId);
          } catch (error) {
            console.error(
              "[whatsapp] traitement post-webhook en erreur :",
              error instanceof Error ? error.message : error,
            );
          }
        }
      });
    }

    return Response.json({ ok: true, processed });
  } catch (error) {
    return serverError(error);
  }
}
