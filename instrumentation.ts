/**
 * Démarre le worker de l'agent WhatsApp quand le serveur Next.js démarre.
 * Le worker tourne uniquement côté Node et ne bloque pas l'arrêt du processus
 * (timers unref). Aucune clé n'est exposée au navigateur.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startWhatsAppWorker } = await import("./lib/whatsapp/worker");
  startWhatsAppWorker();
}
