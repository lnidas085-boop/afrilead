// Test local de bout en bout : inscription, session, isolation des données, APIs principales.
// Usage : node scripts/test-api.mjs  (serveur dev lancé sur http://localhost:3100)
// Le compte de test et toutes ses données sont supprimés à la fin (via DATABASE_URL).

import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";

const BASE = process.env.TEST_BASE_URL || "http://localhost:3100";
let testUserId = null;
const suffix = Date.now();
const email = `test-afrilead-${suffix}@example.com`;
const password = "TestPass123!";
const name = "Test Utilisateur";

let cookies = new Map();
let failures = 0;

function cookieHeader() {
  return Array.from(cookies.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

function storeCookies(res) {
  const setCookies = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  for (const raw of setCookies) {
    const [pair] = raw.split(";");
    const idx = pair.indexOf("=");
    if (idx > 0) {
      cookies.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    }
  }
}

async function request(path, { method = "GET", body, auth = true } = {}) {
  const headers = { Origin: BASE };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth && cookies.size > 0) headers.Cookie = cookieHeader();
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  storeCookies(res);
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json, text };
}

function check(label, condition, detail = "") {
  if (condition) {
    console.log(`OK   ${label}`);
  } else {
    failures += 1;
    console.log(`FAIL ${label}${detail ? " — " + detail : ""}`);
  }
}

const created = { prospectId: null, threadId: null, runId: null };

async function main() {
  // 1. Non authentifié : les API doivent refuser.
  const anon = await request("/api/prospects", { auth: false });
  check("API sans session refusée (401 ou redirection)", [401, 307, 302, 303].includes(anon.status), String(anon.status));

  // 2. Inscription.
  const signup = await request("/api/auth/sign-up/email", {
    method: "POST",
    auth: false,
    body: { email, name, password },
  });
  check("Inscription e-mail réussie", signup.status === 200 || signup.status === 201, `${signup.status} ${signup.text.slice(0, 200)}`);

  const session = await request("/api/auth/get-session");
  testUserId = session.json?.user?.id ?? null;
  check("Session active après inscription", session.status === 200 && session.json?.user?.email === email, session.text.slice(0, 200));

  // 3. Isolation : un nouveau compte ne voit aucun prospect de l'admin.
  const list0 = await request("/api/prospects");
  check("Nouveau compte : liste de prospects vide", list0.status === 200 && Array.isArray(list0.json) && list0.json.length === 0, JSON.stringify(list0.json)?.slice(0, 200));

  const profile0 = await request("/api/profile");
  check("Profil par défaut créé à la demande", profile0.status === 200 && profile0.json?.companyName === "", profile0.text.slice(0, 200));

  const instructions0 = await request("/api/instructions");
  check("Instructions par défaut créées à la demande", instructions0.status === 200 && typeof instructions0.json?.content === "string", instructions0.text.slice(0, 200));

  const waStatus = await request("/api/whatsapp/status");
  check("WhatsApp bloqué pendant l'essai gratuit (403 feature_locked)", waStatus.status === 403 && waStatus.json?.code === "feature_locked", waStatus.text.slice(0, 200));

  // 4. Profil + instructions.
  const profilePut = await request("/api/profile", {
    method: "PUT",
    body: {
      companyName: "Test SARL",
      activity: "Nettoyage",
      offer: "Nettoyage bureaux",
      valueProps: "Rapidité",
      zone: "Douala",
      tone: "Professionnel",
      website: "",
      email: "contact@test.example",
      phone: "+237600000000",
      signature: "Test SARL",
      countryCode: "237",
    },
  });
  check("Enregistrement du profil", profilePut.status === 200 && profilePut.json?.companyName === "Test SARL", profilePut.text.slice(0, 200));

  const instructionsPut = await request("/api/instructions", {
    method: "PUT",
    body: { content: "Ton direct", emailLength: "court", whatsappLength: "court", includeSignature: true, language: "Français" },
  });
  check("Enregistrement des instructions", instructionsPut.status === 200 && instructionsPut.json?.content === "Ton direct", instructionsPut.text.slice(0, 200));

  // 5. Prospects : création, lecture, modification, brouillon.
  const createProspect = await request("/api/prospects", {
    method: "POST",
    body: {
      name: "Client Test",
      sector: "Hôtellerie",
      city: "Douala",
      email: `client-${suffix}@example.com`,
      phone: "+237611111111",
      source: "Test",
      rating: 4,
      status: "Nouveau",
    },
  });
  check("Création d'un prospect", createProspect.status === 201 && createProspect.json?.id > 0, createProspect.text.slice(0, 200));
  created.prospectId = createProspect.json?.id ?? null;

  const list1 = await request("/api/prospects");
  check("Le prospect apparaît dans la liste", list1.status === 200 && list1.json?.length === 1, JSON.stringify(list1.json)?.slice(0, 200));

  if (created.prospectId) {
    const draftPut = await request(`/api/prospects/${created.prospectId}/draft`, {
      method: "PUT",
      body: { subject: "Objet test", emailBody: "Corps test", whatsappMessage: "Message test" },
    });
    check("Enregistrement d'un brouillon", draftPut.status === 200 && draftPut.json?.subject === "Objet test", draftPut.text.slice(0, 200));

    const generated = await request(`/api/prospects/${created.prospectId}/generate`, { method: "POST" });
    check("Génération de brouillon (mode démo sans clés IA)", generated.status === 200 && generated.json?.draft?.subject, generated.text.slice(0, 250));

    const fetchOne = await request(`/api/prospects/${created.prospectId}`);
    check("Lecture fiche prospect + brouillon", fetchOne.status === 200 && fetchOne.json?.prospect?.id === created.prospectId, fetchOne.text.slice(0, 200));
  }

  // 6. Assistant : discussion + message (réponse mode démo).
  const thread = await request("/api/chat", { method: "POST", body: { title: "Test" } });
  check("Création d'une discussion", thread.status === 201 && thread.json?.thread?.id > 0, thread.text.slice(0, 200));
  created.threadId = thread.json?.thread?.id ?? null;

  if (created.threadId) {
    const msg = await request(`/api/chat/${created.threadId}/messages`, {
      method: "POST",
      body: { content: "Combien de prospects ai-je ?" },
    });
    check("Réponse de l'assistant (mode démo)", msg.status === 200 && msg.json?.assistantMessage?.content, `${msg.status} ${msg.text.slice(0, 250)}`);
  }

  // 7. Recherche : création, liste, bref, message (sans Apify le lancement reste bloqué proprement).
  const run = await request("/api/research/runs", { method: "POST" });
  check("Création d'une recherche", run.status === 201 && run.json?.run?.id > 0, run.text.slice(0, 200));
  created.runId = run.json?.run?.id ?? null;
  if (created.runId) {
    const runs = await request("/api/research/runs");
    check("Liste des recherches", runs.status === 200 && Array.isArray(runs.json?.runs) && runs.json.runs.length === 1, runs.text.slice(0, 200));
    const detail = await request(`/api/research/runs/${created.runId}`);
    check("Détail d'une recherche (messages + brief)", detail.status === 200 && detail.json?.run?.messages?.length >= 1, detail.text.slice(0, 200));
    const brief = await request(`/api/research/runs/${created.runId}/brief`, {
      method: "PUT",
      body: { sector: "Nettoyage", location: "Douala", targetRoles: ["Directeur"] },
    });
    check("Mise à jour du brief", brief.status === 200 && brief.json?.run?.brief?.sector === "Nettoyage", brief.text.slice(0, 200));
  }

  // 8. Statut IA.
  const aiStatus = await request("/api/ai-status");
  check("Statut IA accessible (mode démo sans clés)", aiStatus.status === 200 && typeof aiStatus.json?.provider === "string", aiStatus.text.slice(0, 200));
  const aiModels = await request("/api/ai/models");
  check("Route modèles accessible", aiModels.status === 200 && Array.isArray(aiModels.json?.groups), aiModels.text.slice(0, 200));

  // 9. Nettoyage via API pour ce compte de test.
  if (created.prospectId) await request(`/api/prospects/${created.prospectId}`, { method: "DELETE" });
  if (created.threadId) await request(`/api/chat/${created.threadId}`, { method: "DELETE" });
  if (created.runId) await request(`/api/research/runs/${created.runId}`, { method: "DELETE" });

  // 10. Déconnexion.
  const signout = await request("/api/auth/sign-out", { method: "POST", body: {} });
  check("Déconnexion", signout.status === 200, `${signout.status}`);
}

