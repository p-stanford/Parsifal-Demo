---
name: lodestar-scrub
description: "Orchestrate Lodestar weekly supplier scrub through the generic relo-mcp verbs (relo_preview, relo_export, relo_drafts, relo_settings_get/set) with source: lodestar. Use for report hygiene, duplicate/overdue move cleanup, per-supplier workbooks, zip packaging, and distribution drafts."
version: 1.0.0
author: Ekko
license: MIT
platforms: [windows]
metadata:
  parsifal:
    source: relocation-ops/skills
    tags: [relocation, lodestar, scrub, mcp]
prerequisites:
  commands: [python]
---

# Lodestar Scrub

Use this skill when the user asks Parsifal to clean a Lodestar supplier report, identify duplicate/old/overdue moves, tune scrub thresholds, export per-supplier and combined workbooks, prepare email drafts with attachments, adjust tool settings, or investigate supplier-report hygiene.

This skill orchestrates the generic `relo_*` verbs against the `lodestar` source. Most verbs are read-only explorers; the official commit step is `relo_export` (scrub). Email drafts from `relo_drafts` produce `.eml` files plus a manifest for human review and sending — they are never auto-sent.

## When to Use

| User goal | Reach for |
| --- | --- |
| Weekly supplier report hygiene, duplicate/old/overdue move cleanup | `relo_preview`, `relo_export` |
| Email drafts with scrubbed workbook attachments | `relo_drafts` |
| Adjust grace days, future-day limits, exclusions, or output locations | `relo_settings_get` / `relo_settings_set` |

## Verbs You Have (source: "lodestar")

| Generic verb | Lodestar action |
| --- | --- |
| `relo_preview` | Analyze the report workbook and return flagged rows + supplier tallies (read-only, no commit). |
| `relo_export` | Commit the scrub: writes per-supplier `.xlsx` files, a combined workbook, and a zip archive. |
| `relo_drafts` | Generate `.eml` attachment drafts and a `draft_manifest.csv`. |
| `relo_settings_get` / `relo_settings_set` | Read or update the Lodestar scrub configuration. |
| `relo_query` | **Not supported** by Lodestar. |
| `relo_overrides` | **Not supported** by Lodestar. |

## Lodestar Weekly Scrub Workflow

1. **Analyze the report** with `relo_preview{source:"lodestar", report:"...", grace_days:..., max_future_days:..., exclude:[...], limit:...}`.  
   Tune `grace_days` and `max_future_days` to match the current policy. Use `exclude` to drop known-good suppliers and `limit` to keep the first review small.

2. **Review flagged rows and per-supplier counts**.  
   Check `flaggedRowCount`, `supplierCount`, and the per-supplier `rows` array. Decide whether the flags are real cleanup candidates or false positives caused by thresholds.

3. **Commit the scrub** with `relo_export{source:"lodestar", report:"...", out:"...", exclude:[...], grace_days:..., max_future_days:..., drafts:true}`.  
   Pass `drafts:true` to include draft rows in the scrub output when needed. The tool returns the `combinedWorkbookPath`, per-supplier files, and `zipPath` — these are the official scrub artifacts. Outputs are suitable for OneDrive sync or email distribution.

4. **Generate email drafts** with `relo_drafts{source:"lodestar", report:"...", out:"...", exclude:[...], grace_days:..., max_future_days:...}`.  
   The tool scrubs the report, creates `.eml` attachment drafts plus a `draft_manifest.csv` in `out`, and returns one final JSON object with `outputDir`, `combinedWorkbookPath`, `zipPath`, `supplierFileCount`, `flaggedRowCount`, `draftCount`, and `draftDir`.

> This sequence is the **default** weekly pattern. The user can change the order or skip steps.

## Lodestar Settings

Use `relo_settings_get{source:"lodestar"}` to read the current Lodestar scrub configuration and `relo_settings_set{source:"lodestar", values:{...}}` to update known keys. Unknown keys are ignored and returned in the `ignored` array.

