#!/usr/bin/env node
// Contrast check for the Pine & brass palette (REDESIGN-1B).
// Reads the CSS custom properties from assets/site.css and measures every text and
// control pair the site uses. Exits 1 if any text pair is under 4.5:1 or any control
// pair (button edges, input borders, focus rings, seat squares) is under 3:1.
// Usage: node scripts/check-contrast.mjs [path/to/site.css]
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const cssPath = process.argv[2] || join(here, "..", "assets", "site.css");
const css = readFileSync(cssPath, "utf8");

// Collect every --name:#hex declaration from the :root block.
const root = css.match(/:root\s*\{([\s\S]*?)\}/);
if (!root) { console.error(`No :root block found in ${cssPath}`); process.exit(2); }
const vars = {};
for (const m of root[1].matchAll(/--([\w-]+)\s*:\s*(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})\b/g)) vars[m[1]] = m[2];

// Every pair the stylesheet uses: [foreground, background, kind, where it appears].
const TEXT = 4.5, CONTROL = 3;
const pairs = [
  // body text and headlines on the three light surfaces
  ["pine", "paper", "text", "headlines, links, nav"],
  ["ink", "paper", "text", "body text"],
  ["slate", "paper", "text", "decks, fine print, footer"],
  ["brass", "paper", "text", "case numbers, filing types, $149, seat count"],
  ["pine", "card", "text", "plan cards, form panel"],
  ["ink", "card", "text", "plan cards, inputs"],
  ["slate", "card", "text", "plan card notes, placeholder text"],
  ["brass", "card", "text", "founding card price, seat count, Withdrawn label"],
  ["pine", "sage", "text", "secondary buttons, founding table column, disabled buttons"],
  ["ink", "sage", "text", "founding table column, filing details"],
  ["slate", "sage", "text", "filing detail labels, preview note, disabled plan choice"],
  ["brass", "sage", "text", "diagram step label on sage"],
  ["pine", "gold", "text", "Reserve buttons"],
  ["pine", "gold-dk", "text", "Reserve buttons on hover"],
  ["pine-dk", "paper", "text", "link hover"],
  ["paper", "pine", "text", "closing band headline and links, chosen plan option"],
  ["sage", "pine", "text", "closing band body text"],
  // non-text controls (WCAG 1.4.11)
  ["pine", "paper", "control", "gold button edge and secondary button edge on paper"],
  ["pine", "card", "control", "button edge on cards"],
  ["gold", "pine", "control", "gold button on the pine closing band"],
  ["slate", "card", "control", "email field border"],
  ["slate", "paper", "control", "form field and plan choice borders"],
  ["brass", "card", "control", "seat squares on the founding card"],
  ["pine", "paper", "control", "focus outline on light surfaces"],
  ["pine", "sage", "control", "focus outline on sage"],
  ["paper", "pine", "control", "focus outline on the pine closing band"],
  ["slate", "sage", "control", "diagram label switch (off)"],
];

const lin = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = hex => {
  let h = hex.slice(1); if (h.length === 3) h = [...h].map(x => x + x).join("");
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

let fail = 0;
console.log(`Contrast check: ${cssPath}`);
console.log(`Variables: ${Object.entries(vars).map(([k, v]) => `--${k} ${v}`).join(", ")}\n`);
for (const [fg, bg, kind, where] of pairs) {
  if (!vars[fg] || !vars[bg]) { console.log(`MISSING  --${fg} on --${bg}: variable not defined`); fail++; continue; }
  const r = ratio(vars[fg], vars[bg]);
  const min = kind === "text" ? TEXT : CONTROL;
  const ok = r >= min;
  if (!ok) fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${kind.padEnd(7)} ${("--" + fg).padEnd(10)} on ${("--" + bg).padEnd(9)} ${r.toFixed(2).padStart(5)}:1 (needs ${min}:1)  ${where}`);
}
console.log(`\n${pairs.length - fail} of ${pairs.length} pairs pass.`);
if (fail) { console.error(`${fail} pair(s) fail WCAG AA.`); process.exit(1); }
