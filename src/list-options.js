// List the existing linked-record options (projects + employees) so you can set the exact
// names in config.json (fixedValues.project and assigneeMap values).
// Usage: node src/list-options.js [optionalSearchQuery]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "config.json"), "utf8"));
const query = process.argv[2] || "";

async function openForm(page) {
  await page.goto(cfg.airtable.formUrl, { waitUntil: "networkidle" });
  const pw = page.locator('input[type="password"]').first();
  if (await pw.count()) { await pw.fill(cfg.airtable.formPassword); await pw.press("Enter").catch(()=>{}); await page.waitForTimeout(3500); }
}

async function dumpPicker(page, addButtonName, query) {
  await page.getByRole("button", { name: addButtonName }).first().click();
  await page.waitForTimeout(1200);
  const search = page.locator('input[aria-label="Search"], input[placeholder="Search"]').first();
  if (query && await search.count()) { await search.fill(query); await page.waitForTimeout(1200); }
  // Scroll the option list to load all rows.
  const names = new Set();
  for (let i = 0; i < 15; i++) {
    const batch = await page.locator("[role='option']").allInnerTexts();
    batch.forEach((t) => t.trim() && names.add(t.trim()));
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(250);
  }
  // Close picker (Escape)
  await page.keyboard.press("Escape").catch(()=>{});
  await page.waitForTimeout(400);
  return [...names].sort();
}

async function main() {
  const browser = await chromium.launch({ headless: false, channel: cfg.run?.browserChannel || "msedge" });
  const page = await browser.newPage();
  await openForm(page);

  const projects = await dumpPicker(page, /Add project/i, query);
  console.log(`\n=== PROJECTS (${projects.length})${query ? " matching '"+query+"'" : ""} ===`);
  projects.forEach((p) => console.log("  " + JSON.stringify(p)));

  const employees = await dumpPicker(page, /Add employee/i, "");
  console.log(`\n=== EMPLOYEES (${employees.length}) ===`);
  employees.forEach((e) => console.log("  " + JSON.stringify(e)));

  fs.writeFileSync(path.join(ROOT, "options.json"), JSON.stringify({ projects, employees }, null, 2));
  console.log("\nWrote options.json");
  await browser.close();
}
main().catch((e)=>{console.error(e);process.exit(1);});
