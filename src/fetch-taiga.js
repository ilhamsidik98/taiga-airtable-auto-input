// Fetch user stories from Taiga, parse the "=point" sharing block from each description,
// map @usernames -> Airtable employee names, derive year/month from the sprint dates,
// and write a fully-resolved stories.json ready for the form filler.
// Run with: npm run fetch
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function loadConfig() {
  const p = path.join(ROOT, "config.json");
  if (!fs.existsSync(p)) { console.error("Missing config.json."); process.exit(1); }
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

async function api(baseUrl, route, { token, method = "GET", body } = {}) {
  const res = await fetch(`${baseUrl}/api/v1${route}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`Taiga API ${method} ${route} -> ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

// Parse the "=point ... =point" block. Returns [{handle, points}] in order, or [].
function parsePointBlock(desc) {
  if (!desc) return [];
  const lines = desc.split(/\r?\n/).map((l) => l.trim());
  const markers = [];
  lines.forEach((l, i) => { if (/^\\?=+\s*point\b/i.test(l)) markers.push(i); });
  if (markers.length < 1) return [];
  const end = markers.length >= 2 ? markers[1] : lines.length;
  const inner = lines.slice(markers[0] + 1, end);
  const shares = [];
  for (const l of inner) {
    const m = l.match(/@([A-Za-z0-9_.-]+)\s+([0-9]*\.?[0-9]+)/);
    if (m) shares.push({ handle: m[1], points: parseFloat(m[2]) });
  }
  return shares;
}

async function main() {
  const cfg = loadConfig();
  const { baseUrl, username, password, projectSlug, milestoneId, milestoneName } = cfg.taiga;
  const assigneeMap = cfg.assigneeMap || {};

  console.log(`Authenticating to ${baseUrl} as ${username} ...`);
  const auth = await api(baseUrl, "/auth", { method: "POST", body: { type: "normal", username, password } });
  const token = auth.auth_token;
  console.log(`  ok, logged in as ${auth.full_name || auth.username}`);

  const project = await api(baseUrl, `/projects/by_slug?slug=${encodeURIComponent(projectSlug)}`, { token });
  console.log(`  project id = ${project.id} (${project.name})`);

  // username -> Taiga full name, then -> Airtable employee name
  const users = await api(baseUrl, `/users?project=${project.id}`, { token });
  const handleToAirtable = new Map();
  const handleToTaiga = new Map();
  users.forEach((u) => {
    const taigaName = u.full_name_display || u.full_name || u.username;
    const airtable = assigneeMap[taigaName] || taigaName;
    handleToAirtable.set(u.username.toLowerCase(), airtable);
    handleToTaiga.set(u.username.toLowerCase(), taigaName);
  });
  const idToAirtable = new Map();
  const memberships = await api(baseUrl, `/memberships?project=${project.id}`, { token });
  memberships.forEach((m) => {
    if (m.user != null) {
      const taigaName = m.full_name || m.user_extra_info?.full_name_display || String(m.user);
      idToAirtable.set(m.user, assigneeMap[taigaName] || taigaName);
    }
  });

  // Resolve milestone
  const milestones = await api(baseUrl, `/milestones?project=${project.id}`, { token });
  let mid = milestoneId ?? null;
  if (mid == null && milestoneName) {
    const f = milestones.find((m) => m.name === milestoneName || m.slug === milestoneName);
    if (!f) { console.error(`Milestone '${milestoneName}' not found.`); process.exit(1); }
    mid = f.id;
  }
  if (mid == null) { console.error("Set taiga.milestoneId or taiga.milestoneName in config.json."); process.exit(1); }
  const ms = await api(baseUrl, `/milestones/${mid}`, { token });
  const start = ms.estimated_start; // YYYY-MM-DD
  const year = String(parseInt(start.slice(0, 4), 10));
  const month = String(parseInt(start.slice(5, 7), 10)); // integer, no leading zero
  console.log(`  sprint = ${ms.name} (id ${mid})  ${ms.estimated_start} -> ${ms.estimated_finish}`);
  console.log(`  derived Year=${year}, Month=${month}`);

  const list = await api(baseUrl, `/userstories?project=${project.id}&milestone=${mid}`, { token });
  console.log(`Fetched ${list.length} user stories. Reading descriptions...`);

  const stories = [];
  for (const s of list) {
    const detail = await api(baseUrl, `/userstories/${s.id}`, { token });
    const block = parsePointBlock(detail.description);

    let assignees, pointSharing, warnings = [];
    if (block.length) {
      assignees = block.map((b) => handleToAirtable.get(b.handle.toLowerCase()) || `@${b.handle}`);
      block.forEach((b) => { if (!handleToAirtable.has(b.handle.toLowerCase())) warnings.push(`unknown @${b.handle}`); });
      pointSharing = block.map((b) => b.points).join(", ");
    } else {
      // No =point block: fall back to assigned users, no sharing.
      const ids = s.assigned_users && s.assigned_users.length ? s.assigned_users : (s.assigned_to ? [s.assigned_to] : []);
      assignees = ids.map((id) => idToAirtable.get(id)).filter(Boolean);
      pointSharing = "";
    }

    const blockSum = block.reduce((a, b) => a + b.points, 0);
    if (block.length && s.total_points != null && Math.abs(blockSum - s.total_points) > 0.001) {
      warnings.push(`points mismatch: total=${s.total_points} vs block sum=${blockSum}`);
    }

    stories.push({
      ref: s.ref,
      subject: s.subject,
      url: cfg.urlTemplate.replace("<ref>", s.ref),
      points: s.total_points != null ? s.total_points : (block.length ? blockSum : null),
      year,
      month,
      sprint: cfg.fixedValues.sprint,
      assignees,
      pointSharing,
      _warnings: warnings,
    });
  }

  fs.writeFileSync(path.join(ROOT, "stories.json"), JSON.stringify(stories, null, 2));
  console.log(`Wrote ${stories.length} stories -> stories.json`);

  // Summary
  console.log("\n#ref  pts  | sharing            | assignees");
  stories.forEach((s) => {
    console.log(`#${s.ref}  ${String(s.points).padEnd(4)} | ${(s.pointSharing || "(none)").padEnd(18)} | ${s.assignees.join(", ")}` +
      (s._warnings.length ? `   ⚠ ${s._warnings.join("; ")}` : ""));
  });
}

main().catch((e) => { console.error(e); process.exit(1); });