- **Read**: returns `{"ok": true, "config": {"excluded_keywords": [...], "max_actual_future_days": <int>, "milestone_grace_days": <int>, "output_dir": "..."}}`.
- **Write**: accepts `{"values": {"<key>": <value>, ...}}` and returns `{"ok": true, "updated": ["<key>", ...], "ignored": ["<key>", ...]}`.

Change settings before running a workflow step when defaults need adjustment; otherwise leave them untouched.

## Glossary

| Term | Meaning |
| --- | --- |
| **Report workbook** | The input `.xlsx` file produced by Lodestar. |
| **Flagged row** | A row that violates a scrub rule (duplicate, future date, milestone overdue, etc.). |
| **Milestone-overdue** | A move whose expected milestone date is past the allowed grace window. |
| **Grace days** | Extra days allowed before a milestone is considered overdue (`grace_days`). |
| **Max future days** | Maximum days in the future a date may be without being flagged (`max_future_days`). |
| **Excluded keywords/suppliers** | Supplier names or keywords removed from scrub consideration. |
| **Per-supplier xlsx** | One output workbook per supplier after scrub. |
| **Combined workbook** | A single workbook aggregating all scrubbed supplier sheets. |
| **Zip archive** | The packaged set of per-supplier and combined workbooks. |
| **OneDrive/email distribution** | Moving the `combinedWorkbookPath`/`zipPath` to a shared folder, or using `relo_drafts` to prepare `.eml` attachments. |
| **Email draft** | An `.eml` file produced by `relo_drafts`. It is a draft for human review and sending; the tool never sends email. |

## Investigative Playbooks

Use these as short, repeatable verb sequences. Vary only the arguments called out; everything else stays fixed.

### Which suppliers need the most cleanup this week?

1. `relo_preview{source:"lodestar", report:"..."}` with the default grace window.  
2. Sort suppliers by `rowCount` in the returned `suppliers` array.  
3. Re-run `relo_preview` with tighter thresholds or `exclude` for suppliers already handled.  
4. Commit with `relo_export` when the flagged set is clean enough.

### How do I tune a scrub before committing?

1. `relo_preview{source:"lodestar", report:"...", grace_days:<n>, max_future_days:<m>}`.  
2. If `flaggedRowCount` is too high, increase `grace_days` or `max_future_days`; if too low, decrease them.  
3. Add known-good suppliers to `exclude` to remove noise.  
4. Repeat until the flagged set matches the policy, then run `relo_export` with the same parameters.

### How do I package scrub results for OneDrive or email?

1. `relo_export{source:"lodestar", report:"...", out:"..."}` to produce the combined workbook, per-supplier files, and zip.  
2. Copy or sync the `zipPath` or `combinedWorkbookPath` to the desired OneDrive folder.  
3. Alternatively, run `relo_drafts{source:"lodestar", report:"...", out:"..."}` to create `.eml` drafts with the attachments already included. A human reviews and sends.

## Guardrails

- **Parameterized only.** These tools accept only the documented typed flags. Do not pass free-form SQL or unsupported flags.
- **Lodestar has no query/overrides.** Use `relo_preview` for analysis and `relo_export` for the commit. Row-level overrides are not supported.
- **Report format.** `report` must be a `.xlsx` workbook path.
- **Row caps.** Analysis rows are capped (default `200`, hard maximum `1000`). Iterate with `exclude` or tighter thresholds rather than requesting unlimited results.
- **Read vs. write.** `relo_preview` and `relo_settings_get` are exploration reads. The trustworthy artifacts are the outputs of `relo_export` and `relo_drafts`.
- **Email drafts are drafts only.** `relo_drafts` creates `.eml` files and a manifest. A human must review and send them; the tools never auto-send email.
- **Never invent fields.** Return only the fields the underlying CLI emits. If a field is missing, report it as missing rather than fabricating a value.
