import fs from "node:fs";
import { chromium } from "playwright";
const cfg = JSON.parse(fs.readFileSync("./config.json", "utf8"));

const browser = await chromium.launch({ headless: false, channel: cfg.run?.browserChannel || "msedge" });
const page = await browser.newPage();
await page.goto(cfg.airtable.formUrl, { waitUntil: "networkidle" });
const pw = page.locator('input[type="password"]').first();
if (await pw.count()) { await pw.fill(cfg.airtable.formPassword); await pw.press("Enter").catch(()=>{}); await page.waitForTimeout(3500); }
await page.evaluate(async () => { for (let y=0;y<document.body.scrollHeight;y+=300){window.scrollTo(0,y);await new Promise(r=>setTimeout(r,60));} });
await page.waitForTimeout(1000);

const info = await page.evaluate(() => {
  // Find the element whose text label is exactly "Point Sharing"
  const all = [...document.querySelectorAll("*")];
  const label = all.find((el) => (el.childNodes.length && [...el.childNodes].some((n)=>n.nodeType===3 && n.textContent.trim()==="Point Sharing")));
  let region = label ? label.closest("div").parentElement : null;
  const describe = (el) => el ? {
    tag: el.tagName.toLowerCase(), cls: (el.className||"").toString().slice(0,60),
    role: el.getAttribute("role"), ce: el.getAttribute("contenteditable"),
    text: (el.innerText||"").trim().slice(0,40)
  } : null;
  // Walk the region subtree for any focusable/editable control
  const controls = region ? [...region.querySelectorAll("input, textarea, [contenteditable], [role='textbox'], div")].slice(0,25).map(describe) : [];
  // Also: all textareas + inputs on the page
  const allEditable = [...document.querySelectorAll("input, textarea, [contenteditable='true'], [role='textbox']")].map(describe);
  return { foundLabel: !!label, regionHTML: region ? region.innerHTML.slice(0, 600) : null, controls, allEditable };
});
console.log("foundLabel:", info.foundLabel);
console.log("\nALL EDITABLE CONTROLS ON PAGE:");
info.allEditable.forEach((c,i)=>console.log(`  [${i}]`, JSON.stringify(c)));
console.log("\nCONTROLS INSIDE POINT SHARING REGION:");
info.controls.forEach((c,i)=>console.log(`  [${i}]`, JSON.stringify(c)));
console.log("\nREGION HTML (truncated):\n", info.regionHTML);
await browser.close();
