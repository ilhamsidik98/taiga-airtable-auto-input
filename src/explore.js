import fs from "node:fs";
const cfg = JSON.parse(fs.readFileSync("./config.json", "utf8"));
const { baseUrl, username, password } = cfg.taiga;

async function api(route, opt = {}) {
  const res = await fetch(`${baseUrl}/api/v1${route}`, {
    method: opt.method || "GET",
    headers: { "Content-Type": "application/json", ...(opt.token ? { Authorization: `Bearer ${opt.token}` } : {}) },
    body: opt.body ? JSON.stringify(opt.body) : undefined,
  });
  if (!res.ok) throw new Error(`${route} -> ${res.status} ${await res.text()}`);
  return res.json();
}

const auth = await api("/auth", { method: "POST", body: { type: "normal", username, password } });
const token = auth.auth_token;

// Milestone 620 dates
const ms = await api("/milestones/620", { token });
console.log("MILESTONE #25:", { name: ms.name, start: ms.estimated_start, finish: ms.estimated_finish });

// Users list (username -> full name) for the project
const users = await api("/users?project=30", { token });
console.log("\nUSERS (username -> full_name):");
users.forEach((u) => console.log(`  @${u.username}  =>  '${u.full_name_display || u.full_name}'`));

// Story 245 detail description
const us = await api("/userstories/by_ref?ref=245&project=30", { token });
console.log("\nSTORY 245 description:\n-----");
console.log(us.description);
console.log("-----");