main()
  .catch((error) => {
    failures += 1;
    console.error("ERREUR", error);
  })
  .finally(async () => {
    if (testUserId) {
      try {
        const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
        const match = env.match(/^DATABASE_URL\s*=\s*"?([^"\r\n]+)"?/m);
        if (!match) throw new Error("DATABASE_URL introuvable dans .env.local");
        const sql = neon(match[1]);
        const tables = [
          "drafts", "prospects", "chat_messages", "chat_threads", "research_messages",
          "research_candidates", "research_sources", "research_runs", "whatsapp_messages",
          "whatsapp_jobs", "whatsapp_appointments", "whatsapp_alerts", "whatsapp_conversations",
          "whatsapp_settings", "profile", "instructions", "app_settings",
          "subscriptions", "usage_counters", "billing_intents",
        ];
        for (const table of tables) {
          await sql.query(`DELETE FROM ${table} WHERE user_id = $1`, [testUserId]);
        }
        await sql.query("DELETE FROM app_users WHERE id = $1", [testUserId]);
        await sql.query('DELETE FROM neon_auth."session" WHERE "userId" = $1', [testUserId]);
        await sql.query('DELETE FROM neon_auth.account WHERE "userId" = $1', [testUserId]);
        await sql.query('DELETE FROM neon_auth.member WHERE "userId" = $1', [testUserId]);
        await sql.query('DELETE FROM neon_auth."user" WHERE id = $1', [testUserId]);
        console.log("Compte de test supprimé.");
      } catch (error) {
        console.error("Nettoyage du compte de test impossible :", error instanceof Error ? error.message : error);
        console.log(`TEST_USER_EMAIL=${email}`);
      }
    }
    console.log(failures === 0 ? "RESULTAT=OK" : `RESULTAT=FAIL (${failures})`);
    process.exit(failures === 0 ? 0 : 1);
  });
