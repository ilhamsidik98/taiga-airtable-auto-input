// Inspect the linked-record picker that opens when clicking "Add project" / "Add employee".
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "config.json"), "utf8"));

async function main() {
  const browser = await chromium.launch({ headless: false, channel: cfg.run?.browserChannel || "msedge" });
  const page = await browser.newPage();
  await page.goto(cfg.airtable.formUrl, { waitUntil: "networkidle" });
  const pw = page.locator('input[type="password"]').first();
  if (await pw.count()) { await pw.fill(cfg.airtable.formPassword); await pw.press("Enter").catch(()=>{}); await page.waitForTimeout(3500); }

  // Click "Add project"
  const addBtn = page.getByRole("button", { name: /Add project/i }).first();
  await addBtn.click();
  await page.waitForTimeout(1500);

  const popover = await page.evaluate(() => {
    const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width>0&&r.height>0&&s.visibility!=="hidden"&&s.display!=="none"; };
    const inputs = [...document.querySelectorAll("input, textarea")].filter(visible).map(el=>({
      type: el.getAttribute("type"), ph: el.getAttribute("placeholder"), aria: el.getAttribute("aria-label"), id: el.id
    }));
    // capture clickable option-like rows
    const options = [...document.querySelectorAll("[role='option'], [role='button'], li, button")].filter(visible)
      .map(el=>({ role: el.getAttribute("role"), text:(el.innerText||"").trim().slice(0,50), aria: el.getAttribute("aria-label") }))
      .filter(o=>o.text && o.text.length<50);
    return { inputs, options: options.slice(0, 40) };
  });
  console.log("PICKER INPUTS:");
  popover.inputs.forEach((x,i)=>console.log(`  [${i}] type=${x.type} ph='${x.ph||""}' aria='${x.aria||""}' id='${x.id||""}'`));
  console.log("\nPICKER OPTION-LIKE ELEMENTS (existing project records):");
  popover.options.forEach((x,i)=>console.log(`  [${i}] role=${x.role||""} aria='${x.aria||""}' text='${x.text}'`));

  await page.screenshot({ path: path.join(ROOT, "picker-screenshot.png"), fullPage: true });
  fs.writeFileSync(path.join(ROOT, "picker-dump.json"), JSON.stringify(popover, null, 2));
  await page.waitForTimeout(20000);
  await browser.close();
}
main().catch((e)=>{console.error(e);process.exit(1);});
