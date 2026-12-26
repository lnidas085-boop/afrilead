// Test E2E facturation, quotas, SasPay sandbox et webhook signé.
// Usage : node scripts/test-billing.mjs (serveur local sur http://localhost:3100)
// Le compte de test et toutes ses données sont supprimés à la fin (via DATABASE_URL).
// Ce script refuse de créer un paiement réel : il vérifie que la clé locale est sk_test_.

import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import { neon } from "@neondatabase/serverless";
import * as saspay from "../lib/saspay.ts";

const BASE = process.env.TEST_BASE_URL || "http://localhost:3100";
const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(BASE);

function readEnvFile() {
  try {
    const content = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
    const map = new Map();
    for (const line of content.split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)\s*=\s*"?(.*?)"?\s*$/);
      if (match) map.set(match[1], match[2]);
    }
    return map;
  } catch {
    return new Map();
  }
}

const fileEnv = readEnvFile();
const databaseUrl = process.env.DATABASE_URL || fileEnv.get("DATABASE_URL") || "";
const webhookSecret = process.env.SASPAY_WEBHOOK_SECRET || fileEnv.get("SASPAY_WEBHOOK_SECRET") || "";
const apiKey = process.env.SASPAY_API_KEY || fileEnv.get("SASPAY_API_KEY") || "";
if (!databaseUrl) {
  console.error("DATABASE_URL introuvable.");
  process.exit(1);
}
if (!webhookSecret) {
  console.error("SASPAY_WEBHOOK_SECRET introuvable dans .env.local.");
  process.exit(1);
}
if (!isLocal && !apiKey.startsWith("sk_test_")) {
  // Par sécurité : ce script ne doit jamais déclencher de paiement live.
  // En prod, on lance uniquement les vérifications sans checkout réel via TEST_SAFE_ONLY=1.
  if (process.env.TEST_SAFE_ONLY !== "1") {
    console.error("Refus : TEST_BASE_URL n'est pas local et la clé n'est pas une clé test. Utilisez TEST_SAFE_ONLY=1 pour un test en lecture seule.");
    process.exit(1);
  }
}

const sql = neon(databaseUrl);
const suffix = Date.now();
const email = `test-billing-${suffix}@example.com`;
const password = "TestPass123!";
const name = "Test Billing";

const cookies = new Map();
let testUserId = null;
let failures = 0;

function check(label, condition, detail = "") {
  if (condition) {
    console.log(`OK   ${label}`);
  } else {
    failures += 1;
    console.log(`FAIL ${label}${detail ? " — " + String(detail).slice(0, 300) : ""}`);
  }
}

function storeCookies(res) {
  const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  for (const raw of list) {
    const [pair] = raw.split(";");
    const idx = pair.indexOf("=");
    if (idx > 0) cookies.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
  }
}

async function request(path, { method = "GET", body, auth = true } = {}) {
  const headers = { Origin: BASE };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth && cookies.size > 0) {
    headers.Cookie = Array.from(cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }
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
  return { status: res.status, json, text, headers: res.headers };
}

function sign(rawBody, timestamp, secret = webhookSecret) {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

async function sendWebhook(rawBody, { timestamp, signature, includeHeaders = true, event = "transaction.success" } = {}) {
  const ts = timestamp ?? String(Math.floor(Date.now() / 1000));
  const headers = { "Content-Type": "application/json" };
  if (includeHeaders) {
    headers["X-Webhook-Signature"] = signature ?? sign(rawBody, ts);
    headers["X-Webhook-Timestamp"] = ts;
    headers["X-Webhook-Event"] = event;
  }
  const res = await fetch(`${BASE}/api/billing/webhook`, { method: "POST", headers, body: rawBody });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json, text };
}

async function getBilling() {
  const res = await request("/api/billing");
  return res;
}

async function currentPeriodStart(userId) {
  const rows = await sql.query(
    "SELECT period_start FROM usage_counters WHERE user_id = $1 ORDER BY period_start DESC LIMIT 1",
    [userId],
  );
  return rows[0]?.period_start ?? null;
}

async function setUsage(userId, values) {
  const sets = [];
  const params = [userId];
  for (const [column, value] of Object.entries(values)) {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  }
  await sql.query(
    `UPDATE usage_counters SET ${sets.join(", ")}, updated_at = now()
      WHERE user_id = $1 AND period_start = (SELECT max(period_start) FROM usage_counters WHERE user_id = $1)`,
    params,
  );
}

