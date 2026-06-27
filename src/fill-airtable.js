// Fill the Airtable form once per user story from stories.json.
// Run with: npm run fill        (dryRun is controlled in config.json -> run.dryRun)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "config.json"), "utf8"));

const KNOWN = ["Project","Sprint","User Story","URL","Year","Month","Points","Assignee","Point Sharing"];

function loadStories() {
  const p = path.join(ROOT, "stories.json");
  if (!fs.existsSync(p)) { console.error("Missing stories.json. Run `npm run fetch` first."); process.exit(1); }
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

// Return an ElementHandle for the input/textarea belonging to a given field label.
async function getControl(page, fieldName) {
  const handle = await page.evaluateHandle(({ fieldName, KNOWN }) => {
    const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width>0&&r.height>0&&s.visibility!=="hidden"&&s.display!=="none"; };
    const fieldOf = (el) => {
      let node = el;
      for (let i=0;i<12 && node;i++){
        const t = (node.innerText||"").trim();
        const hit = KNOWN.filter(k => t.startsWith(k+"\n") || t.startsWith(k) || t.includes("\n"+k+"\n") || t.includes("\n"+k));
        if (hit.length) return hit.sort((a,b)=>a.length-b.length)[0];
        node = node.parentElement;
      }
      return null;
    };
    const controls = [...document.querySelectorAll("input, textarea, [contenteditable], [role='textbox']")]
      .filter((el) => visible(el) && el.className !== "editableFix"); // skip Airtable's hidden helper input
    for (const el of controls) { if (fieldOf(el) === fieldName) return el; }
    return null;
  }, { fieldName, KNOWN });
  const el = handle.asElement();
  return el || null;
}

async function scrollThrough(page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 400) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 50)); }
  });
  await page.waitForTimeout(400);
}

async function fillText(page, fieldName, value) {
  if (value == null || value === "") return;
  let el = await getControl(page, fieldName);
  if (!el) { await scrollThrough(page); el = await getControl(page, fieldName); } // force lazy-rendered fields
  if (!el) { console.warn(`  ! could not find field '${fieldName}'`); return; }
  await el.scrollIntoViewIfNeeded().catch(() => {});
  await el.click();
  await el.fill(String(value));
}

// Linked-record field: click "Add X", search, click the exact matching option.
async function addLinked(page, addButtonRegex, value) {
  await page.getByRole("button", { name: addButtonRegex }).first().click();
  await page.waitForTimeout(700);
  const search = page.locator('input[aria-label="Search"], input[placeholder="Search"]').first();
  await search.waitFor({ state: "visible", timeout: 8000 });
  await search.fill(value);
  await page.waitForTimeout(900);

  // Prefer an exact (trimmed) text match; fall back to first option.
  const options = page.locator("[role='option']");
  const count = await options.count();
  let chosen = null;
  for (let i = 0; i < count; i++) {
    const t = (await options.nth(i).innerText()).trim();
    if (t === value) { chosen = options.nth(i); break; }
  }
  if (!chosen && count > 0) {
    const first = (await options.nth(0).innerText()).trim();
    console.warn(`  ! no exact match for '${value}', using first option '${first}'`);
    chosen = options.nth(0);
  }
  if (!chosen) { console.warn(`  ! no options found for '${value}'`); await page.keyboard.press("Escape").catch(()=>{}); return false; }
  await chosen.click();
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape").catch(()=>{}); // close picker if still open
  await page.waitForTimeout(300);
  return true;
}

async function openFreshForm(page) {
  await page.goto(cfg.airtable.formUrl, { waitUntil: "networkidle" });
  const pw = page.locator('input[type="password"]').first();
  if (await pw.count()) {
    await pw.fill(cfg.airtable.formPassword);
    await pw.press("Enter").catch(()=>{});
    await page.waitForLoadState("networkidle").catch(()=>{});
    await page.waitForTimeout(3000);
  }
  await page.getByRole("button", { name: /Add project/i }).first().waitFor({ timeout: 15000 });
}

