# waitlist

The Parsed Agendas waitlist site: plain HTML pages, one stylesheet (`assets/site.css`) and one script (`assets/site.js`). Fonts are self-hosted in `assets/fonts` (Source Serif 4 and Source Sans 3, SIL Open Font License), so the pages make no Google Fonts requests.

## Checks to run before publishing

Both scripts need only Node 18 or later and have no dependencies.

### Contrast check

```sh
node scripts/check-contrast.mjs
```

It reads the color variables in the `:root` block of `assets/site.css` and measures every text and control pair the site uses. It exits with status 1 if any text pair is under 4.5:1 or any control pair (button edges, input borders, focus outlines, seat squares) is under 3:1. When you add a new color or a new pairing, add it to the `pairs` list in the script.

### Docket check

```sh
DOCKET_STATUS_FILE=/path/to/docket-status.json node scripts/check-dockets.mjs
```

It collects every docket number (such as `CZ-2026-060` or `CB-2026-095`) from the text, `alt`, `title` and `aria-label` attributes and meta descriptions of every public page. It then compares each one with the status file, a JSON object that maps docket numbers to their current status:

```json
{"CB-2026-095": "withdrawn", "CB-2026-100": "withdrawn", "CZ-2026-060": "denied"}
```

- A case whose status is withdrawn, continued, deferred, postponed, tabled, rescheduled or removed must carry the matching label ("Withdrawn", "Continued" and so on) in the same record: the list item, table row, figure or expandable details block that shows the docket number.
- If a record has a `data-status` attribute, it must agree with the status file.
- Scheduled, filed, pending, heard, approved, denied and decided cases need no label.
- The script exits with status 1 on any mismatch. Docket numbers missing from the status file only print a warning, unless you add `--strict`.
- If `DOCKET_STATUS_FILE` is not set, the script prints the docket list and "status file not provided" and exits with status 0, so CI is not blocked. MAIN supplies the status file before each publish.

To mark a case as withdrawn on a page, add the label inside its record, as the sample brief does:

```html
<li class="withdrawn" data-docket="CB-2026-095" data-status="withdrawn">… <span class="flag">Withdrawn</span></li>
```
