// Test E2E de l'enrichissement d'un prospect via la recherche web Firecrawl.
// Usage : node scripts/test-enrichment.mjs (serveur dev local) ou TEST_BASE_URL=https://afrilead.netlify.app

import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";

const BASE = process.env.TEST_BASE_URL || "http://localhost:3100";
const suffix = Date.now();
const email = `test-enrich-${suffix}@example.com`;
const password = "TestPass123!";
const cookies = new Map();
let testUserId = null;
let failures = 0;

function check(label, condition, detail = "") {
  if (condition) console.log(`OK   ${label}`);
  else {
    failures += 1;
    console.log(`FAIL ${label}${detail ? " — " + detail : ""}`);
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
  return res;
}

async function main() {
  const anon = await request("/api/prospects/1/enrich", { method: "POST", auth: false });
  check("Enrichissement sans session refusé (401)", anon.status === 401, String(anon.status));

  const signup = await request("/api/auth/sign-up/email", {
    method: "POST",
    auth: false,
    body: { email, name: "Test Enrich", password },
  });
  check("Inscription e-mail", signup.status === 200 || signup.status === 201, String(signup.status));
  const session = await (await request("/api/auth/get-session")).json();
  testUserId = session?.user?.id ?? null;

  const created = await (
    await request("/api/prospects", {
      method: "POST",
      body: {
        name: "Hôtel Sawa",
        sector: "Hôtellerie",
        city: "Douala",
        email: "",
        phone: "",
        source: "Test",
        rating: null,
        status: "Nouveau",
      },
    })
  ).json();
  check("Prospect créé sans description", created.id > 0 && created.description === "", JSON.stringify(created));

  const missing = await request("/api/prospects/999999999/enrich", { method: "POST" });
  check("Prospect inexistant refusé (404)", missing.status === 404, String(missing.status));

  const enrich = await request(`/api/prospects/${created.id}/enrich`, { method: "POST" });
  const data = await enrich.json().catch(() => null);
  check(
    "Enrichissement web réussi (200)",
    enrich.status === 200 && typeof data?.prospect?.description === "string" && data.prospect.description.length >= 30,
    `status=${enrich.status} body=${JSON.stringify(data).slice(0, 300)}`,
  );
  check(
    "Résumé d'activité pertinent (Hôtel Sawa)",
    typeof data?.prospect?.description === "string" && /h[oô]tel|sawa|douala|chambre|restaurant|séjour|hébergement/i.test(data.prospect.description),
    data?.prospect?.description,
  );
  check(
    "Sources web retournées",
    Array.isArray(data?.sources) && data.sources.length >= 1 && typeof data.sources[0]?.url === "string",
    JSON.stringify(data?.sources),
  );
  // En local sans clé IA (ALLOW_WEB_FALLBACK=1), le résumé est construit à partir des extraits web.
  // En production, on exige la rédaction par l'IA.
  const expectIa = process.env.ALLOW_WEB_FALLBACK !== "1";
  check(
    expectIa ? "Résumé rédigé par l'IA" : "Résumé généré (IA ou extraits web)",
    expectIa ? data?.generatedBy === "ia" : data?.generatedBy === "ia" || data?.generatedBy === "web",
    `generatedBy=${data?.generatedBy} notice=${data?.notice}`,
  );

  const detail = await (await request(`/api/prospects/${created.id}`)).json();
  check(
    "Description enregistrée en base",
    detail?.prospect?.description === data?.prospect?.description,
    `len=${detail?.prospect?.description?.length}`,
  );

  const list = await (await request("/api/prospects")).json();
  const listed = Array.isArray(list) ? list.find((p) => p.id === created.id) : null;
  check("Description présente dans la liste", Boolean(listed?.description), JSON.stringify(listed));

  const renamed = await request(`/api/prospects/${created.id}`, {
    method: "PUT",
    body: {
      name: "Hôtel Sawa",
      sector: "Hôtellerie",
      city: "Douala",
      email: "",
      phone: "",
      source: "Test",
      rating: null,
      status: "À contacter",
    },
  });
  const renamedBody = await renamed.json();
  check(
    "La modification manuelle conserve la description",
    renamed.status === 200 && renamedBody.description === data?.prospect?.description,
    `status=${renamed.status}`,
  );

  const signout = await request("/api/auth/sign-out", { method: "POST", body: {} });
  check("Déconnexion", signout.status === 200);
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
        const sql = neon(match[1]);
        for (const table of ["drafts", "prospects", "profile", "instructions", "app_settings", "subscriptions", "usage_counters", "billing_intents"]) {
          await sql.query(`DELETE FROM ${table} WHERE user_id = $1`, [testUserId]);
        }
        await sql.query("DELETE FROM app_users WHERE id = $1", [testUserId]);
        await sql.query('DELETE FROM neon_auth.session WHERE "userId" = $1', [testUserId]);
        await sql.query('DELETE FROM neon_auth.account WHERE "userId" = $1', [testUserId]);
        await sql.query("DELETE FROM neon_auth.user WHERE id = $1", [testUserId]);
        console.log("Compte de test supprimé.");
      } catch (error) {
        console.error("Nettoyage impossible :", error.message);
      }
    }
    console.log(`RESULTAT=${failures === 0 ? "OK" : "ECHEC"}`);
    process.exit(failures === 0 ? 0 : 1);
  });
