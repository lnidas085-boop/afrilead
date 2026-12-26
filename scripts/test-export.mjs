// Test local des exports PDF et Word (serveur dev sur http://localhost:3100).
// Crée un compte de test + 2 prospects + 1 brouillon, télécharge les 4 exports, puis nettoie tout.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { neon } from "@neondatabase/serverless";

const BASE = process.env.TEST_BASE_URL || "http://localhost:3100";
const suffix = Date.now();
const email = `test-export-${suffix}@example.com`;
const password = "TestPass123!";
const name = "Test Export";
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
  // 1. Non authentifié → 401
  const anon = await request("/api/prospects/export?format=pdf", { auth: false });
  check("Export sans session refusé (401)", anon.status === 401, String(anon.status));

  // 2. Inscription
  const signup = await request("/api/auth/sign-up/email", {
    method: "POST",
    auth: false,
    body: { email, name, password },
  });
  check("Inscription e-mail", signup.status === 200 || signup.status === 201, String(signup.status));
  const session = await (await request("/api/auth/get-session")).json();
  testUserId = session?.user?.id ?? null;
  check("Session active", Boolean(testUserId));

  // 3. Profil + 2 prospects + 1 brouillon
  await request("/api/profile", {
    method: "PUT",
    body: { companyName: "AfriLead Test SARL", activity: "Prospection B2B", offer: "Leads qualifiés", zone: "Cameroun" },
  });
  const p1 = await (
    await request("/api/prospects", {
      method: "POST",
      body: { name: "Hôtel Étoile du Wouri", sector: "Hôtellerie", city: "Douala", email: "direction@etoile-wouri.cm", phone: "+237 699 00 00 01", source: "Annuaire", rating: 5, status: "À contacter" },
    })
  ).json();
  const p2 = await (
    await request("/api/prospects", {
      method: "POST",
      body: { name: "Cabinet Ngo & Associés", sector: "Comptabilité", city: "Yaoundé", email: "contact@ngo-associes.cm", phone: "+237 677 00 00 02", source: "LinkedIn", rating: 4, status: "Contacté" },
    })
  ).json();
  check("Deux prospects créés", p1?.id > 0 && p2?.id > 0);
  await request(`/api/prospects/${p2.id}/draft`, {
    method: "PUT",
    body: {
      subject: "Une piste pour développer vos missions comptables",
      emailBody: "Bonjour,\n\nJe me permets de vous écrire au sujet d'une mise en relation.\n\nBien cordialement,\nJean Mbarga — œ « test »",
      whatsappMessage: "Bonjour, je suis Jean Mbarga, prospecteur B2B. Avez-vous 10 minutes cette semaine ?",
    },
  });

  // 4. Exports
  const outDir = join(tmpdir(), "afrilead-exports");
  mkdirSync(outDir, { recursive: true });
  const cases = [
    { name: "liste-pdf", qs: "format=pdf", type: "application/pdf", magic: Buffer.from("%PDF-") },
    { name: "liste-word", qs: "format=docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: Buffer.from([0x50, 0x4b]) },
    { name: "fiches-pdf", qs: "format=pdf&details=1", type: "application/pdf", magic: Buffer.from("%PDF-") },
    { name: "fiches-word", qs: "format=docx&details=1", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: Buffer.from([0x50, 0x4b]) },
    { name: "un-prospect-word", qs: `format=docx&details=1&ids=${p2.id}`, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: Buffer.from([0x50, 0x4b]) },
  ];
  for (const testCase of cases) {
    const res = await request(`/api/prospects/export?${testCase.qs}`);
    const buffer = Buffer.from(await res.arrayBuffer());
    const disposition = res.headers.get("content-disposition") || "";
    writeFileSync(join(outDir, `${testCase.name}.bin`), buffer);
    check(
      `Export ${testCase.name} (${buffer.length} octets)`,
      res.status === 200 &&
        (res.headers.get("content-type") || "").includes(testCase.type) &&
        disposition.startsWith("attachment;") &&
        disposition.includes(`.${testCase.qs.includes("pdf") ? "pdf" : "docx"}`) &&
        buffer.subarray(0, testCase.magic.length).equals(testCase.magic),
      `status=${res.status} type=${res.headers.get("content-type")} disp=${disposition} magic=${buffer.subarray(0, 4).toString("hex")}`,
    );
  }

  // 5. Cas d'erreur
  const badFormat = await request("/api/prospects/export?format=xls");
  check("Format invalide refusé (400)", badFormat.status === 400, String(badFormat.status));
  const badIds = await request("/api/prospects/export?format=pdf&ids=abc");
  check("Ids invalides refusés (400)", badIds.status === 400, String(badIds.status));
  const unknownId = await request("/api/prospects/export?format=pdf&ids=999999999");
  check("Prospect inconnu refusé (400)", unknownId.status === 400, String(unknownId.status));

  // 6. Déconnexion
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
        await sql.query('DELETE FROM neon_auth.user WHERE id = $1', [testUserId]);
        console.log("Compte de test supprimé.");
      } catch (error) {
        console.error("Nettoyage impossible :", error.message);
      }
    }
    console.log(`RESULTAT=${failures === 0 ? "OK" : "ECHEC"}`);
    process.exit(failures === 0 ? 0 : 1);
  });
