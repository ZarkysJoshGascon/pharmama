import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  meta, requirements, testCases, decisionTables, partitions, boundaries, bugs, evidence, scenarios,
} from "./data.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const files = Object.fromEntries(
  readdirSync(join(here, "evidence")).map((f) => [f.slice(0, 3), f]),
);
const evLink = (id) => `<a href="#${id}">${id}</a>`;
const evLinks = (ids) => ids.map(evLink).join(", ");

const reqIds = new Set(requirements.map((r) => r.id));
const tcIds = new Set(testCases.map((t) => t.id));
const bugIds = new Set(bugs.map((b) => b.id));
const problems = [];
for (const t of testCases) {
  if (!reqIds.has(t.req)) problems.push(`${t.id}: unknown requirement ${t.req}`);
  if (t.bug && !bugIds.has(t.bug)) problems.push(`${t.id}: unknown bug ${t.bug}`);
  if (t.status === "FAIL" && !t.bug) problems.push(`${t.id}: failed but no bug`);
  for (const e of t.ev) if (!files[e] || !evidence[e]) problems.push(`${t.id}: missing evidence ${e}`);
}
for (const r of requirements) {
  if (!testCases.some((t) => t.req === r.id)) problems.push(`${r.id}: no test case`);
}
for (const b of bugs) for (const e of b.ev) if (!files[e]) problems.push(`${b.id}: missing evidence ${e}`);
for (const d of decisionTables) {
  for (const rule of d.rules) {
    for (const id of rule.tc.split(", ")) if (!tcIds.has(id)) problems.push(`${d.id} ${rule.name}: unknown ${id}`);
  }
}
const expandIds = (s) => {
  const out = [];
  let prefix = "";
  for (const part of s.split(", ")) {
    const m = part.match(/^(TC-[A-Z]{3}-)?(\d\d)$/);
    if (!m) {
      problems.push(`cannot read test case list: ${s}`);
      continue;
    }
    if (m[1]) prefix = m[1];
    out.push(prefix + m[2]);
  }
  return out;
};
const inScenario = scenarios.flatMap((s) => expandIds(s.tcs));
for (const id of inScenario) if (!tcIds.has(id)) problems.push(`scenario lists unknown ${id}`);
for (const t of testCases) {
  const n = inScenario.filter((id) => id === t.id).length;
  if (n !== 1) problems.push(`${t.id} is in ${n} scenarios`);
}
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}

const modules = [
  ["Products (CRUD)", "TC-PRD", 6],
  ["Batches & expiry", "TC-BAT", 9],
  ["Low-stock alerts", "TC-LOW", 6],
  ["Search & filters", "TC-SRC", 3],
  ["Owner dashboard", "TC-DSH", 6],
];
const of = (prefix) => testCases.filter((t) => t.id.startsWith(prefix));
const passed = testCases.filter((t) => t.status === "PASS").length;
const failed = testCases.length - passed;

