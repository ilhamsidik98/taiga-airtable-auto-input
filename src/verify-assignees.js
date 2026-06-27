// For each unique assignee in stories.json (after assigneeMap), search the Airtable employee
// picker and report whether an EXACT match exists (and show close candidates if not).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "config.json"), "utf8"));
const stories = JSON.parse(fs.readFileSync(path.join(ROOT, "stories.json"), "utf8"));

const map = cfg.assigneeMap || {};
const names = new Set();
stories.forEach((s) => (s.assigneeNames || []).forEach((n) => names.add(map[n] || n)));
const targets = [...names].sort();

async function main() {
  const browser = await chromium.launch({ headless: false, channel: cfg.run?.browserChannel || "msedge" });
  const page = await browser.newPage();
  await page.goto(cfg.airtable.formUrl, { waitUntil: "networkidle" });
  const pw = page.locator('input[type="password"]').first();
  if (await pw.count()) { await pw.fill(cfg.airtable.formPassword); await pw.press("Enter").catch(()=>{}); await page.waitForTimeout(3500); }

  const results = [];
  for (const name of targets) {
    await page.getByRole("button", { name: /Add employee/i }).first().click();
    await page.waitForTimeout(700);
    const search = page.locator('input[aria-label="Search"], input[placeholder="Search"]').first();
    await search.fill(name);
    await page.waitForTimeout(900);
    const opts = (await page.locator("[role='option']").allInnerTexts()).map((t) => t.trim()).filter(Boolean);
    const exact = opts.includes(name);
    results.push({ name, exact, candidates: opts.slice(0, 5) });
    await page.keyboard.press("Escape").catch(()=>{});
    await page.waitForTimeout(400);
  }

  console.log("Assignee verification (target -> exact match? / candidates):");
  results.forEach((r) => {
    if (r.exact) console.log(`  OK   "${r.name}"`);
    else console.log(`  MISS "${r.name}"  candidates: ${JSON.stringify(r.candidates)}`);
  });
  fs.writeFileSync(path.join(ROOT, "assignee-check.json"), JSON.stringify(results, null, 2));
  await browser.close();
}
main().catch((e)=>{console.error(e);process.exit(1);});
