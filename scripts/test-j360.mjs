// Test E2E de la recherche d'appels d'offres J360 avec le compte connecté côté serveur
// (Cameroun, Afrique, pagination).
// Usage : node scripts/test-j360.mjs (serveur dev local sur 3100) ou TEST_BASE_URL=https://afrilead.netlify.app

import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";

const BASE = process.env.TEST_BASE_URL || "http://localhost:3100";
const suffix = Date.now();
const email = `test-j360-${suffix}@example.com`;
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
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // réponse non JSON
  }
  return { status: res.status, json, text };
}

function validateResponse(label, data, expected) {
  check(`${label} : réponse 200`, data?.status === 200, `${data?.status} ${data?.text?.slice(0, 200)}`);
  if (data?.status !== 200) return;
  const r = data.json;
  check(`${label} : source J360`, r?.source === "J360", JSON.stringify(r?.source));
  check(`${label} : avertissement J360 présent`, typeof r?.warning === "string" && /J360/.test(r.warning));
  check(
    `${label} : lien source J360`,
    typeof r?.sourceUrl === "string" && r.sourceUrl.startsWith("https://www.j360.info/appels-d-offres/afrique/"),
    r?.sourceUrl,
  );
  const maxItems = expected.maxItems ?? 20;
  check(
    `${label} : 1 à ${maxItems} avis retournés`,
    Array.isArray(r?.items) && r.items.length >= 1 && r.items.length <= maxItems,
    `items=${r?.items?.length}`,
  );
  if (expected.count !== undefined) {
    check(
      `${label} : ${expected.count} avis retournés`,
      r?.items?.length === expected.count,
      `items=${r?.items?.length}`,
    );
  }
  check(
    `${label} : compteur total cohérent`,
    typeof r?.total === "number" && r.total >= (r?.items?.length ?? 0),
    `total=${r?.total} items=${r?.items?.length}`,
  );
  const first = r?.items?.[0];
  check(
    `${label} : avis complet (id, objet, lien public, source)`,
    Boolean(
      first?.id &&
        first?.objet &&
        /^https:\/\/www\.j360\.info\/en\/tenders\//.test(first?.lienOriginal ?? "") &&
        first?.lienOriginal?.includes(`/tenders/${first.id}`) &&
        first?.source === "J360",
    ),
    JSON.stringify(first),
  );
  check(
    `${label} : texte propre (sans balises ni entités HTML)`,
    r?.items?.every(
      (item) =>
        !/[<>]/.test(item.objet ?? "") &&
        !/&(?:amp|nbsp|quot|#\d+);/.test(item.objet ?? "") &&
        !/[<>]/.test(item.ville ?? ""),
    ),
  );
  check(
    `${label} : organisme et budget affichés ou laissés vides`,
    r?.items?.every(
      (item) =>
        (item.organisme === null || (typeof item.organisme === "string" && item.organisme.trim().length > 0)) &&
        (item.budget === null || (typeof item.budget === "string" && item.budget.trim().length > 0)),
    ),
  );
  check(
    `${label} : champs réservés au dossier laissés vides`,
    r?.items?.every(
      (item) =>
        item.piecesDemandees === null &&
        item.caution === null &&
        item.prixDossier === null &&
        (item.dateLimite === null ||
          (typeof item.dateLimite === "string" && item.dateLimite.trim().length > 0)),
    ),
  );
  check(
    `${label} : identifiants uniques`,
    new Set((r?.items ?? []).map((item) => item.id)).size === (r?.items?.length ?? 0),
  );
  if (expected.category) {
    check(
      `${label} : catégorie J360 détectée (${expected.category})`,
      r?.sourceUrl?.includes(`cat=${expected.category}`),
      r?.sourceUrl,
    );
    check(
      `${label} : catégorie affichée sur les avis`,
      r?.items?.every((item) => item.famille === expected.category && item.familleLibelle),
    );
  }
  if (expected.query) {
    const q = new URL(r?.sourceUrl ?? "https://www.j360.info/").searchParams.get("q") ?? "";
    check(`${label} : ville incluse dans la recherche`, q === expected.query, q);
  }
  const sample = r?.items?.[0];
  if (sample) {
    console.log(
      `     Exemple : ${sample.objet?.slice(0, 90)} | ${sample.ville ?? "?"} | ${sample.dateLimite ?? "?"} | ${sample.lienOriginal}`,
    );
  }
}

async function main() {
  const anon = await request("/api/tenders/search?domaine=travaux&pays=Cameroun", { auth: false });
  check("Recherche sans session refusée (401)", anon.status === 401, String(anon.status));

  const signup = await request("/api/auth/sign-up/email", {
    method: "POST",
    auth: false,
    body: { email, name: "Test J360", password },
  });
  check("Inscription e-mail", signup.status === 200 || signup.status === 201, String(signup.status));
  const session = await request("/api/auth/get-session");
  testUserId = session.json?.user?.id ?? null;

  const invalid = await request("/api/tenders/search?domaine=a&pays=Cameroun");
  check("Domaine trop court refusé (400)", invalid.status === 400, String(invalid.status));

  const cameroun = await request(
    "/api/tenders/search?domaine=travaux&ville=Douala&pays=Cameroun",
  );
  validateResponse("Cameroun", cameroun, { category: "works-construction", query: "travaux Douala" });

  const afrique = await request("/api/tenders/search?domaine=informatique&pays=Afrique");
  validateResponse("Afrique", afrique, { category: "it-telecoms" });

  const page1 = await request(
    "/api/tenders/search?domaine=travaux&pays=Cameroun&limit=30&page=1",
  );
  validateResponse("Cameroun page 1 (30)", page1, { maxItems: 30, count: 30 });
  const page2 = await request(
    "/api/tenders/search?domaine=travaux&pays=Cameroun&limit=30&page=2",
  );
  validateResponse("Cameroun page 2 (30)", page2, { maxItems: 30, count: 30 });
  const ids1 = new Set((page1.json?.items ?? []).map((item) => item.id));
  const overlap = (page2.json?.items ?? []).filter((item) => ids1.has(item.id));
  check(
    "Pagination J360 : pages 1 et 2 sans doublon",
    page1.status === 200 && page2.status === 200 && overlap.length === 0,
    `doublons=${overlap.map((item) => item.id).join(",")}`,
  );
  check(
    "Pagination J360 : même total sur les deux pages",
    page1.json?.total === page2.json?.total && page2.json?.page === 2,
    `total1=${page1.json?.total} total2=${page2.json?.total} page2=${page2.json?.page}`,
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
        const sql = neon(match[1].trim());
        for (const table of ["drafts", "prospects", "profile", "instructions", "app_settings", "chat_messages", "chat_threads", "subscriptions", "usage_counters", "billing_intents"]) {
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
