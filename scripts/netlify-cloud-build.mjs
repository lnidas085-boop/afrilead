import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const cfgPath = join(process.env.APPDATA || join(homedir(), "AppData", "Roaming"), "Netlify", "Config", "config.json");
const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
const token = Object.values(cfg.users)[0].auth.token;
const siteId = "d007ac25-0935-430d-9b44-3908a972502a";
const api = "https://api.netlify.com/api/v1";
const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" };

const res = await fetch(`${api}/sites/${siteId}/builds`, { method: "POST", headers, body: "{}" });
const build = await res.json();
if (!res.ok) {
  console.log("build trigger failed", res.status, build);
  process.exit(1);
}
console.log("build", build.id, "deploy", build.deploy_id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 45; i += 1) {
  await sleep(10000);
  const dRes = await fetch(`${api}/deploys/${build.deploy_id}`, { headers });
  const dep = await dRes.json();
  console.log(new Date().toISOString(), dep.state, dep.error_message ? String(dep.error_message).slice(0, 300) : "");
  if (["ready", "error", "rejected"].includes(dep.state)) {
    console.log(JSON.stringify({ state: dep.state, ssl_url: dep.ssl_url, url: dep.url, error: dep.error_message, deploy_time: dep.deploy_time, admin_url: dep.admin_url }, null, 2));
    break;
  }
}
