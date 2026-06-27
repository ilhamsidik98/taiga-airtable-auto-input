// Inspector v2: for each form control, find the field label it belongs to + a stable locator.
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
  if (await pw.count()) {
    await pw.fill(cfg.airtable.formPassword);
    await pw.press("Enter").catch(() => {});
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForTimeout(3000);
  }
  // Scroll to bottom to force-render any lazy fields (e.g. Point Sharing).
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 300) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(1500);

  const known = ["Project","Sprint","User Story","URL","Year","Month","Points","Assignee","Point Sharing"];
  const report = await page.evaluate((known) => {
    const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width>0&&r.height>0&&s.visibility!=="hidden"&&s.display!=="none"; };
    const controls = [...document.querySelectorAll("input, textarea, [contenteditable='true'], button[aria-label]")].filter(visible);
    const fieldOf = (el) => {
      let node = el;
      for (let i=0;i<12 && node;i++){
        const t = (node.innerText||"").trim();
        const hit = known.filter(k => t.startsWith(k) || t.includes("\n"+k) || t.startsWith(k+"\n"));
        if (hit.length) return hit.sort((a,b)=>a.length-b.length)[0];
        node = node.parentElement;
      }
      return null;
    };
    return controls.map((el) => ({
      tag: el.tagName.toLowerCase(),
      type: el.getAttribute("type"),
      aria: el.getAttribute("aria-label"),
      id: el.id || null,
      field: fieldOf(el),
    }));
  }, known);

  console.log("control -> field mapping:");
  report.forEach((r,i)=>console.log(`  [${i}] <${r.tag}${r.type?" "+r.type:""}> field='${r.field}' aria='${r.aria||""}' id='${r.id||""}'`));
  fs.writeFileSync(path.join(ROOT, "form-map.json"), JSON.stringify(report, null, 2));
  await browser.close();
}
main().catch((e)=>{console.error(e);process.exit(1);});