const table = (head, rows, cls = "") =>
  `<table class="${cls}"><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
const row = (cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
const badge = (s) => `<span class="res ${s.toLowerCase()}">${s}</span>`;

const reqTable = table(
  ["ID", "Module", "Requirement", "Source"],
  requirements.map((r) => row([`<b id="${r.id}">${r.id}</b>`, esc(r.module), esc(r.text), esc(r.source)])),
  "req",
);

const epTable = table(
  ["Input or condition", "Valid partitions", "Invalid partitions", "Test cases"],
  partitions.map((p) => row([esc(p.input), esc(p.valid), esc(p.invalid), esc(p.tcs)])),
);
const bvaTable = table(
  ["Input", "Boundary", "Values tested → expected", "Test cases"],
  boundaries.map((b) => row([esc(b.input), esc(b.rule), esc(b.values), esc(b.tcs)])),
);
const dtHtml = decisionTables
  .map((d) => {
    const head = ["", ...d.rules.map((r) => r.name)];
    const cond = d.conditions.map((c, i) => row([`<i>If</i> ${esc(c)}`, ...d.rules.map((r) => esc(r.c[i]))]));
    const act = d.actions.map((a, i) => row([`<i>Then</i> ${esc(a)}`, ...d.rules.map((r) => esc(r.a[i]))]));
    const tcs = row(["Test case", ...d.rules.map((r) => esc(r.tc).replace(/-/g, "&#8209;").replace(/, /g, "<br>"))]);
    return `<div class="dt"><h4>${d.id}. ${esc(d.title)}</h4>${table(head, [...cond, ...act, tcs], "dtt")}${d.note ? `<p>${esc(d.note)}</p>` : ""}</div>`;
  })
  .join("");

const tcTable = (prefix) =>
  table(
    ["ID", "REQ", "Technique", "Test case and precondition", "Steps", "Test data", "Expected result", "Actual result", "Result", "Evidence"],
    of(prefix).map((t) =>
      row([
        `<b id="${t.id}">${t.id.replace(/-/g, "&#8209;")}</b>`,
        t.req.replace("-", "&#8209;"),
        esc(t.tech),
        `<b>${esc(t.title)}</b><br><span class="pre">${esc(t.pre)}</span>`,
        `<ol>${t.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>`,
        esc(t.data),
        esc(t.expected),
        esc(t.actual),
        badge(t.status) + (t.bug ? `<br><a href="#${t.bug}">${t.bug.replace("-", "&#8209;")}</a>` : ""),
        evLinks(t.ev),
      ]),
    ),
    "tc",
  );

const rtm = table(
  ["Requirement", "Module", "Manual test cases (Formative 1)", "Result", "Bug", "Automated test ID (Formative 2)", "E2E test ID (Formative 3)"],
  requirements.map((r) => {
    const tcs = testCases.filter((t) => t.req === r.id);
    const fails = tcs.filter((t) => t.status === "FAIL");
    return row([
      `<a href="#${r.id}">${r.id}</a>`,
      esc(r.module),
      tcs.map((t) => `<a href="#${t.id}">${t.id}</a>`).join(", "),
      fails.length ? `${badge("FAIL")} ${fails.length} of ${tcs.length}` : `${badge("PASS")} ${tcs.length} of ${tcs.length}`,
      [...new Set(fails.map((t) => t.bug))].map((b) => `<a href="#${b}">${b}</a>`).join(", ") || "–",
      "",
      "",
    ]);
  }),
  "rtm",
);

const summary = table(
  ["Module", "Requirements", "Minimum required", "Test cases written", "Run", "Passed", "Failed"],
  [
    ...modules.map(([name, prefix, min]) => {
      const list = of(prefix);
      return row([
        name,
        requirements.filter((r) => name.startsWith(r.module)).length,
        min,
        list.length,
        list.length,
        list.filter((t) => t.status === "PASS").length,
        list.filter((t) => t.status === "FAIL").length,
      ]);
    }),
    `<tr class="total">${[
      "Subteam 2A total", requirements.length, 30, testCases.length, testCases.length, passed, failed,
    ].map((c) => `<td>${c}</td>`).join("")}</tr>`,
  ],
  "sum",
);

const bugSummary = table(
  ["ID", "Title", "Found by", "Severity", "Priority", "Status"],
  bugs.map((b) => row([`<a href="#${b.id}">${b.id}</a>`, esc(b.title), esc(b.tc), b.severity, b.priority, "Open"])),
  "bugsum",
);
const bugHtml = bugs
  .map(
    (b) => `<div class="bug" id="${b.id}">
  <h4>${b.id}. ${esc(b.title)}</h4>
  <p class="bugmeta"><b>Severity:</b> ${b.severity} | <b>Priority:</b> ${b.priority} | <b>Status:</b> Open | <b>Found by:</b> ${esc(b.tc)} | <b>Evidence:</b> ${evLinks(b.ev)}</p>
  <p><b>Steps to reproduce</b></p><ol>${b.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
  <p><b>Expected:</b> ${esc(b.expected)}</p>
  <p><b>Actual:</b> ${esc(b.actual)}</p>
  <p><b>Notes:</b> ${esc(b.note)}</p>
</div>`,
  )
  .join("");

const usedBy = (id) => testCases.filter((t) => t.ev.includes(id)).map((t) => t.id);
const LOCAL = "E00";
const localShot = `<figure class="local" id="${LOCAL}"><img src="evidence/${files[LOCAL]}" alt="${LOCAL}"><figcaption><b>${LOCAL}.</b> ${esc(evidence[LOCAL])}</figcaption></figure>`;
const evHtml = Object.keys(evidence)
  .filter((id) => id !== LOCAL)
  .sort()
  .map((id) => {
    const f = files[id];
    const by = usedBy(id);
    const cap = `<figcaption><b>${id}.</b> ${esc(evidence[id])}${by.length ? ` <span class="by">(${by.join(", ")})</span>` : ""}</figcaption>`;
    if (f.endsWith(".txt")) {
      return `<figure class="wide" id="${id}">${cap}<pre>${esc(readFileSync(join(here, "evidence", f), "utf8"))}</pre></figure>`;
    }
    return `<figure id="${id}"><img src="evidence/${f}" alt="${id}">${cap}</figure>`;
  })
  .join("");

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>SE 2240 Formative 1 Report, ${esc(meta.group)}, ${esc(meta.app)}</title>
<style>
  @page { size: A4; margin: 22mm 20mm 20mm; @bottom-center { content: counter(page); font: 10pt Calibri, Arial, sans-serif; } }
  @page wide { size: A4 landscape; margin: 15mm 13mm 16mm; @bottom-center { content: counter(page); font: 10pt Calibri, Arial, sans-serif; } }
  @page front { size: A4; margin: 22mm 20mm; @bottom-center { content: none; } }
  * { box-sizing: border-box; }
  body { font: 11pt/1.4 Calibri, Arial, sans-serif; color: #000; margin: 0; }
  .front { page: front; height: 240mm; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
  .front p { margin: 0 0 4pt; font-size: 14pt; }
  .front h1 { font-size: 24pt; margin: 24pt 0; }
  .front .app { font-size: 18pt; font-weight: 700; }
  .front .members { margin-top: 32pt; line-height: 1.6; }
  .front .date { margin-top: 32pt; }
  .land { page: wide; }
  h2 { font-size: 15pt; margin: 18pt 0 6pt; break-after: avoid; }
  h2.pb { break-before: page; margin-top: 0; }
  h3 { font-size: 12.5pt; margin: 12pt 0 4pt; break-after: avoid; }
  h4 { font-size: 11pt; margin: 10pt 0 3pt; break-after: avoid; }
  p { margin: 0 0 6pt; }
  ul, ol { margin: 0 0 6pt; padding-left: 18pt; }
  li { margin: 1pt 0; }
  a { color: inherit; text-decoration: none; }
  table { border-collapse: collapse; width: 100%; margin: 4pt 0 10pt; font-size: 9.5pt; line-height: 1.3; }
  th, td { border: 0.75pt solid #000; padding: 3pt 5pt; vertical-align: top; text-align: left; }
  th { background: #d9d9d9; font-weight: 700; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  .info td:first-child { width: 24%; font-weight: 700; }
  .nw td:first-child { white-space: nowrap; }
  .tc { font-size: 8.5pt; line-height: 1.28; }
  .tc ol { padding-left: 11pt; margin: 0; }
  .tc td:nth-child(1) { width: 6.5%; } .tc td:nth-child(2) { width: 4.5%; } .tc td:nth-child(3) { width: 8%; }
  .tc td:nth-child(4) { width: 14%; } .tc td:nth-child(5) { width: 17%; } .tc td:nth-child(6) { width: 12%; }
  .tc td:nth-child(7) { width: 14%; } .tc td:nth-child(8) { width: 15%; } .tc td:nth-child(9) { width: 4.5%; } .tc td:nth-child(10) { width: 4.5%; }
  .pre { font-style: italic; }
  .res { font-weight: 700; }
  .res.fail { color: #c00000; }
  .req td:nth-child(1) { white-space: nowrap; } .req td:nth-child(2) { width: 13%; } .req td:nth-child(4) { width: 28%; }
  .rtm td:nth-child(1) { white-space: nowrap; }
  .sum td:not(:first-child), .sum th:not(:first-child) { text-align: center; }
  .total td { font-weight: 700; }
  .bugsum td:nth-child(1) { white-space: nowrap; } .bugsum td:nth-child(3) { width: 24%; }
  .dt { break-inside: avoid; }
  .dtt td:not(:first-child), .dtt th:not(:first-child) { text-align: center; }
  .bug { margin: 12pt 0; break-inside: avoid; }
  .evidence { display: grid; grid-template-columns: 1fr 1fr; gap: 6pt 8pt; }
  figure { margin: 0; break-inside: avoid; }
  figure img { width: 100%; border: 0.75pt solid #000; display: block; }
  figure.wide { grid-column: 1 / -1; }
  figure.local { width: 62%; margin: 6pt 0 0; }
  figcaption { font-size: 9pt; margin: 2pt 0 5pt; }
  pre { font: 8.5pt/1.3 Consolas, "Courier New", monospace; border: 0.75pt solid #000; padding: 5pt; white-space: pre-wrap; word-break: break-word; margin: 2pt 0 8pt; }
  code { font-family: Consolas, "Courier New", monospace; font-size: 0.92em; }
</style></head><body>

<div class="front">
  <p>${esc(meta.course)}</p>
  <p>Laboratory Project</p>
  <h1>${esc(meta.title)}</h1>
  <p class="app">${esc(meta.app)}</p>
  <p>${esc(meta.group)}</p>
  <p class="members">${meta.members.map(esc).join("<br>")}</p>
  <p class="date">${esc(meta.date)}</p>
</div>

<h2>Project details</h2>
${table(["Item", "Details"], [
    row(["Web app", esc(meta.app)]),
    row(["Team", esc(meta.group)]),
    row(["Members", meta.members.map(esc).join(", ")]),
    row(["Modules tested", meta.modules.map(esc).join(", ")]),
    row(["Repository (fork)", `${esc(meta.fork)}, tag <code>${esc(meta.tag)}</code>`]),
    row(["Build tested", `${esc(meta.build)}, run on a local copy only`]),
    row(["Manual run", esc(meta.runDate)]),
    row(["Result", `${testCases.length} test cases run, ${passed} passed, ${failed} failed, ${bugs.length} bugs logged`]),
  ], "info")}

<h2>1. Test plan</h2>
<h3>1.1 Objective</h3>
<p>We check that the five PharMaMa modules assigned to Subteam 2A do what last year’s documentation and the running app say they do. We use black-box test design and record every defect we find. The same test cases will be automated in Formative 2 (unit and integration tests) and Formative 3 (Selenium).</p>

<h3>1.2 Scope</h3>
<p><b>In scope</b></p>
<ul>
  <li><b>Products (CRUD):</b> add, edit and delete products; required fields; price limits; duplicates.</li>
  <li><b>Batches &amp; expiry:</b> add, edit and delete stock batches; batch number, quantity and expiry rules; expired and near-expiry flags; expired stock cannot be sold.</li>
  <li><b>Low-stock alerts:</b> the 20-unit limit on the Stocks page and on the dashboard.</li>
  <li><b>Search &amp; filters:</b> search on the Products and Stocks pages, the category filter on Products and sorting on Stocks.</li>
  <li><b>Owner dashboard:</b> sales, transaction and stock totals, the sales chart and recent transactions.</li>
</ul>
<p><b>Out of scope</b></p>
<ul>
  <li>POS checkout and earliest-expiry-first deduction, refunds and cancellations, transactions and audit log, roles and JWT access-denied paths (Subteam 2B). Role rules are tested here only where they are part of a batch rule (REQ-14, REQ-15).</li>
  <li>Automated unit, integration and end-to-end tests (Formatives 2 and 3); load and security testing (Formative 3).</li>
  <li>Inside our modules, not covered: sorting the Products list by date, changing the product of an existing batch (refused when the batch has sales), and invalid input in the Edit Product and Edit Stock dialogs.</li>
  <li>The live site. All testing is on a local copy.</li>
</ul>

<h3>1.3 Approach and techniques</h3>
<ul>
  <li><b>Manual black-box testing</b> through the browser, as an owner and as staff. Two checks that the screens cannot reach (selling an expired batch directly, a staff quantity change) are sent to the local API with curl. Extra API checks behind TC-BAT-08, TC-BAT-24, TC-DSH-07, TC-DSH-08, BUG-02 and BUG-04 are in the same log (E62).</li>
  <li><b>Equivalence partitioning (EP):</b> the inputs listed in section 3.1 are split into valid and invalid groups and at least one value is tested from each group that applies.</li>
  <li><b>Boundary value analysis (BVA):</b> values on and next to each limit: price 0 / 0.01 and 99,999,999.99 / 100,000,000; quantity 0 / 1 and 2,147,483,647 / 2,147,483,648; expiry date yesterday / today / tomorrow when adding; −1 / 0 / 1 and 29 / 30 / 31 days to expiry; 19 / 20 / 21 units (section 3.2).</li>
  <li><b>Decision tables:</b> rules with more than one condition: required fields, delete rules, batch uniqueness, who can change a batch, the status badge, filter with search, and which sales are counted (section 3.3).</li>
  <li>Every requirement has at least one test case. Valid and invalid inputs are used for the Add Product and Add Stock forms and for search; the edit dialogs were tested with valid input only (section 5).</li>
  <li>The test cases are grouped into test scenarios in section 3.4.</li>
  <li><b>Test data:</b> a fixed baseline loaded by <code>backend/scripts/seed-test-data.js</code>. Its dates are set relative to the day it is run, so the boundary batches are on the boundary on any day, when the run is after 8:00 AM Philippine time (section 1.9).</li>
  <li><b>Order of the run:</b> screens that only display the baseline first (dashboard, stocks, search, POS), then the cases that change data (sale, adjustment, add / edit / delete), then the staff account and the API checks. The baseline is reloaded after the run.</li>
</ul>

<h3>1.4 Tools</h3>
<ul>
  <li>Google Chrome 158 for the manual run and screenshots.</li>
  <li>Local PharMaMa: Next.js frontend, NestJS backend, PostgreSQL database.</li>
  <li><code>seed-test-data.js</code> for the baseline data; <code>psql</code> to confirm stored values; <code>curl</code> for the API-level checks.</li>
  <li>Git and GitHub for the fork, the commits and the <code>f1</code> tag.</li>
  <li>This report (built from <code>docs/se2240/2A/f1/data.mjs</code>) for the test cases, traceability matrix and bug list.</li>
</ul>
<h3>1.5 Test environment</h3>
${table(["Item", "Details"], [
    row(["Machine", "Windows 11 laptop"]),
    row(["Frontend", "Next.js 16.2.10 dev server, http://localhost:3000"]),
    row(["Backend", "NestJS 11 with Prisma 7, http://localhost:4000"]),
    row(["Database", "PostgreSQL 18.6, local test server on port 5433, database <code>pharmama_test</code>, time zone of the machine (UTC+8)"]),
    row(["Node.js", "v24.15.0 (the README names Node 22; the app ran without problems on 24.15)"]),
    row(["Browser", "Google Chrome 158, window about 1570 × 710"]),
    row(["Build", esc(meta.build)]),
    row(["Test accounts", "owner@pharmama.test (Owner) and staff@pharmama.test (Staff), email and password sign-in. Passwords are kept in <code>backend/.env</code>, which is not committed."]),
    row(["Test data", "Baseline: 9 products, 16 batches, 6 transactions (section 4)"]),
  ])}

<h3>1.6 Schedule</h3>
${table(["Week", "Planned work"], [
    row(["Week 2", "Subteam and modules confirmed. Fork the group repository. Run the app locally with a test database."]),
    row(["Week 3", "Study the modules. Write the requirements list and the test plan. Prepare the baseline test data."]),
    row(["Week 4", "Design test cases (EP, BVA, decision tables). Build the traceability matrix. Run the test cases by hand and log bugs."]),
    row(["Week 5", "Compile the report, tag the repository <code>f1</code>, submit by 11:59 PM the day before the defense. Defense."]),
  ], "nw")}

<h3>1.7 Member roles</h3>
${table(["Member", "Responsible for"], [
    row(["Tingson", "Products (CRUD): REQ-01 to REQ-06, TC-PRD. Local environment setup."]),
    row(["Peregil", "Batches &amp; expiry: REQ-07 to REQ-15, TC-BAT."]),
    row(["Jambaro", "Low-stock alerts and Search &amp; filters: REQ-16 to REQ-22, TC-LOW and TC-SRC. Review of the bug list."]),
    row(["Gascon", "Owner dashboard: REQ-23 to REQ-27, TC-DSH. Test data script, traceability matrix, report and repository."]),
    row(["All", "Review each other’s test cases and be able to explain any part at the defense."]),
  ])}

<h3>1.8 Entry and exit criteria</h3>
<p><b>Entry:</b> the app runs locally; the test database has the schema and the baseline data; both test accounts can sign in; the requirements and test cases have been reviewed.</p>
<p><b>Exit:</b> every requirement has at least one test case that was run; every test case has an actual result, pass or fail, and evidence; every failed case has a bug with steps, severity and priority; the minimum number of cases per module is met; the report is submitted and the repository is tagged <code>f1</code>.</p>
<p><b>Stop and resume:</b> testing stops if the app or the database will not start, and resumes from a freshly loaded baseline.</p>

<h3>1.9 Risks</h3>
${table(["Risk", "What we do about it"], [
    row(["Expiry and “today” rules depend on the day and time of the run.", "The baseline uses dates relative to the run day. Each run is done on the same day and its date and time are recorded. An expiry date is stored as 8:00 AM Philippine time on that date, so results may differ between midnight and 8:00 AM. Those hours were not covered; every run here was after 8:00 AM."]),
    row(["Test cases change the data that later cases rely on.", "Fixed order of the run: display checks first, changes after. The baseline can be reloaded at any time."]),
    row(["Some behaviour has no written rule (duplicates, letter case of batch numbers, required fields and price limits, the largest quantity).", "The source column of each requirement says where the rule comes from. The minimum-tests sheet names duplicates as a rule to test; what counts as a duplicate product, and treating batch numbers that differ only in letter case as the same number, are our own readings (BUG-01 and BUG-02 say so). Required fields and the price limits come from the messages of the Add Product dialog, and the largest quantity from the database column."]),
    row(["The local setup differs from the live site (database time zone, Node version).", "The environment is written down in 1.5. BUG-04 notes that it depends on the database time zone."]),
    row(["Overlap with Subteam 2B (roles, POS).", "Only role rules that belong to a batch rule are tested here."]),
    row(["Testing the live site or committing passwords by mistake.", "The frontend <code>.env</code> points to localhost, the seed script refuses a database that is not local, and both <code>.env</code> files are git-ignored."]),
  ])}

<h2 class="pb">2. Requirements list</h2>
<p>Taken from last year’s documentation in the repository (<code>README.md</code>, <code>backend/README.md</code>, <code>frontend/README.md</code>) and from the screens of the running app. REQ-06 comes from the SE 2240 minimum-tests sheet.</p>
${reqTable}

<h2 class="pb">3. Test design</h2>
<h3>3.1 Equivalence partitions</h3>
${epTable}
<h3>3.2 Boundary values</h3>
${bvaTable}
<h3>3.3 Decision tables</h3>
${dtHtml}
<h3>3.4 Test scenarios</h3>
<p>Each scenario is one thing a user does. The test cases under it are its variations, designed with the partitions, boundary values and decision tables above.</p>
${table(["ID", "Scenario", "Requirements", "Test cases"], scenarios.map((s) => { const ids = expandIds(s.tcs); const reqs = [...new Set(ids.map((id) => testCases.find((t) => t.id === id)?.req))].sort(); return row([s.id.replace("-", "&#8209;"), esc(s.text), reqs.join(", ").replace(/-/g, "&#8209;"), esc(s.tcs).replace(/-/g, "&#8209;")]); }), "nw")}

<h2 class="pb">4. Baseline test data</h2>
<p>Loaded with <code>node scripts/seed-test-data.js</code> from the <code>backend</code> folder. “D” is the day of the run (13 December 2026). For TC-SRC-11 the script was changed to give each batch its own creation time, one minute apart, from the newest (BIO-019) to the oldest (NEO-OK) in the order of the batch table below. Before that change every batch had the same creation time. The order of the list without sorting is the same in both. Screenshot E12 shows the nine baseline products on the Products page.</p>
${table(["Product", "Generic name", "Category", "Price"], [
    row(["Biogesic", "Paracetamol", "Analgesics", "₱5.50"]), row(["Amoxil", "Amoxicillin", "Antibiotics", "₱18.75"]),
    row(["Claritin", "Loratadine", "Antihistamines", "₱32.00"]), row(["Enervon", "Multivitamins", "Vitamins", "₱8.00"]),
    row(["Kremil-S", "Aluminum Hydroxide", "Antacids", "₱9.25"]), row(["Safeguard", "Bar Soap", "Hygiene", "₱45.00"]),
    row(["Solmux", "Carbocisteine", "Others", "₱12.00"]), row(["Neozep", "Phenylephrine", "Others", "₱6.50"]),
    row(["Tempra", "Paracetamol", "Analgesics", "₱7.00 (no stock, no sales)"]),
  ])}
${table(["Transaction", "When", "Status", "Total"], [
    row(["#0001", "20 Nov, 11:00 AM", "Completed", "₱16.00"]), row(["#0002", "D−1, 10:00 AM", "Completed", "₱80.00"]),
    row(["#0003", "D, 12:10 AM", "Completed", "₱40.00"]), row(["#0004", "D, 12:20 AM", "Completed", "₱64.00"]),
    row(["#0005", "D, 12:30 AM", "Cancelled", "₱24.00"]), row(["#0006", "D, 12:40 AM", "Refunded", "₱32.00"]),
  ])}
${table(["Batch", "Product", "Qty", "Expiry", "Why it is there"], [
    row(["BIO-019 / BIO-020 / BIO-021", "Biogesic", "19 / 20 / 21", "D+200", "Low-stock boundary"]),
    row(["AMX-EXP", "Amoxil", "100", "D−1", "Expired yesterday"]),
    row(["AMX-D01 / D29 / D30 / D31", "Amoxil", "100 each", "D+1 / +29 / +30 / +31", "Near-expiry boundary"]),
    row(["CLA-EXPLOW", "Claritin", "5", "D−10", "Expired and low"]),
    row(["CLA-A01", "Claritin", "98", "D+300", "Sold today"]),
    row(["ENV-A01", "Enervon", "483", "D+365", "Has sales"]),
    row(["KRM-021", "Kremil-S", "21", "D+365", "One sale away from low stock"]),
    row(["SFG-020", "Safeguard", "20", "D+365", "Low; stock but no sales"]),
    row(["SOL-EXP", "Solmux", "50", "D−3", "Product with only expired stock"]),
    row(["NEO-EXP / NEO-OK", "Neozep", "40 / 30", "D−2 / D+90", "Expired and sellable batches together"]),
  ])}

<div class="land">
<h2 class="pb">5. Test cases and results</h2>
<p>General precondition for every case: the app is running locally and the baseline data is loaded. “Owner” is owner@pharmama.test and “staff” is staff@pharmama.test. Evidence codes link to the screenshots in section 9.</p>
<h3>5.1 Products (CRUD)</h3>${tcTable("TC-PRD")}
<h3>5.2 Batches &amp; expiry</h3>${tcTable("TC-BAT")}
<h3>5.3 Low-stock alerts</h3>${tcTable("TC-LOW")}
<h3>5.4 Search &amp; filters</h3>${tcTable("TC-SRC")}
<h3>5.5 Owner dashboard</h3>${tcTable("TC-DSH")}

<h2 class="pb">6. Traceability matrix</h2>
<p>Every requirement has at least one test case. The last two columns are filled in Formatives 2 and 3.</p>
${rtm}

</div>

<h2>7. Execution summary</h2>
${summary}
<p>All ${testCases.length} test cases were run on ${esc(meta.runDate)}. ${failed} failed; each failure has a bug in section 8. ${bugs.length - new Set(testCases.filter((t) => t.bug).map((t) => t.bug)).size} more low-severity bugs were noticed while running cases that passed.</p>

<h2>8. Bug list</h2>
${bugSummary}
${bugHtml}

<div class="land">
<h2 class="pb">9. Evidence</h2>
<h3>9.1 App running locally</h3>
<p>Backend and frontend were started from the local copy of the repository on the laptop and used only at <code>localhost</code>. Server output at start-up (shortened):</p>
<pre>backend  &gt; npm run start:dev
[Nest] LOG [RouterExplorer] Mapped {/auth/login, POST} route
[Nest] LOG [NestApplication] Nest application successfully started        (PORT=4000)

frontend &gt; npm run dev
- Local:         http://localhost:3000
- Environments: .env
✓ Ready in 1188ms
 GET /auth 200</pre>
<p>Repository: ${esc(meta.fork)}, tag <code>${esc(meta.tag)}</code>. Screenshot E00 shows the owner dashboard of the app in the browser at <code>localhost:3000</code>.</p>
${localShot}
<h3>9.2 Screenshots</h3>
<p>E01 to E61 were taken during the main run (3:20 PM to 3:45 PM) and E63 to E66 at about 7:00 PM. E67 to E75 were taken at about 8:35 PM by repeating the steps of TC-SRC-04, TC-SRC-06, TC-SRC-09, TC-SRC-10, TC-SRC-11 and TC-DSH-09 on the reloaded baseline, to show the parts of those results that the first screenshots do not show. E76 to E78 were taken at about 8:50 PM for the search text added to TC-SRC-07 and for TC-PRD-15 and TC-BAT-26. E62 is a text log: parts 1 to 3 are from 3:40 PM and parts 4 to 8 from 8:22 PM to 8:53 PM.</p>
<div class="evidence">${evHtml}</div>
</div>

</body></html>
`;

writeFileSync(join(here, "report.html"), html);
console.log(`report.html written: ${requirements.length} requirements, ${testCases.length} test cases (${passed} pass, ${failed} fail), ${bugs.length} bugs, ${Object.keys(evidence).length} evidence items`);
