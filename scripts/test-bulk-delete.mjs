// Test local de la suppression groupée de prospects (serveur dev sur http://localhost:3100).

import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";

const BASE = process.env.TEST_BASE_URL || "http://localhost:3100";
const suffix = Date.now();
const email = `test-delete-${suffix}@example.com`;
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

async function createProspect(name) {
  const res = await request("/api/prospects", {
    method: "POST",
    body: { name, sector: "Test", city: "Douala", email: "", phone: "", source: "Test", rating: null, status: "Nouveau" },
  });
  return res.json();
}

async function main() {
  const anon = await request("/api/prospects/bulk-delete", { method: "POST", auth: false, body: { ids: [1] } });
  check("Suppression sans session refusée (401)", anon.status === 401, String(anon.status));

  const signup = await request("/api/auth/sign-up/email", {
    method: "POST",
    auth: false,
    body: { email, name: "Test Delete", password },
  });
  check("Inscription e-mail", signup.status === 200 || signup.status === 201, String(signup.status));
  const session = await (await request("/api/auth/get-session")).json();
  testUserId = session?.user?.id ?? null;

  const p1 = await createProspect("Prospect Alpha");
  const p2 = await createProspect("Prospect Beta");
  const p3 = await createProspect("Prospect Gamma");
  check("Trois prospects créés", p1.id > 0 && p2.id > 0 && p3.id > 0);

  const empty = await request("/api/prospects/bulk-delete", { method: "POST", body: { ids: [] } });
  check("Liste vide refusée (400)", empty.status === 400, String(empty.status));

  const invalid = await request("/api/prospects/bulk-delete", { method: "POST", body: { ids: ["abc"] } });
  check("Identifiants invalides refusés (400)", invalid.status === 400, String(invalid.status));

  const del = await request("/api/prospects/bulk-delete", {
    method: "POST",
    body: { ids: [p1.id, p2.id, 999999999] },
  });
  const delBody = await del.json();
  check(
    "Suppression groupée de 2 prospects",
    del.status === 200 && delBody.deleted === 2,
    `status=${del.status} body=${JSON.stringify(delBody)}`,
  );

  const remaining = await (await request("/api/prospects")).json();
  check(
    "Seul le prospect non sélectionné reste",
    Array.isArray(remaining) && remaining.length === 1 && remaining[0].id === p3.id,
    JSON.stringify(remaining.map((p) => p.id)),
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
