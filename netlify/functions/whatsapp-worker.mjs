// Tâche planifiée Netlify : déclenche le traitement des jobs WhatsApp (Evolution API)
// toutes les minutes via l'endpoint protégé de l'application.
export default async () => {
  const baseUrl = (process.env.APP_URL || process.env.URL || "").trim().replace(/\/+$/, "");
  const secret = (process.env.WHATSAPP_CRON_SECRET || "").trim();
  if (!baseUrl || !secret) {
    console.error("[whatsapp-cron] APP_URL ou WHATSAPP_CRON_SECRET manquant.");
    return new Response(JSON.stringify({ ok: false, error: "configuration manquante" }), {
      status: 503,
      headers: { "content-type": "application/json" },
    });
  }
  try {
    const response = await fetch(`${baseUrl}/api/whatsapp/worker/cron`, {
      method: "POST",
      headers: { "x-cron-secret": secret },
    });
    const body = await response.text();
    if (!response.ok) {
      console.error("[whatsapp-cron] échec", response.status, body.slice(0, 300));
    }
    return new Response(JSON.stringify({ ok: response.ok, status: response.status }), {
      status: response.ok ? 200 : 502,
      headers: { "content-type": "application/json" },
    });
  } catch (error) {
    console.error(
      "[whatsapp-cron] erreur réseau",
      error instanceof Error ? error.message : String(error),
    );
    return new Response(JSON.stringify({ ok: false, error: "réseau" }), {
      status: 502,
      headers: { "content-type": "application/json" },
    });
  }
};

export const config = {
  schedule: "* * * * *",
};
