import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { neon } from "@neondatabase/serverless";

const envText = fs.readFileSync("C:\\Users\\HP\\Desktop\\outils de prospections\\.env.local", "utf8");
const match = envText.match(/^DATABASE_URL=(.*)$/m);
if (!match) throw new Error("DATABASE_URL manquant");
const databaseUrl = match[1].replace(/^"|"$/g, "");
const sql = neon(databaseUrl);
const db = new DatabaseSync("C:\\Users\\HP\\Desktop\\outils de prospections\\data\\prospection.db");
const uid = "e0df3677-54d7-4e36-ad7a-02c3be52982c";

await sql`INSERT INTO app_users(id,email,name) VALUES (${uid},${"lnidas085@gmail.com"},${"Leo Admin"}) ON CONFLICT(id) DO UPDATE SET email=EXCLUDED.email,name=EXCLUDED.name,updated_at=now()`;

const profile = db.prepare("SELECT * FROM profile WHERE id=1").get();
if (profile) {
  await sql`INSERT INTO profile(user_id,company_name,activity,offer,value_props,zone,tone,website,email,phone,signature,country_code,updated_at)
    VALUES (${uid},${profile.company_name},${profile.activity},${profile.offer},${profile.value_props},${profile.zone},${profile.tone},${profile.website},${profile.email},${profile.phone},${profile.signature},${profile.country_code},${profile.updated_at})
    ON CONFLICT(user_id) DO UPDATE SET company_name=EXCLUDED.company_name,activity=EXCLUDED.activity,offer=EXCLUDED.offer,value_props=EXCLUDED.value_props,zone=EXCLUDED.zone,tone=EXCLUDED.tone,website=EXCLUDED.website,email=EXCLUDED.email,phone=EXCLUDED.phone,signature=EXCLUDED.signature,country_code=EXCLUDED.country_code,updated_at=EXCLUDED.updated_at`;
}

const instructions = db.prepare("SELECT * FROM instructions WHERE id=1").get();
if (instructions) {
  await sql`INSERT INTO instructions(user_id,content,email_length,whatsapp_length,include_signature,language,updated_at)
    VALUES (${uid},${instructions.content},${instructions.email_length},${instructions.whatsapp_length},${instructions.include_signature===1},${instructions.language},${instructions.updated_at})
    ON CONFLICT(user_id) DO UPDATE SET content=EXCLUDED.content,email_length=EXCLUDED.email_length,whatsapp_length=EXCLUDED.whatsapp_length,include_signature=EXCLUDED.include_signature,language=EXCLUDED.language,updated_at=EXCLUDED.updated_at`;
}

await sql`DELETE FROM drafts WHERE user_id=${uid}`;
await sql`DELETE FROM prospects WHERE user_id=${uid}`;

const prospectMap = new Map();
for (const r of db.prepare("SELECT * FROM prospects ORDER BY id").all()) {
  const inserted = await sql`INSERT INTO prospects(user_id,name,sector,city,email,phone,source,rating,status,created_at,updated_at)
    VALUES (${uid},${r.name},${r.sector},${r.city},${r.email},${r.phone},${r.source},${r.rating ?? null},${r.status},${r.created_at},${r.updated_at}) RETURNING id`;
  prospectMap.set(r.id, inserted[0].id);
}

for (const r of db.prepare("SELECT * FROM drafts ORDER BY prospect_id").all()) {
  const prospectId = prospectMap.get(r.prospect_id);
  if (prospectId) await sql`INSERT INTO drafts(user_id,prospect_id,subject,email_body,whatsapp_message,generated_by,updated_at)
    VALUES (${uid},${prospectId},${r.subject},${r.email_body},${r.whatsapp_message},${r.generated_by},${r.updated_at}) ON CONFLICT(prospect_id) DO UPDATE SET subject=EXCLUDED.subject,email_body=EXCLUDED.email_body,whatsapp_message=EXCLUDED.whatsapp_message,generated_by=EXCLUDED.generated_by,updated_at=EXCLUDED.updated_at`;
}

await sql`DELETE FROM chat_messages WHERE user_id=${uid}`;
await sql`DELETE FROM chat_threads WHERE user_id=${uid}`;
const threadMap = new Map();
for (const r of db.prepare("SELECT * FROM chat_threads ORDER BY id").all()) {
  const inserted = await sql`INSERT INTO chat_threads(user_id,title,created_at,updated_at) VALUES (${uid},${r.title},${r.created_at},${r.updated_at}) RETURNING id`;
  threadMap.set(r.id, inserted[0].id);
}
for (const r of db.prepare("SELECT * FROM chat_messages ORDER BY id").all()) {
  const threadId = threadMap.get(r.thread_id);
  if (threadId) await sql`INSERT INTO chat_messages(user_id,thread_id,role,content,created_at) VALUES (${uid},${threadId},${r.role},${r.content},${r.created_at})`;
}

for (const r of db.prepare("SELECT * FROM app_settings ORDER BY key").all()) {
  let value;
  try { value = JSON.parse(r.value); } catch { value = r.value; }
  await sql`INSERT INTO app_settings(user_id,key,value,updated_at) VALUES (${uid},${r.key},${JSON.stringify(value)}::jsonb,${r.updated_at}) ON CONFLICT(user_id,key) DO UPDATE SET value=EXCLUDED.value,updated_at=EXCLUDED.updated_at`;
}

