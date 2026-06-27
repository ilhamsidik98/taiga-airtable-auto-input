# Taiga → Airtable auto-input

Pulls user stories from a Taiga sprint (via the Taiga REST API) and enters each one into the
password-protected Airtable "Point Entry Geoseismal" form using Playwright (browser automation).

> 📖 **Step-by-step running guide:** see [HOW-TO-USE.md](HOW-TO-USE.md).

## How it works
1. `src/fetch-taiga.js` logs into Taiga, pulls the user stories for a sprint, and writes `stories.json`. It also:
   - maps each `@username` in the description to its Airtable employee name,
   - parses the `=point … =point` block for **point sharing** (when present),
   - derives **Year** and **Month** from the sprint's actual start date.
2. `src/fill-airtable.js` opens the Airtable form (entering the form password) and for each story fills:
   Project, Sprint, User Story, URL, Year, Month, Points, Assignee(s), Point Sharing — then submits.
   Between submissions it clicks **"Submit another response"** (falling back to a full reload).

Fields are located by their **label text**, not by element id (Airtable's input ids are random per session).

## Setup (already done on this machine)
```
npm install
npx playwright install chromium
```
The bundled Chromium fails with a "side-by-side configuration" error on this PC, so the scripts launch
the **system browser** via `run.browserChannel` in config (`"msedge"` or `"chrome"`).

## Configure
Edit `config.json` (copied from `config.example.json`):
- `taiga.username` / `taiga.password` — your Taiga login.
- `taiga.milestoneId` (or `milestoneName`) — which sprint to pull. Set `milestoneId: null` and run `fetch`
  to print every available sprint (id / name / slug), then pick one.
- `fixedValues.project` — exact Airtable project name (e.g. `"2025 SPECTRAGAMA"`).
- `fixedValues.sprint` — the integer shown in the form's Sprint field (e.g. `"25"`).
  *(Year and Month are derived automatically from the sprint dates — no need to set them.)*
- `assigneeMap` — maps a Taiga display name to the exact Airtable employee name (only when they differ).
- `run.dryRun` — `true` fills one story and does NOT submit (verification). `false` submits.
- `run.dryRunRef` — which story ref to use for the dry run (default: first in file).
- `run.onlyRefs` — limit a real run to specific refs, e.g. `[245]`. `[]` = all stories.

## Run
```
npm run fetch     # Taiga -> stories.json (review it!)
npm run fill      # stories.json -> Airtable form (respects run.dryRun)
```
Recommended order: `fetch` → review `stories.json` → `fill` with `dryRun: true` → review the
browser + `dryrun-*.png` → set `dryRun: false` → `fill` for real (optionally one ref first via `onlyRefs`).

## Helper scripts
- `node src/verify-assignees.js` — check every assignee in this sprint resolves to an exact Airtable record.
- `node src/search-emp.js "name"` — find an employee's exact record name in Airtable.
- `node src/list-options.js [search]` — list existing Project/Employee records (`options.json`).
- `npm run inspect` — dump the form structure (`form-dump.json`, `form-screenshot.png`).

## Notes / gotchas
- **Assignee** is a required linked-record field. A Taiga name with no Airtable match will fail validation —
  fix it via `assigneeMap` (use `verify-assignees.js` to catch these before submitting).
- **Point Sharing** is optional and only filled when the story's description has a `=point … =point` block.
- The script does **not** detect duplicates — re-running a real `fill` with `onlyRefs: []` submits everything
  again. Use `run.onlyRefs` to control exactly which stories go in.
- `config.json` contains credentials — do not commit/share it.