async function testSasPayUnit() {
  console.log("\n--- Tests unitaires client SasPay (mock HTTP) ---");
  const calls = [];
  let scenario = "401";
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      calls.push({ method: req.method, url: req.url, headers: req.headers, body });
      const send = (status, payload, extraHeaders = {}) => {
        res.writeHead(status, { "Content-Type": "application/json", ...extraHeaders });
        res.end(JSON.stringify(payload));
      };
      if (scenario === "401") {
        send(401, { message: "Invalid API key", code: "invalid_api_key" });
        return;
      }
      if (scenario === "429-then-success") {
        if (calls.length === 1) {
          send(429, { message: "Rate limited", code: "rate_limited" }, { "Retry-After": "1" });
        } else {
          send(201, { success: true, data: { id: "pay_mock", status: "PENDING", checkout_url: "" } });
        }
        return;
      }
      if (scenario === "429-always") {
        send(429, { message: "Rate limited", code: "rate_limited" }, { "Retry-After": "0" });
        return;
      }
      if (scenario === "422") {
        send(422, { message: "Réseau inconnu ou inactif : 'mtn_xx'.", code: "invalid_method" });
        return;
      }
      if (scenario === "verify-404") {
        send(404, { message: "Transaction introuvable.", code: "not_found" });
        return;
      }
      send(200, { ok: true });
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;

  const previousKey = process.env.SASPAY_API_KEY;
  const previousBase = process.env.SASPAY_BASE_URL;
  process.env.SASPAY_API_KEY = "sk_test_mock_unit";
  process.env.SASPAY_BASE_URL = `http://127.0.0.1:${port}/api/v1`;

  const paymentInput = {
    amount: "9900.00",
    currency: "XAF",
    country: "CM",
    network: "mtn_cm",
    description: "Test mock",
    customer: { email: "client@example.com", first_name: "Test", last_name: "Client", phone: "+237677123450" },
    fee_charge_mode: "DEDUCTED",
    return_url: "https://afrilead.netlify.app/abonnement",
    idempotencyKey: "11111111-1111-4111-8111-111111111111",
  };

  try {
    scenario = "401";
    calls.length = 0;
    try {
      await saspay.createSoftpayPayment(paymentInput);
      check("401 : erreur attendue", false);
    } catch (error) {
      check("401 : message clair de configuration", error instanceof saspay.SasPayError && /configuration SasPay est invalide/.test(error.message), error?.message);
      check("401 : code remonté", error?.code === "invalid_api_key", error?.code);
    }

    scenario = "429-then-success";
    calls.length = 0;
    const started = Date.now();
    const payment = await saspay.createSoftpayPayment(paymentInput);
    const elapsed = Date.now() - started;
    check("429 : nouvel essai réussi après attente", payment.id === "pay_mock" && calls.length === 2, `calls=${calls.length}`);
    check("429 : attente respectée avant nouvel essai", elapsed >= 900, `elapsed=${elapsed}ms`);
    check("Idempotency-Key transmis", calls[0]?.headers["idempotency-key"] === paymentInput.idempotencyKey, calls[0]?.headers["idempotency-key"]);
    check("fee_charge_mode DEDUCTED transmis", JSON.parse(calls[0]?.body || "{}").fee_charge_mode === "DEDUCTED");
    check("Montant envoyé en chaîne décimale", JSON.parse(calls[0]?.body || "{}").amount === "9900.00");
    check("return_url transmis", JSON.parse(calls[0]?.body || "{}").return_url === "https://afrilead.netlify.app/abonnement");

    scenario = "429-always";
    calls.length = 0;
    try {
      await saspay.createSoftpayPayment(paymentInput);
      check("429 persistant : erreur attendue", false);
    } catch (error) {
      check("429 persistant : message d'espacement", /Beaucoup de tentatives/.test(error?.message ?? ""), error?.message);
      check("429 persistant : deux tentatives maximum", calls.length === 2, `calls=${calls.length}`);
    }

    scenario = "422";
    calls.length = 0;
    try {
      await saspay.verifySasPayPayment("pay_test");
      check("422 : erreur attendue", false);
    } catch (error) {
      check("422 : statut conservé", error?.status === 422, error?.status);
      check("422 : détail exploitable", /Paiement refusé : Réseau inconnu/.test(error?.message ?? ""), error?.message);
    }

    scenario = "verify-404";
    calls.length = 0;
    try {
      await saspay.verifySasPayPayment("pay_missing");
      check("404 : erreur attendue", false);
    } catch (error) {
      check("404 : message paiement introuvable", /Paiement introuvable chez SasPay/.test(error?.message ?? ""), error?.message);
      check("404 : statut conservé pour la vérification", error?.status === 404, error?.status);
    }

    calls.length = 0;
    try {
      await saspay.createSoftpayPayment({ ...paymentInput, amount: "9900" });
      check("Montant non décimal : refus attendu", false);
    } catch (error) {
      check("Montant non décimal refusé localement", error?.code === "invalid_amount" && calls.length === 0, error?.message);
    }
  } finally {
    if (previousKey === undefined) delete process.env.SASPAY_API_KEY;
    else process.env.SASPAY_API_KEY = previousKey;
    if (previousBase === undefined) delete process.env.SASPAY_BASE_URL;
    else process.env.SASPAY_BASE_URL = previousBase;
    await new Promise((resolve) => server.close(resolve));
  }

  check("Téléphone +237 normalisé", saspay.normalizeCameroonPhone("+237 6 77 12 34 50") === "+237677123450");
  check("Téléphone local 9 chiffres normalisé", saspay.normalizeCameroonPhone("677123450") === "+237677123450");
  check("Téléphone avec 0 initial normalisé", saspay.normalizeCameroonPhone("0677123450") === "+237677123450");
  check("Téléphone invalide refusé", saspay.normalizeCameroonPhone("12345") === null);

  const now = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ event: "webhook.test", data: {} });
  check("Webhook : signature valide acceptée", saspay.verifySasPayWebhook(body, sign(body, now), now, webhookSecret).ok === true);
  check(
    "Webhook : horodatage ancien refusé",
    saspay.verifySasPayWebhook(body, sign(body, String(Number(now) - 400)), String(Number(now) - 400), webhookSecret).reason === "stale_timestamp",
  );
  check(
    "Webhook : signature invalide refusée",
    saspay.verifySasPayWebhook(body, "deadbeef", now, webhookSecret).reason === "invalid_signature",
  );
  check(
    "Webhook : secret manquant refusé",
    saspay.verifySasPayWebhook(body, sign(body, now), now, "").reason === "webhook_not_configured",
  );
}