await sql`DELETE FROM research_messages WHERE user_id=${uid}`;
await sql`DELETE FROM research_sources WHERE user_id=${uid}`;
await sql`DELETE FROM research_candidates WHERE user_id=${uid}`;
await sql`DELETE FROM research_runs WHERE user_id=${uid}`;
const runMap = new Map();
for (const r of db.prepare("SELECT * FROM research_runs ORDER BY id").all()) {
  const inserted = await sql`INSERT INTO research_runs(user_id,title,status,brief_json,meta_json,mode,qualification,qualification_by,qualification_notice,created_at,updated_at)
    VALUES (${uid},${r.title},${r.status},${r.brief_json}::jsonb,${r.meta_json}::jsonb,${r.mode},${r.qualification},${r.qualification_by},${r.qualification_notice},${r.created_at},${r.updated_at}) RETURNING id`;
  runMap.set(r.id, inserted[0].id);
}
for (const r of db.prepare("SELECT * FROM research_messages ORDER BY id").all()) {
  const runId = runMap.get(r.run_id);
  if (runId) await sql`INSERT INTO research_messages(user_id,run_id,role,content,created_at) VALUES (${uid},${runId},${r.role},${r.content},${r.created_at})`;
}
for (const r of db.prepare("SELECT * FROM research_sources ORDER BY id").all()) {
  const runId = runMap.get(r.run_id);
  if (runId) await sql`INSERT INTO research_sources(user_id,run_id,source,actor_id,apify_run_id,dataset_id,status,error,item_count,input_json,started_at,finished_at)
    VALUES (${uid},${runId},${r.source},${r.actor_id},${r.apify_run_id},${r.dataset_id},${r.status},${r.error},${r.item_count},${r.input_json}::jsonb,${r.started_at},${r.finished_at})`;
}
for (const r of db.prepare("SELECT * FROM research_candidates ORDER BY id").all()) {
  const runId = runMap.get(r.run_id);
  if (runId) await sql`INSERT INTO research_candidates(user_id,run_id,source,dedupe_key,name,sector,city,address,phone,email,website,facebook,linkedin,instagram,rating,reviews_count,followers,description,source_url,score,level,score_reason,score_by,existing_prospect_id,imported_prospect_id,created_at)
    VALUES (${uid},${runId},${r.source},${r.dedupe_key},${r.name},${r.sector},${r.city},${r.address},${r.phone},${r.email},${r.website},${r.facebook},${r.linkedin},${r.instagram},${r.rating},${r.reviews_count},${r.followers},${r.description},${r.source_url},${r.score},${r.level},${r.score_reason},${r.score_by},${r.existing_prospect_id},${r.imported_prospect_id},${r.created_at})`;
}

const ws = db.prepare("SELECT * FROM whatsapp_settings WHERE id=1").get();
if (ws) await sql`INSERT INTO whatsapp_settings(user_id,session_id,session_name,session_phone,session_state,session_error,session_checked_at,owner_phone,enabled,custom_prompt,appointments_enabled,availability_days,availability_start_hour,availability_end_hour,timezone,daily_new_limit,daily_message_limit,followups_enabled,max_followups,followup_delay_hours,quiet_start_hour,quiet_end_hour,updated_at)
  VALUES (${uid},${ws.session_id},${ws.session_name},${ws.session_phone},${ws.session_state},${ws.session_error},${ws.session_checked_at},${ws.owner_phone},${ws.enabled===1},${ws.custom_prompt},${ws.appointments_enabled===1},${ws.availability_days},${ws.availability_start_hour},${ws.availability_end_hour},${ws.timezone},${ws.daily_new_limit},${ws.daily_message_limit},${ws.followups_enabled===1},${ws.max_followups},${ws.followup_delay_hours},${ws.quiet_start_hour},${ws.quiet_end_hour},${ws.updated_at})
  ON CONFLICT(user_id) DO UPDATE SET session_id=EXCLUDED.session_id,session_name=EXCLUDED.session_name,session_phone=EXCLUDED.session_phone,session_state=EXCLUDED.session_state,session_error=EXCLUDED.session_error,session_checked_at=EXCLUDED.session_checked_at,owner_phone=EXCLUDED.owner_phone,enabled=EXCLUDED.enabled,custom_prompt=EXCLUDED.custom_prompt,appointments_enabled=EXCLUDED.appointments_enabled,availability_days=EXCLUDED.availability_days,availability_start_hour=EXCLUDED.availability_start_hour,availability_end_hour=EXCLUDED.availability_end_hour,timezone=EXCLUDED.timezone,daily_new_limit=EXCLUDED.daily_new_limit,daily_message_limit=EXCLUDED.daily_message_limit,followups_enabled=EXCLUDED.followups_enabled,max_followups=EXCLUDED.max_followups,followup_delay_hours=EXCLUDED.followup_delay_hours,quiet_start_hour=EXCLUDED.quiet_start_hour,quiet_end_hour=EXCLUDED.quiet_end_hour,updated_at=EXCLUDED.updated_at`;

console.log("Migration terminée");
