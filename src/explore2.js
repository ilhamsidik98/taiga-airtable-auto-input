import fs from "node:fs";
const cfg = JSON.parse(fs.readFileSync("./config.json", "utf8"));
const { baseUrl, username, password } = cfg.taiga;
async function api(route, opt = {}) {
  const res = await fetch(`${baseUrl}/api/v1${route}`, {
    method: opt.method || "GET",
    headers: { "Content-Type": "application/json", ...(opt.token ? { Authorization: `Bearer ${opt.token}` } : {}) },
    body: opt.body ? JSON.stringify(opt.body) : undefined,
  });
  if (!res.ok) throw new Error(`${route} -> ${res.status}`);
  return res.json();
}
const auth = await api("/auth", { method: "POST", body: { type: "normal", username, password } });
const token = auth.auth_token;
const list = await api("/userstories?project=30&milestone=620", { token });
for (const s of list) {
  const d = await api(`/userstories/${s.id}`, { token });
  const head = (d.description || "(empty)").split(/\r?\n/).filter(l=>l.trim()).slice(0, 8).join(" | ");
  console.log(`#${s.ref}: ${head}`);
}
