// One-off: open the Airtable form (handling the password gate) and dump its structure
// so we can write reliable selectors. Run with: npm run inspect
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "config.json"), "utf8"));

async function main() {
  const channel = cfg.run?.browserChannel || "msedge";
  const browser = await chromium.launch({ headless: false, channel });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();

  console.log("Opening form:", cfg.airtable.formUrl);
  await page.goto(cfg.airtable.formUrl, { waitUntil: "networkidle" });

  // --- Password gate (if present) ---
  const pwSelectors = [
    'input[type="password"]',
    'input[placeholder*="assword" i]',
  ];
  let pwInput = null;
  for (const sel of pwSelectors) {
    const el = page.locator(sel).first();
    if (await el.count()) { pwInput = el; break; }
  }
  if (pwInput) {
    console.log("Password gate detected, entering password...");
    await pwInput.fill(cfg.airtable.formPassword);
    // Try Enter, then a visible submit button.
    await pwInput.press("Enter").catch(() => {});
    await page.waitForTimeout(2000);
    const stillGated = await page.locator('input[type="password"]').count();
    if (stillGated) {
      const btn = page.getByRole("button").filter({ hasText: /continue|submit|enter|unlock|view/i }).first();
      if (await btn.count()) { await btn.click(); }
    }
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForTimeout(2500);
  } else {
    console.log("No password gate found.");
  }

  // --- Dump structure ---
  await page.waitForTimeout(2000);
  const dump = await page.evaluate(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && st.visibility !== "hidden" && st.display !== "none";
    };
    const labels = [...document.querySelectorAll("label, [role='heading'], div, span")]
      .filter((el) => visible(el))
      .map((el) => (el.innerText || "").trim())
      .filter((t) => t && t.length < 80);

    const fields = [...document.querySelectorAll("input, textarea, button, [role='button'], [contenteditable='true']")]
      .filter(visible)
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute("type"),
        role: el.getAttribute("role"),
        name: el.getAttribute("name"),
        placeholder: el.getAttribute("placeholder"),
        ariaLabel: el.getAttribute("aria-label"),
        text: (el.innerText || el.value || "").trim().slice(0, 60),
        id: el.id || null,
        dataAttrs: Object.fromEntries(
          [...el.attributes].filter((a) => a.name.startsWith("data-")).map((a) => [a.name, a.value])
        ),
      }));
    return { url: location.href, title: document.title, fields, labelSample: [...new Set(labels)].slice(0, 120) };
  });

  const out = path.join(ROOT, "form-dump.json");
  fs.writeFileSync(out, JSON.stringify(dump, null, 2));
  console.log("Wrote", out);
  console.log("\nField controls found:");
  dump.fields.forEach((f, i) =>
    console.log(`  [${i}] <${f.tag}${f.type ? " type=" + f.type : ""}${f.role ? " role=" + f.role : ""}> ` +
      `aria='${f.ariaLabel || ""}' ph='${f.placeholder || ""}' text='${f.text || ""}'`)
  );

  console.log("\nLeaving browser open 30s so you can see the form. Screenshotting...");
  await page.screenshot({ path: path.join(ROOT, "form-screenshot.png"), fullPage: true });
  await page.waitForTimeout(30000);
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