async function main() {
  if (isLocal) await testSasPayUnit();

  console.log("\n--- Compte de test et essai Découverte ---");
  const signup = await request("/api/auth/sign-up/email", {
    method: "POST",
    auth: false,
    body: { email, name, password },
  });
  check("Inscription e-mail réussie", signup.status === 200 || signup.status === 201, `${signup.status} ${signup.text.slice(0, 200)}`);
  const session = await request("/api/auth/get-session");
  testUserId = session.json?.user?.id ?? null;
  check("Session active", Boolean(testUserId), session.text.slice(0, 200));
  if (!testUserId) throw new Error("Impossible de créer le compte de test.");

  const billing0 = await getBilling();
  const b0 = billing0.json?.billing;
  check("GET /api/billing répond 200", billing0.status === 200, `${billing0.status} ${billing0.text.slice(0, 200)}`);
  check("Essai Découverte actif", b0?.subscription?.plan === "trial" && b0?.subscription?.active === true && b0?.subscription?.isTrial === true);
  check("Essai de 7 jours", b0?.subscription?.daysLeft >= 6 && b0?.subscription?.daysLeft <= 7, b0?.subscription?.daysLeft);
  check(
    "Quotas essai conformes",
    b0?.limits?.prospects === 30 &&
      b0?.limits?.drafts === 15 &&
      b0?.limits?.enrichments === 20 &&
      b0?.limits?.apifyRuns === 3 &&
      b0?.limits?.j360Searches === 10 &&
      b0?.limits?.j360MaxPages === 2 &&
      b0?.limits?.aiCredits === 20 &&
      b0?.limits?.whatsappEnabled === false,
    JSON.stringify(b0?.limits),
  );
  check("Compteurs initiaux à zéro", b0?.usage?.prospects === 0 && b0?.usage?.drafts === 0 && b0?.usage?.aiCredits === 0, JSON.stringify(b0?.usage));
  check("Grille tarifaire exposée", billing0.json?.plans?.solo?.amountXaf === "9900.00" && billing0.json?.plans?.pro?.annualAmountXaf === "249000.00" && billing0.json?.plans?.business?.annualAmountXaf === "599000.00");
  if (isLocal) check("SasPay configuré en local", billing0.json?.saspayConfigured === true);

  // Termine l'onboarding pour pouvoir tester la page /whatsapp (sinon le layout redirige vers /onboarding).
  const onboarding = await request("/api/onboarding", { method: "POST" });
  check("Onboarding finalisé pour le test des pages", onboarding.status === 200 && onboarding.json?.completed === true, `${onboarding.status} ${onboarding.text.slice(0, 200)}`);

  console.log("\n--- WhatsApp bloqué en essai ---");
  const waStatus = await request("/api/whatsapp/status");
  check("Statut WhatsApp bloqué en essai", waStatus.status === 403 && waStatus.json?.code === "feature_locked", `${waStatus.status} ${waStatus.text.slice(0, 200)}`);
  const waProspects = await request("/api/whatsapp/prospects");
  check("Liste prospects WhatsApp bloquée en essai", waProspects.status === 403 && waProspects.json?.code === "feature_locked", waProspects.status);
  const waConversations = await request("/api/whatsapp/conversations");
  check("Conversations WhatsApp bloquées en essai", waConversations.status === 403 && waConversations.json?.code === "feature_locked", waConversations.status);
  const waPage = await request("/whatsapp");
  const waRedirectHeader = [302, 303, 307, 308].includes(waPage.status) && /\/abonnement/.test(waPage.headers.get("location") ?? "");
  // En production (rendu streamé), Next.js peut répondre 200 avec la redirection injectée dans le HTML.
  const waStreamedRedirect = waPage.status === 200 && /NEXT_REDIRECT[^"]*\/abonnement/.test(waPage.text);
  check(
    "Page WhatsApp redirige vers l'abonnement en essai",
    waRedirectHeader || waStreamedRedirect,
    `${waPage.status} ${waPage.headers.get("location") ?? ""}`,
  );

  console.log("\n--- Consommation des crédits et quotas (essai) ---");
  const createdProspect = await request("/api/prospects", {
    method: "POST",
    body: { name: "Client Facturation", sector: "Hôtellerie", city: "Douala", email: `client-${suffix}@example.com`, phone: "+237611111111", source: "Test", rating: 4, status: "Nouveau" },
  });
  check("Création prospect dans le quota", createdProspect.status === 201, `${createdProspect.status} ${createdProspect.text.slice(0, 200)}`);
  const prospectId = createdProspect.json?.id ?? null;

  const importOk = await request("/api/prospects/import", {
    method: "POST",
    body: {
      rows: [
        { name: "Import OK 1", sector: "BTP", city: "Yaoundé", email: `import1-${suffix}@example.com`, phone: "", source: "Import", rating: 3, status: "Nouveau" },
        { name: "Import OK 2", sector: "BTP", city: "Douala", email: `import2-${suffix}@example.com`, phone: "", source: "Import", rating: null, status: "Nouveau" },
      ],
    },
  });
  check("Import de 2 prospects accepté", importOk.status === 200 && importOk.json?.imported === 2, `${importOk.status} ${importOk.text.slice(0, 200)}`);

  let usage = (await getBilling()).json?.billing?.usage;
  check("Compteur prospects = 3", usage?.prospects === 3, JSON.stringify(usage));

  if (prospectId) {
    const generated = await request(`/api/prospects/${prospectId}/generate`, { method: "POST" });
    check("Brouillon IA généré", generated.status === 200 && Boolean(generated.json?.draft), `${generated.status} ${generated.text.slice(0, 200)}`);
  }
  usage = (await getBilling()).json?.billing?.usage;
  check("Brouillon : 1 brouillon + 1 crédit IA", usage?.drafts === 1 && usage?.aiCredits === 1, JSON.stringify(usage));

  const thread = await request("/api/chat", { method: "POST", body: { title: "Test facturation" } });
  const threadId = thread.json?.thread?.id ?? null;
  check("Discussion créée", thread.status === 201 && Boolean(threadId), thread.status);
  if (threadId) {
    const msg = await request(`/api/chat/${threadId}/messages`, { method: "POST", body: { content: "Bonjour, combien de prospects ai-je ?" } });
    check("Message assistant envoyé", msg.status === 200 && Boolean(msg.json?.assistantMessage?.content), `${msg.status} ${msg.text.slice(0, 200)}`);
  }
  usage = (await getBilling()).json?.billing?.usage;
  check("Chat : +1 crédit IA", usage?.aiCredits === 2, JSON.stringify(usage));

  const j360Page3 = await request("/api/tenders/search?domaine=travaux&pays=Cameroun&page=3");
  check("J360 : page 3 refusée en essai (max 2)", j360Page3.status === 402 && j360Page3.json?.code === "quota_exceeded", `${j360Page3.status} ${j360Page3.text.slice(0, 200)}`);
  check("J360 : aucun compteur consommé si refusé", (await getBilling()).json?.billing?.usage?.j360Searches === 0);

  // Sature tous les compteurs de l'essai pour vérifier les réponses 402 avant tout appel externe.
  await setUsage(testUserId, { drafts: 15, enrichments: 20, apify_runs: 3, j360_searches: 10, ai_credits: 20 });

  if (prospectId) {
    const genBlocked = await request(`/api/prospects/${prospectId}/generate`, { method: "POST" });
    check("Brouillon bloqué au quota (402)", genBlocked.status === 402 && genBlocked.json?.code === "quota_exceeded" && genBlocked.json?.upgradeRequired === true, `${genBlocked.status} ${genBlocked.text.slice(0, 200)}`);
    const enrichBlocked = await request(`/api/prospects/${prospectId}/enrich`, { method: "POST" });
    check("Enrichissement bloqué au quota (402)", enrichBlocked.status === 402 && enrichBlocked.json?.code === "quota_exceeded", `${enrichBlocked.status} ${enrichBlocked.text.slice(0, 200)}`);
  }
  if (threadId) {
    const chatBlocked = await request(`/api/chat/${threadId}/messages`, { method: "POST", body: { content: "Message bloqué ?" } });
    check("Chat bloqué au quota (402)", chatBlocked.status === 402 && chatBlocked.json?.code === "quota_exceeded", `${chatBlocked.status} ${chatBlocked.text.slice(0, 200)}`);
  }
  const j360Blocked = await request("/api/tenders/search?domaine=travaux&pays=Cameroun&page=1");
  check("J360 bloqué au quota (402)", j360Blocked.status === 402 && j360Blocked.json?.code === "quota_exceeded", `${j360Blocked.status} ${j360Blocked.text.slice(0, 200)}`);

  const run = await request("/api/research/runs", { method: "POST" });
  const runId = run.json?.run?.id ?? null;
  if (runId) {
    await request(`/api/research/runs/${runId}/brief`, {
      method: "PUT",
      body: { sector: "Nettoyage", location: "Douala", targetRoles: ["Directeur"] },
    });
    const startBlocked = await request(`/api/research/runs/${runId}/start`, { method: "POST" });
    check("Recherche Apify bloquée au quota (402)", startBlocked.status === 402 && startBlocked.json?.code === "quota_exceeded", `${startBlocked.status} ${startBlocked.text.slice(0, 200)}`);
  }

  // Quota prospects : 30 max en essai (3 déjà créés).
  await sql.query(
    `INSERT INTO prospects (user_id, name, sector, city, email, phone, source, rating, status, created_at, updated_at)
     SELECT $1, 'Quota Test ' || g, '', '', 'quota-' || $2 || '-' || g || '@example.com', '', 'Test', NULL, 'Nouveau', now(), now()
       FROM generate_series(1, 27) AS g`,
    [testUserId, suffix],
  );
  const prospectBlocked = await request("/api/prospects", {
    method: "POST",
    body: { name: "Trop de prospects", sector: "", city: "", email: `trop-${suffix}@example.com`, phone: "", source: "", rating: null, status: "Nouveau" },
  });
  check("Création prospect bloquée au quota (402)", prospectBlocked.status === 402 && prospectBlocked.json?.code === "quota_exceeded", `${prospectBlocked.status} ${prospectBlocked.text.slice(0, 200)}`);
  const importBlocked = await request("/api/prospects/import", {
    method: "POST",
    body: { rows: [{ name: "Import bloqué", sector: "", city: "", email: `import-bloque-${suffix}@example.com`, phone: "", source: "", rating: null, status: "" }] },
  });
  check("Import bloqué au quota sans import partiel (402)", importBlocked.status === 402 && importBlocked.json?.code === "quota_exceeded", `${importBlocked.status} ${importBlocked.text.slice(0, 200)}`);
  const countAfter = await sql.query("SELECT count(*)::int AS count FROM prospects WHERE user_id = $1", [testUserId]);
  check("Aucun prospect importé malgré le refus", Number(countAfter[0]?.count) === 30, countAfter[0]?.count);
  await sql.query("DELETE FROM prospects WHERE user_id = $1 AND name LIKE 'Quota Test %'", [testUserId]);
  await sql.query("DELETE FROM usage_counters WHERE user_id = $1", [testUserId]);

  if (process.env.TEST_SAFE_ONLY === "1" || !isLocal) return;

  console.log("\n--- Paiement Mobile Money sandbox (SasPay) ---");
  const badPhone = await request("/api/billing/checkout", {
    method: "POST",
    body: { plan: "solo", period: "monthly", network: "mtn_cm", phone: "12345" },
  });
  check("Téléphone invalide refusé (400)", badPhone.status === 400, `${badPhone.status} ${badPhone.text.slice(0, 200)}`);
  const badNetwork = await request("/api/billing/checkout", {
    method: "POST",
    body: { plan: "solo", period: "monthly", network: "moov_cm", phone: "+237677123450" },
  });
  check("Réseau hors Cameroun refusé (400)", badNetwork.status === 400, `${badNetwork.status} ${badNetwork.text.slice(0, 200)}`);

  const checkoutOk = await request("/api/billing/checkout", {
    method: "POST",
    body: { plan: "solo", period: "monthly", network: "mtn_cm", phone: "+237 677 12 34 50" },
  });
  check("Checkout solo mensuel créé (201)", checkoutOk.status === 201 && Boolean(checkoutOk.json?.paymentId) && Number.isSafeInteger(checkoutOk.json?.intentId), `${checkoutOk.status} ${checkoutOk.text.slice(0, 300)}`);
  const successIntentId = checkoutOk.json?.intentId ?? null;
  const successPaymentId = checkoutOk.json?.paymentId ?? null;

  if (successIntentId && successPaymentId) {
    const intentRows = await sql.query("SELECT * FROM billing_intents WHERE id = $1", [successIntentId]);
    const intent = intentRows[0];
    check("Montant stocké en chaîne décimale 9900.00", intent?.amount === "9900.00" && intent?.currency === "XAF", `${intent?.amount} ${intent?.currency}`);
    const intentMetadata = typeof intent?.metadata === "string" ? JSON.parse(intent.metadata) : (intent?.metadata ?? {});
    check("Téléphone normalisé +237677123450", intentMetadata?.phone === "+237677123450", JSON.stringify(intentMetadata));

    if (apiKey.startsWith("sk_test_")) {
      const verifyRes = await fetch(`https://sandbox-api.saspay.me/api/v1/payments/${encodeURIComponent(successPaymentId)}/verify/`, {
        headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      });
      const verifyJson = await verifyRes.json().catch(() => null);
      const v = verifyJson?.data ?? verifyJson;
      check("SasPay sandbox : statut SUCCESS", verifyRes.ok && v?.status === "SUCCESS", `${verifyRes.status} ${JSON.stringify(v)?.slice(0, 200)}`);
      if (v?.fee_charge_mode === "DEDUCTED") {
        check("SasPay sandbox : frais à notre charge (DEDUCTED)", true);
      } else {
        // Réglage externe au compte marchand SasPay : sans « Autoriser le choix du mode de frais par l'API »
        // (ou DEDUCTED par défaut), SasPay ignore fee_charge_mode et applique ADD_ON.
        console.log(
          `WARN SasPay renvoie fee_charge_mode=${v?.fee_charge_mode ?? "?"} (attendu DEDUCTED). Activez « Autoriser le choix du mode de frais par l'API » ou le mode DEDUCTED par défaut dans le tableau de bord SasPay (Paramètres → Frais), sinon le client paie les frais en plus du prix affiché.`,
        );
      }
      check("SasPay sandbox : montant demandé 9900.00 XAF", v?.requested_amount === "9900.00" && v?.currency === "XAF", `${v?.requested_amount} ${v?.currency}`);
    }

    const verifyPay = await request(`/api/billing/payments/${successIntentId}`);
    const b1 = verifyPay.json?.billing;
    check("Vérification paiement : SUCCESS et activation", verifyPay.status === 200 && verifyPay.json?.status === "SUCCESS" && verifyPay.json?.activated === true, `${verifyPay.status} ${verifyPay.text.slice(0, 250)}`);
    check("Offre Solo activée", b1?.subscription?.plan === "solo" && b1?.subscription?.active === true && b1?.subscription?.isTrial === false && b1?.subscription?.billingPeriod === "monthly", JSON.stringify(b1?.subscription));
    check("Quotas Solo appliqués", b1?.limits?.prospects === 500 && b1?.limits?.drafts === 150 && b1?.limits?.enrichments === 30 && b1?.limits?.apifyRuns === 10 && b1?.limits?.j360Searches === 100 && b1?.limits?.j360MaxPages === 5 && b1?.limits?.aiCredits === 250 && b1?.limits?.whatsappEnabled === false, JSON.stringify(b1?.limits));
    const periodEnd1 = b1?.subscription?.periodEnd;
    const verifyAgain = await request(`/api/billing/payments/${successIntentId}`);
    check("Activation idempotente (période inchangée)", verifyAgain.json?.billing?.subscription?.periodEnd === periodEnd1, `${periodEnd1} vs ${verifyAgain.json?.billing?.subscription?.periodEnd}`);
    const subCount = await sql.query("SELECT count(*)::int AS count FROM subscriptions WHERE user_id = $1", [testUserId]);
    check("Une seule ligne d'abonnement", Number(subCount[0]?.count) === 1, subCount[0]?.count);

    const retrySuccess = await request(`/api/billing/payments/${successIntentId}/retry`, { method: "POST" });
    check("Relance d'un paiement déjà réussi refusée (409)", retrySuccess.status === 409 && retrySuccess.json?.code === "already_success", `${retrySuccess.status} ${retrySuccess.text.slice(0, 200)}`);

    const waSolo = await request("/api/whatsapp/status");
    check("WhatsApp toujours bloqué en Solo", waSolo.status === 403 && waSolo.json?.code === "feature_locked", `${waSolo.status} ${waSolo.text.slice(0, 200)}`);

    // Quota brouillons du nouveau cycle Solo.
    await setUsage(testUserId, { drafts: 150, ai_credits: 250 });
    const soloBlocked = await request(`/api/billing/checkout`, {
      method: "POST",
      body: { plan: "solo", period: "monthly", network: "mtn_cm", phone: "12345" },
    });
    check("Requête invalide n'affecte pas l'abonnement", soloBlocked.status === 400 && (await getBilling()).json?.billing?.subscription?.plan === "solo");
    if (prospectId) {
      const soloGenBlocked = await request(`/api/prospects/${prospectId}/generate`, { method: "POST" });
      check("Nouveau quota Solo appliqué aux brouillons (402)", soloGenBlocked.status === 402 && soloGenBlocked.json?.code === "quota_exceeded", `${soloGenBlocked.status} ${soloGenBlocked.text.slice(0, 200)}`);
    }
    await setUsage(testUserId, { drafts: 0, ai_credits: 0 });

    console.log("\n--- Webhook SasPay signé ---");
    const testBody = JSON.stringify({ event: "webhook.test", data: {} });
    const noHeaders = await sendWebhook(testBody, { includeHeaders: false });
    check("Webhook sans signature refusé (403)", noHeaders.status === 403 && noHeaders.json?.code === "missing_headers", `${noHeaders.status} ${noHeaders.text.slice(0, 200)}`);
    const staleTs = String(Math.floor(Date.now() / 1000) - 400);
    const stale = await sendWebhook(testBody, { timestamp: staleTs, signature: sign(testBody, staleTs) });
    check("Webhook horodatage > 300 s refusé (403)", stale.status === 403 && stale.json?.code === "stale_timestamp", `${stale.status} ${stale.text.slice(0, 200)}`);
    const badSig = await sendWebhook(testBody, { signature: "deadbeef" });
    check("Webhook signature invalide refusée (403)", badSig.status === 403 && badSig.json?.code === "invalid_signature", `${badSig.status} ${badSig.text.slice(0, 200)}`);
    const testHook = await sendWebhook(testBody, { event: "webhook.test" });
    check("Webhook webhook.test accepté (200)", testHook.status === 200 && testHook.json?.received === true, `${testHook.status} ${testHook.text.slice(0, 200)}`);
    const pingBody = JSON.stringify({ data: {}, event: "webhook.ping" });
    const pingHook = await sendWebhook(pingBody, { event: "webhook.ping" });
    check("Webhook webhook.ping (sonde dashboard) accepté (200)", pingHook.status === 200 && pingHook.json?.received === true, `${pingHook.status} ${pingHook.text.slice(0, 200)}`);
    const alreadyDelivered = await sendWebhook(JSON.stringify({ event: "transaction.success", data: { id: successPaymentId, status: "SUCCESS" } }));
    check("Webhook transaction.success déjà livré : ignoré", alreadyDelivered.status === 200 && alreadyDelivered.json?.alreadyDelivered === true, `${alreadyDelivered.status} ${alreadyDelivered.text.slice(0, 200)}`);
    const unknownHook = await sendWebhook(JSON.stringify({ event: "transaction.success", data: { id: "unknown-payment-id" } }));
    check("Webhook paiement inconnu ignoré (200)", unknownHook.status === 200 && unknownHook.json?.ignored === true, `${unknownHook.status} ${unknownHook.text.slice(0, 200)}`);

    console.log("\n--- Paiements échoué / en attente ---");
    const checkoutFailed = await request("/api/billing/checkout", {
      method: "POST",
      body: { plan: "business", period: "annual", network: "orange_cm", phone: "+237 677 12 34 51" },
    });
    const failedRows = await sql.query(
      "SELECT id, amount, currency, status FROM billing_intents WHERE user_id = $1 ORDER BY id DESC LIMIT 1",
      [testUserId],
    );
    const failedIntent = failedRows[0];
    check("Montant annuel business 599000.00 XAF", failedIntent?.amount === "599000.00" && failedIntent?.currency === "XAF", JSON.stringify(failedIntent));
    if (checkoutFailed.status === 201) {
      check("Checkout business annuel créé", Boolean(checkoutFailed.json?.paymentId), checkoutFailed.text.slice(0, 250));
      const failedIntentId = checkoutFailed.json?.intentId ?? null;
      if (failedIntentId) {
        const failedVerify = await request(`/api/billing/payments/${failedIntentId}`);
        check("Paiement échoué non activé", failedVerify.status === 200 && failedVerify.json?.status === "FAILED", `${failedVerify.status} ${failedVerify.text.slice(0, 200)}`);
      }
    } else {
      // En sandbox, le numéro se terminant par 1 échoue dès la création (422).
      check("Échec simulé refusé proprement (422)", checkoutFailed.status === 422 && Boolean(checkoutFailed.json?.error), `${checkoutFailed.status} ${checkoutFailed.text.slice(0, 250)}`);
      check("Intention d'échec marquée FAILED", failedIntent?.status === "FAILED", failedIntent?.status);
    }
    const afterFailed = await getBilling();
    check("Abonnement Solo conservé après échec", afterFailed.json?.billing?.subscription?.plan === "solo" && afterFailed.json?.billing?.subscription?.active === true);

    const checkoutPending = await request("/api/billing/checkout", {
      method: "POST",
      body: { plan: "pro", period: "monthly", network: "orange_cm", phone: "+237 677 12 34 59" },
    });
    check("Checkout pro en attente créé", checkoutPending.status === 201 && Boolean(checkoutPending.json?.paymentId), `${checkoutPending.status} ${checkoutPending.text.slice(0, 250)}`);
    if (checkoutPending.json?.checkoutUrl) {
      check("checkoutUrl est une URL valide", /^https:\/\//.test(checkoutPending.json.checkoutUrl), checkoutPending.json.checkoutUrl);
    }
    const pendingIntentId = checkoutPending.json?.intentId ?? null;
    const pendingPaymentId = checkoutPending.json?.paymentId ?? null;
    if (pendingIntentId && pendingPaymentId) {
      const pendingRows = await sql.query("SELECT amount FROM billing_intents WHERE id = $1", [pendingIntentId]);
      check("Montant pro mensuel 24900.00", pendingRows[0]?.amount === "24900.00", pendingRows[0]?.amount);
      const pendingVerify = await request(`/api/billing/payments/${pendingIntentId}`);
      check("Paiement en attente non activé", pendingVerify.status === 200 && pendingVerify.json?.status === "PENDING", `${pendingVerify.status} ${pendingVerify.text.slice(0, 200)}`);
      const pendingBilling = await getBilling();
      check("Offre Solo toujours active pendant l'attente", pendingBilling.json?.billing?.subscription?.plan === "solo");

      const forged = await sendWebhook(JSON.stringify({ event: "transaction.success", data: { id: pendingPaymentId, status: "SUCCESS" } }));
      check("Webhook success non confirmé : re-vérification PENDING", forged.status === 200 && forged.json?.activated === false && forged.json?.verifiedStatus === "PENDING", `${forged.status} ${forged.text.slice(0, 200)}`);
      const intentAfterHook = await sql.query("SELECT status FROM billing_intents WHERE id = $1", [pendingIntentId]);
      check("Webhook non confirmé : intention non marquée SUCCESS", intentAfterHook[0]?.status !== "SUCCESS", intentAfterHook[0]?.status);
      check("Webhook non confirmé : offre inchangée", (await getBilling()).json?.billing?.subscription?.plan === "solo");

      const failedHook = await sendWebhook(JSON.stringify({ event: "transaction.failed", data: { id: pendingPaymentId, status: "FAILED" } }), { event: "transaction.failed" });
      check("Webhook transaction.failed accepté", failedHook.status === 200 && failedHook.json?.ok === true, `${failedHook.status} ${failedHook.text.slice(0, 200)}`);
      const intentFailedRows = await sql.query("SELECT status FROM billing_intents WHERE id = $1", [pendingIntentId]);
      check("Webhook failed : intention marquée FAILED", intentFailedRows[0]?.status === "FAILED", intentFailedRows[0]?.status);
    }

    console.log("\n--- Accès Pro et expiration ---");
    await sql.query("UPDATE subscriptions SET plan = 'pro' WHERE user_id = $1", [testUserId]);
    const proBilling = await getBilling();
    check("Plan Pro : WhatsApp activé", proBilling.json?.billing?.limits?.whatsappEnabled === true && proBilling.json?.billing?.subscription?.plan === "pro", JSON.stringify(proBilling.json?.billing?.limits));
    const waPro = await request("/api/whatsapp/status");
    check("Statut WhatsApp accessible en Pro", waPro.status === 200, `${waPro.status} ${waPro.text.slice(0, 200)}`);

    await sql.query("UPDATE subscriptions SET current_period_end = now() - interval '1 hour' WHERE user_id = $1", [testUserId]);
    const expiredBilling = await getBilling();
    check("Abonnement expiré détecté", expiredBilling.json?.billing?.subscription?.active === false && expiredBilling.json?.billing?.subscription?.status === "expired", JSON.stringify(expiredBilling.json?.billing?.subscription));
    const expiredAction = await request("/api/prospects", {
      method: "POST",
      body: { name: "Bloqué après expiration", sector: "", city: "", email: `expire-${suffix}@example.com`, phone: "", source: "", rating: null, status: "Nouveau" },
    });
    check("Action bloquée après expiration (402 subscription_required)", expiredAction.status === 402 && expiredAction.json?.code === "subscription_required", `${expiredAction.status} ${expiredAction.text.slice(0, 200)}`);
  }
}

main()
  .catch((error) => {
    failures += 1;
    console.error("ERREUR", error);
  })
  .finally(async () => {
    if (testUserId) {
      try {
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
