// Test local de l'onboarding en 3 étapes (serveur dev sur http://localhost:3100).
// Crée un compte de test, vérifie le parcours et le blocage serveur, puis nettoie tout.

import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";

const BASE = process.env.TEST_BASE_URL || "http://localhost:3100";
const suffix = Date.now();
const email = `test-onboarding-${suffix}@example.com`;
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

async function page(path) {
  const res = await request(path, { headers: { Accept: "text/html" } });
  const text = await res.text();
  return { res, text };
}

async function main() {
  // 1. Sans session
  const anon = await request("/api/onboarding", { auth: false });
  check("Onboarding sans session refusé (401)", anon.status === 401, String(anon.status));

  // 2. Inscription
  const signup = await request("/api/auth/sign-up/email", {
    method: "POST",
    auth: false,
    body: { email, name: "Test Onboarding", password },
  });
  check("Inscription e-mail", signup.status === 200 || signup.status === 201, String(signup.status));
  const session = await (await request("/api/auth/get-session")).json();
  testUserId = session?.user?.id ?? null;
  check("Session active", Boolean(testUserId));

  // 3. Nouveau compte : onboarding non terminé
  const status1 = await (await request("/api/onboarding")).json();
  check("Nouveau compte : onboarding à faire", status1.completed === false, JSON.stringify(status1));

  // 4. Les pages de l'espace de travail redirigent vers /onboarding
  const home1 = await page("/");
  const location = home1.res.headers.get("location") || "";
  const redirected =
    home1.res.status >= 300 && home1.res.status < 400
      ? location.includes("/onboarding")
      : home1.text.includes("Étape 1 sur 3") || home1.text.includes("onboarding");
  check("La page d'accueil renvoie vers l'onboarding", redirected, `status=${home1.res.status} loc=${location}`);

  const onboardingPage = await page("/onboarding");
  check(
    "Page /onboarding affichée",
    onboardingPage.res.status === 200 && onboardingPage.text.includes("Parlez-nous de votre entreprise"),
    `status=${onboardingPage.res.status}`,
  );

  // 5. Étape 1 : profil entreprise
  const profile = await request("/api/profile", {
    method: "PUT",
    body: {
      companyName: "Atelier Lumière SARL",
      activity: "Services numériques pour les PME",
      offer: "Création de sites web et présence en ligne",
      valueProps: "8 ans d'expérience, 40 sites livrés",
      zone: "Douala et Yaoundé",
      tone: "Professionnel et chaleureux",
      website: "https://atelier-lumiere.cm",
      email: "contact@atelier-lumiere.cm",
      phone: "+237 699 00 00 00",
      signature: "Jean Mbarga\nAtelier Lumière",
      countryCode: "237",
    },
  });
  check("Profil enregistré", profile.status === 200, String(profile.status));

  // 6. Étape 3 : premier prospect
  const prospect = await request("/api/prospects", {
    method: "POST",
    body: {
      name: "Hôtel Étoile du Wouri",
      sector: "Hôtellerie",
      city: "Douala",
      email: "direction@etoile-wouri.cm",
      phone: "+237 699 00 00 01",
      source: "Onboarding",
      rating: null,
      status: "Nouveau",
    },
  });
  check("Premier prospect créé", prospect.status === 201, String(prospect.status));

  // 7. Finalisation
  const finish = await request("/api/onboarding", { method: "POST" });
  check("Finalisation de l'onboarding", finish.status === 200, String(finish.status));
  const status2 = await (await request("/api/onboarding")).json();
  check("Onboarding marqué comme terminé", status2.completed === true, JSON.stringify(status2));

  // 8. Accès à l'espace de travail
  const home2 = await page("/");
  const loc2 = home2.res.headers.get("location") || "";
  const allowed =
    home2.res.status === 200 && !loc2.includes("/onboarding") && !loc2.includes("/auth");
  check("Accès au tableau de bord autorisé", allowed, `status=${home2.res.status} loc=${loc2}`);

  const onboardingAgain = await page("/onboarding");
  const loc3 = onboardingAgain.res.headers.get("location") || "";
  // En dev Next répond 307 ; en build de production (cacheComponents) il répond 200
  // avec la redirection NEXT_REDIRECT embarquée dans la réponse.
  const skippedToHome =
    onboardingAgain.res.status === 307
      ? loc3.endsWith("/") || loc3.includes("afrilead")
      : onboardingAgain.text.includes("NEXT_REDIRECT;replace;/;307;");
  check(
    "Onboarding inaccessible une fois terminé",
    skippedToHome,
    `status=${onboardingAgain.res.status} loc=${loc3}`,
  );

  const prospects = await (await request("/api/prospects")).json();
  check("Prospect visible dans l'espace", Array.isArray(prospects) && prospects.length === 1);

  // 9. Déconnexion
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
