# SE 2240 · Formative 1 · Subteam 2A (PharMaMa)

Test plan, requirements, test cases, traceability matrix, bug list and evidence for
Products, Batches & expiry, Low-stock alerts, Search & filters and the Owner dashboard.

| File | What it is |
| ---- | ---------- |
| `SE2240_F1_Report_Group2A_PharMaMa.pdf` | The report to submit |
| `data.mjs` | Requirements, test cases, decision tables and bugs (edit this) |
| `build.mjs` | Builds `report.html` from `data.mjs` and checks that every ID lines up |
| `evidence/` | Screenshots and the API log from the manual run |

## Rebuild the report

```bash
cd docs/se2240/2A/f1
node build.mjs          # writes report.html
```

Open `report.html` in Chrome or Edge and print it to PDF (no headers and footers; the page sizes are set by the page itself),
or from Git Bash:

```bash
"/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless=new --no-pdf-header-footer \
  --print-to-pdf="$(pwd -W)/SE2240_F1_Report_Group2A_PharMaMa.pdf" "file:///$(pwd -W)/report.html"
```

## Load the test data again

The test cases assume the baseline data. It is safe to reload at any time; it only runs against a local database.

```bash
cd backend
node scripts/seed-test-data.js
```

The script needs `TEST_OWNER_EMAIL`, `TEST_OWNER_PASSWORD`, `TEST_STAFF_EMAIL` and `TEST_STAFF_PASSWORD`
in `backend/.env` the first time, to create the two test accounts. Never commit that file.
