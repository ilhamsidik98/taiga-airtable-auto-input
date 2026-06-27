// Search the employee picker for arbitrary terms to discover exact record names.
// Usage: node src/search-emp.js "Denny" "Luthfi" "Firwan"
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "config.json"), "utf8"));
const terms = process.argv.slice(2);

async function main() {
  const browser = await chromium.launch({ headless: false, channel: cfg.run?.browserChannel || "msedge" });
  const page = await browser.newPage();
  await page.goto(cfg.airtable.formUrl, { waitUntil: "networkidle" });
  const pw = page.locator('input[type="password"]').first();
  if (await pw.count()) { await pw.fill(cfg.airtable.formPassword); await pw.press("Enter").catch(()=>{}); await page.waitForTimeout(3500); }

  for (const term of terms) {
    await page.getByRole("button", { name: /Add employee/i }).first().click();
    await page.waitForTimeout(700);
    const search = page.locator('input[aria-label="Search"], input[placeholder="Search"]').first();
    await search.fill(term);
    await page.waitForTimeout(900);
    const opts = (await page.locator("[role='option']").allInnerTexts()).map((t)=>t.trim()).filter(Boolean);
    console.log(`"${term}" -> ${JSON.stringify(opts.slice(0,8))}`);
    await page.keyboard.press("Escape").catch(()=>{});
    await page.waitForTimeout(400);
  }
  await browser.close();
}
main().catch((e)=>{console.error(e);process.exit(1);});
