#!/usr/bin/env node
// Pre-publish docket check (REDESIGN-1B).
// Collects every docket number (CZ-2026-060, CB-2026-095 and the like) on the public pages,
// then compares each one with its current status in a JSON status file:
//   DOCKET_STATUS_FILE=/path/to/status.json node scripts/check-dockets.mjs [--strict]
// The status file maps docket numbers to statuses, e.g. {"CB-2026-095":"withdrawn","CZ-2026-060":"heard"}.
//
// It exits 1 when a page shows a withdrawn or otherwise changed case (withdrawn, continued,
// deferred, postponed, tabled, rescheduled, removed) and the record that shows it lacks the
// matching label, or when a record's data-status attribute disagrees with the status file.
// Statuses that need no label: scheduled, filed, pending, active, open, heard, approved,
// denied, approved with conditions, decided, ok.
// With --strict it also exits 1 for docket numbers that are missing from the status file.
// If DOCKET_STATUS_FILE is unset, it prints the docket list and "status file not provided"
// and exits 0, so CI is not blocked. MAIN supplies the status file before publishing.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const STRICT = process.argv.includes("--strict");
const DOCKET = /\b[A-Z]{2,3}-\d{4}-\d{2,4}\b/g;
const SKIP_DIRS = new Set([".git", "node_modules", "scripts", "assets"]);
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const RAW = new Set(["script", "style"]);
const SPOKEN_ATTRS = ["alt", "aria-label", "title", "content", "placeholder"];
const RECORD = ["li", "tr", "figure", "details", "article"];
const FALLBACK = ["p", "dd", "td", "figcaption", "div", "section", "head", "main", "body"];

