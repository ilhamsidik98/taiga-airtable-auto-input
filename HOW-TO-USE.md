# How to Use — Taiga → Airtable Auto-Input

Step-by-step guide to run the automation that inputs Taiga user stories into the
**Airtable "Point Entry Geoseismal" form** via the CLI (PowerShell, Windows).

Flow at a glance:
```
Taiga  --(npm run fetch)-->  stories.json  --(npm run fill)-->  Airtable form
```

---

## 0. Setup (one time)

Already installed on this PC. If you move to another machine:

```powershell
cd E:\Work\Taiga_Autoinput
npm install
npx playwright install chromium
```

> ⚠️ Playwright's bundled Chromium fails on this PC ("side-by-side configuration" error), so the scripts
> use **Microsoft Edge** via the `run.browserChannel: "msedge"` setting in `config.json`. Leave it as-is
> (you can also use `"chrome"`).

---

## 1. Open the project folder

```powershell
cd E:\Work\Taiga_Autoinput
```

---

## 2. Edit `config.json`

Open `config.json` (in VS Code / Notepad). Fields you typically change each sprint:

| Field | Purpose | Example |
|---|---|---|
| `taiga.username` / `taiga.password` | Taiga login | `"ilhamsidik98"` |
| `taiga.milestoneId` | ID of the sprint to pull | `620` |
| `taiga.milestoneName` | Alternative: sprint name/slug (if `milestoneId` is null) | `"25-4"` |
| `fixedValues.sprint` | The integer for the form's **Sprint** field | `"25"` |
| `run.dryRun` | `true` = test (no submit), `false` = submit for real | `true` |
| `run.onlyRefs` | Limit which stories get submitted. `[]` = all | `[245]` |

> **Year & Month are NOT set manually** — they are derived automatically from the sprint dates in Taiga.

---

## 3. Pull data from Taiga → `stories.json`

```powershell
npm run fetch
```

- **Don't know the `milestoneId`?** Set `"milestoneId": null` first and run `npm run fetch`. The script
  prints a **list of all sprints** (id / name / slug). Note the id you want, put it in `config.json`,
  then run `npm run fetch` again.
- Result is saved to `stories.json`. **Open and review it**: title, points, assignees, point sharing.
- The script automatically:
  - maps each `@username` in the description → Airtable employee name,
  - reads the `=point … =point` block for **point sharing** (when present),
  - derives **Year** & **Month** from the sprint's start date.

Example summary output:
```
sprint = #25 (id 620)  2026-06-11 -> 2026-06-25
derived Year=2026, Month=6
#245  1.1  | 0.6, 0.5  | Tria Bening Gawitsa, Fittra Irwandhono
```

---

## 4. Check assignee names (recommended when there are new members)

```powershell
node src/verify-assignees.js
```

- `OK`  → name matches an employee record in Airtable.
- `MISS` → name differs. Add it to `assigneeMap` in `config.json`:
  ```json
  "assigneeMap": {
    "Taiga Name": "Airtable Name"
  }
  ```
- Find an exact name in Airtable: `node src/search-emp.js "Denny" "Luthfi"`

---

## 5. DRY RUN first (no submit) — required!

Make sure `"dryRun": true` in `config.json`, then:

```powershell
npm run fill
```

- Edge opens and fills **one story** WITHOUT submitting.
- Saves screenshots `dryrun-<ref>.png` (bottom) and `dryrun-<ref>-top.png` (top). Review them.
- Want to test a specific story? Set `"dryRunRef": 245` in `config.json`.

---

## 6. SUBMIT for real

In `config.json` change:
```json
"dryRun": false,
"onlyRefs": []
```
Then:
```powershell
npm run fill
```

- `onlyRefs: []` → submits **all** stories in `stories.json`.
- `onlyRefs: [245, 254]` → submits **only** those stories (to test one first, or retry failed ones).
- Each submit waits for Airtable's confirmation; between stories it uses the **"Submit another response"**
  button (auto-fallback to a reload if it's absent).
- Failed stories are saved as screenshots `nosubmit-<ref>.png` / `error-<ref>.png`.

---

## Command summary

```powershell
cd E:\Work\Taiga_Autoinput
npm run fetch                      # Taiga -> stories.json
node src/verify-assignees.js       # check assignee names (optional)
npm run fill                       # fill the form (respects run.dryRun)
```

---

## ⚠️ Important

- **Always `dryRun: true` first** before a real submit.
- The script does **not** detect duplicates. Running a real submit twice with `onlyRefs: []` inserts the
  data **twice**. Use `onlyRefs` to control which stories go in.
- `config.json` contains your **Taiga password** — do not share it or commit it to git.

---

## Helper scripts (optional)

| Command | Purpose |
|---|---|
| `npm run inspect` | Dump the form structure (`form-dump.json`, `form-screenshot.png`) |
| `node src/list-options.js [search]` | List existing Project/Employee records in Airtable |
| `node src/search-emp.js "name"` | Find an exact employee name in Airtable |
| `node src/verify-assignees.js` | Check all assignees in this sprint match Airtable |

---

## Troubleshooting

| Symptom | Cause & fix |
|---|---|
| `spawn UNKNOWN` / browser won't open | Wrong channel. Ensure `run.browserChannel` is `"msedge"` or `"chrome"` |
| Assignee `MISS` / submit fails validation | Name not in `assigneeMap`. Run `verify-assignees.js` and add the mapping |
| `Milestone not found` | Wrong `milestoneId`/`milestoneName`. Set `milestoneId: null` to list all sprints |
| Point Sharing field stays empty | The story has no `=point` block (normal — this field is optional) |