async function fillStory(page, story) {
  const fv = cfg.fixedValues;
  console.log(`\n#${story.ref} ${story.subject}`);

  // Project (linked, fixed)
  await addLinked(page, /Add project/i, fv.project);
  // Text fields (per-story values from fetch take priority over fixed fallbacks)
  await fillText(page, "Sprint", story.sprint ?? fv.sprint);
  await fillText(page, "User Story", story.subject);
  await fillText(page, "URL", story.url);
  await fillText(page, "Year", story.year ?? fv.year);
  await fillText(page, "Month", story.month ?? fv.month);
  await fillText(page, "Points", story.points);
  // Assignee(s) — already resolved to exact Airtable names, in the correct order
  const names = story.assignees && story.assignees.length ? story.assignees : [];
  if (!names.length) console.warn("  ! story has no assignee");
  for (const name of names) {
    console.log(`  assignee: '${name}'`);
    await addLinked(page, /Add employee/i, name);
  }
  // Point Sharing (optional) — only when defined in Taiga
  if (story.pointSharing) await fillText(page, "Point Sharing", story.pointSharing);
}

async function main() {
  const stories = loadStories();
  const { dryRun, headless, delayMs, browserChannel } = cfg.run;
  console.log(`Loaded ${stories.length} stories. dryRun=${dryRun}, headless=${headless}`);

  const browser = await chromium.launch({ headless: !!headless, channel: browserChannel || "msedge" });
  const page = await browser.newPage();

  let ok = 0, fail = 0;
  // dry run: only one story — run.dryRunRef picks which (default: first in file)
  const dryRef = cfg.run?.dryRunRef;
  const dryOne = dryRef ? (stories.find((s) => s.ref === dryRef) || stories[0]) : stories[0];
  // run.onlyRefs (e.g. [245]) limits a REAL run to specific stories; empty/absent = all.
  const onlyRefs = Array.isArray(cfg.run?.onlyRefs) ? cfg.run.onlyRefs : [];
  const realList = onlyRefs.length ? stories.filter((s) => onlyRefs.includes(s.ref)) : stories;
  const list = dryRun ? [dryOne] : realList;
  if (!dryRun) console.log(`Submitting ${list.length} stor${list.length === 1 ? "y" : "ies"}: ${list.map((s) => "#" + s.ref).join(", ")}`);
  let needFresh = true; // first form needs a full load (+ password); later we use "Submit another response"
  for (const story of list) {
    try {
      if (needFresh) { await openFreshForm(page); needFresh = false; }
      await fillStory(page, story);
      await page.screenshot({ path: path.join(ROOT, `${dryRun ? "dryrun" : "filled"}-${story.ref}.png`), fullPage: true });

      if (dryRun) {
        await page.evaluate(() => {
          window.scrollTo(0, 0);
          // The form scrolls inside an inner container, not the window — reset every scrollable ancestor.
          document.querySelectorAll("*").forEach((el) => { if (el.scrollHeight > el.clientHeight + 20) el.scrollTop = 0; });
        });
        await page.waitForTimeout(800);
        await page.screenshot({ path: path.join(ROOT, `dryrun-${story.ref}-top.png`) });
        console.log("  [dryRun] filled but NOT submitting. Screenshots saved. Review the browser window.");
        await page.waitForTimeout(15000);
        needFresh = true;
      } else {
        await page.getByRole("button", { name: /^Submit$/ }).first().click();
        // Confirm the submission registered before moving on.
        const confirmed = await page
          .getByText(/submitted|thank you|another response|response has been/i)
          .first()
          .waitFor({ state: "visible", timeout: 12000 })
          .then(() => true)
          .catch(() => false);
        if (confirmed) {
          console.log("  submitted ✓");
          ok++;
          // Reset for the next story via "Submit another response" (no re-password); reload if absent.
          const another = page.getByText(/submit another response/i).first();
          if (await another.count()) {
            await another.click();
            const back = await page.getByRole("button", { name: /Add project/i }).first()
              .waitFor({ state: "visible", timeout: 10000 }).then(() => true).catch(() => false);
            needFresh = !back; // button didn't return -> force a full reload next iteration
          } else {
            needFresh = true;
          }
        } else {
          fail++;
          console.warn("  ! no confirmation after Submit — likely a validation error. Screenshot saved.");
          await page.screenshot({ path: path.join(ROOT, `nosubmit-${story.ref}.png`), fullPage: true }).catch(() => {});
          needFresh = true; // start clean for the next story
        }
      }
      await page.waitForTimeout(delayMs || 500);
    } catch (e) {
      fail++;
      console.error(`  ERROR on #${story.ref}:`, e.message);
      await page.screenshot({ path: path.join(ROOT, `error-${story.ref}.png`), fullPage: true }).catch(()=>{});
      needFresh = true; // recover with a fresh form
    }
  }

  console.log(`\nDone. ${dryRun ? "(dry run)" : `submitted=${ok}, failed=${fail}`}`);
  await browser.close();
}
main().catch((e)=>{console.error(e);process.exit(1);});