// ---------- a small, forgiving HTML tree builder (no dependencies) ----------
const decode = s => s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");
function parse(html) {
  const doc = { tag: "#doc", attrs: {}, kids: [], parent: null };
  let cur = doc, i = 0;
  const tagRe = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/?([a-zA-Z][\w-]*)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/gi;
  let m;
  while ((m = tagRe.exec(html))) {
    if (m.index > i) cur.kids.push({ text: decode(html.slice(i, m.index)), parent: cur });
    i = tagRe.lastIndex;
    if (!m[1]) continue; // comment or doctype
    const name = m[1].toLowerCase();
    if (m[0][1] === "/") { // closing tag: pop to the matching open element, if any
      let n = cur; while (n && n.tag !== name) n = n.parent;
      if (n && n.parent) cur = n.parent;
      continue;
    }
    const attrs = {};
    for (const a of (m[2] || "").matchAll(/([^\s=>\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? "");
    const node = { tag: name, attrs, kids: [], parent: cur };
    cur.kids.push(node);
    if (RAW.has(name)) { // skip script and style bodies
      const end = html.toLowerCase().indexOf(`</${name}`, i);
      i = end < 0 ? html.length : end; tagRe.lastIndex = i; continue;
    }
    if (!VOID.has(name) && !m[3]) cur = node;
  }
  if (i < html.length) cur.kids.push({ text: decode(html.slice(i)), parent: cur });
  return doc;
}
const textOf = n => n.text != null ? n.text : n.kids.map(textOf).join(" ");
const closest = (n, pred) => { for (let p = n; p; p = p.parent) if (p.tag && pred(p)) return p; return null; };
function* walk(n) { yield n; if (n.kids) for (const k of n.kids) yield* walk(k); }

// ---------- collect dockets from the public pages ----------
function pages(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (!SKIP_DIRS.has(name)) out.push(...pages(p)); }
    else if (name.endsWith(".html")) out.push(p);
  }
  return out.sort();
}
const found = []; // {docket, page, el, where}
const files = pages(ROOT);
for (const file of files) {
  const page = "/" + relative(ROOT, file).replace(/index\.html$/, "");
  const doc = parse(readFileSync(file, "utf8"));
  for (const n of walk(doc)) {
    const hits = [];
    if (n.text != null) for (const d of n.text.match(DOCKET) || []) hits.push([d, n.parent, "text"]);
    else if (n.tag) for (const a of SPOKEN_ATTRS) for (const d of (n.attrs[a] || "").match(DOCKET) || []) hits.push([d, n, `${n.tag}[${a}]`]);
    for (const [docket, el, where] of hits) found.push({ docket, page, el, where });
  }
}

const recordFor = (el, docket) =>
  closest(el, p => p.attrs["data-docket"] === docket) ||
  closest(el, p => RECORD.includes(p.tag)) ||
  closest(el, p => FALLBACK.includes(p.tag)) || el;

const byDocket = new Map();
for (const f of found) { if (!byDocket.has(f.docket)) byDocket.set(f.docket, []); byDocket.get(f.docket).push(f); }
const dockets = [...byDocket.keys()].sort();

console.log(`Docket check: ${files.length} pages scanned; ${found.length} mentions of ${dockets.length} docket numbers on ${new Set(found.map(f => f.page)).size} of them.`);
for (const d of dockets) console.log(`  ${d}  ${[...new Set(byDocket.get(d).map(f => f.page))].join(", ")}`);

const statusFile = process.env.DOCKET_STATUS_FILE;
if (!statusFile) { console.log("\nstatus file not provided"); process.exit(0); }

let status;
try { status = JSON.parse(readFileSync(statusFile, "utf8")); }
catch (e) { console.error(`\nCould not read DOCKET_STATUS_FILE (${statusFile}): ${e.message}`); process.exit(2); }
const norm = s => String(s).trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
const statusOf = Object.fromEntries(Object.entries(status).map(([k, v]) => [k.trim().toUpperCase(), norm(v)]));

const NO_LABEL = new Set(["scheduled", "filed", "pending", "active", "open", "on agenda", "heard", "approved", "denied", "approved with conditions", "decided", "ok"]);
const labelFor = s =>
  /withdrawn/.test(s) ? "Withdrawn" : /continu|carried|held over/.test(s) ? "Continued" : /defer/.test(s) ? "Deferred" :
  /postpon/.test(s) ? "Postponed" : /tabled/.test(s) ? "Tabled" : /resched/.test(s) ? "Rescheduled" :
  /remov|struck/.test(s) ? "Removed" : s.replace(/\b\w/g, c => c.toUpperCase());
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

console.log(`\nStatus file: ${statusFile} (${Object.keys(statusOf).length} entries)`);
let problems = 0, missing = 0;
for (const d of dockets) {
  const st = statusOf[d];
  for (const f of byDocket.get(d)) {
    const rec = recordFor(f.el, d);
    const recText = textOf(rec).replace(/\s+/g, " ");
    const shown = rec.attrs["data-status"] ? norm(rec.attrs["data-status"]) : null;
    const at = `${f.page} <${rec.tag}> via ${f.where}`;
    if (st == null) { missing++; console.log(`${STRICT ? "FAIL" : "WARN"}  ${d}  not in status file  (${at})`); continue; }
    if (shown && (NO_LABEL.has(shown) ? !NO_LABEL.has(st) : labelFor(shown) !== labelFor(st))) { problems++; console.log(`FAIL  ${d}  page marks it "${shown}", status file says "${st}"  (${at})`); continue; }
    if (NO_LABEL.has(st)) {
      if (/\bwithdrawn\b/i.test(recText)) console.log(`WARN  ${d}  status "${st}" but the record mentions "withdrawn"  (${at})`);
      else console.log(`OK    ${d}  ${st}  (${at})`);
      continue;
    }
    const label = labelFor(st);
    if (new RegExp(`\\b${esc(label)}\\b`, "i").test(recText)) console.log(`OK    ${d}  ${st}, labeled "${label}"  (${at})`);
    else { problems++; console.log(`FAIL  ${d}  is "${st}" but the record has no "${label}" label  (${at})`); }
  }
}
const failed = problems + (STRICT ? missing : 0);
console.log(`\n${failed ? `${failed} problem(s) found. Do not publish until each page matches the status file.` : "All docket labels match the status file."}${missing && !STRICT ? ` ${missing} mention(s) not in the status file (warning only; use --strict to fail).` : ""}`);
process.exit(failed ? 1 : 0);
