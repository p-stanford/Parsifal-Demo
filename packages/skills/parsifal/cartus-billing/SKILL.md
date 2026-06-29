---
name: cartus-billing
description: "Orchestrate Cartus monthly billing review through the generic relo-mcp verbs (relo_query, relo_preview, relo_overrides, relo_export, relo_drafts, relo_settings_get/set) with source: cartus. Use for invoice classification, row-level include/hold control, official export, email drafts, and fee investigations."
version: 1.0.0
author: Ekko
license: MIT
platforms: [windows]
metadata:
  parsifal:
    source: relocation-ops/skills
    tags: [relocation, cartus, billing, mcp]
prerequisites:
  commands: [python]
---

# Cartus Billing

Use this skill when the user asks Parsifal to review Cartus relocation billing, inspect monthly invoices, classify fees, hold or include specific rows, export official invoice packages, prepare email drafts, adjust tool settings, or investigate fee anomalies across moves.

This skill orchestrates the generic `relo_*` verbs against the `cartus` source. Most verbs are read-only explorers; the official commit steps are `relo_overrides` (updates the persisted month review store) and `relo_export` (produces the official artifact). Email drafts from `relo_drafts` produce `.eml` files for human review and sending — they are never auto-sent.

## When to Use

| User goal | Reach for |
| --- | --- |
| Monthly billing review, invoice classification, or row-level include/hold control | `relo_query`, `relo_preview`, `relo_overrides` |
| Official invoice export for a closed month | `relo_export` |
| Invoice email drafts for finance/ops | `relo_drafts` |
| Adjust thresholds, output locations, or native defaults | `relo_settings_get` / `relo_settings_set` |

## Verbs You Have (source: "cartus")

| Generic verb | Cartus action |
| --- | --- |
| `relo_query` | Return billing rows for a month with optional `status`, `company`, `limit`, and `no_credits` filters. |
| `relo_preview` | Preview the invoice allocation/tally for a month without exporting. |
| `relo_overrides` | Apply per-row include/hold overrides using stable row `id`s from `relo_query`. |
| `relo_export` | Export the official invoice package for the month. |
| `relo_drafts` | Generate `.eml` invoice email drafts and a `draft_manifest.csv`. |
| `relo_settings_get` / `relo_settings_set` | Read or update the Cartus native configuration. |

## Cartus Monthly Billing-Review Workflow

1. **Inspect the month** with `relo_query{source:"cartus", month:"YYYY-MM", ...}`.  
   Use `status`, `company`, and `limit` to narrow the view. Start broad and slice down. Add `no_credits:true` when credit rows are noise. Common company filters include codes `257` and `265`; pass the code or substring as `company`.  
   Review the returned `tally` and `rows` for classifications, counts, and outliers. Each row exposes a stable `id` — the review-store primary key — that you will use for per-row overrides.

2. **Investigate flags** in the rows. Common patterns to look for:  
   - **Duplicates** — same move or invoice appearing more than once.  
   - **Reassigned moves** — a move that changed assignee or entity mid-cycle.  
   - **Late / new charges** — fees posted after the main invoice window.  
   - **Holdback** — retained fees that should not be invoiced yet.  
   - Status outliers or companies with unexpectedly high/low volume.

3. **Hold or include specific rows** with `relo_overrides{source:"cartus", month:"YYYY-MM", overrides:[{id, include}, ...]}`.  
   The `id` must match the `id` field returned by `relo_query`. This updates the persisted month review store directly; it does not re-pull from SQL.  
   Review the response `updated` count and `notFound` list. If `notFound` is non-empty, re-inspect the month — the store may have been rebuilt or the id may be stale.

4. **Re-check the month** with `relo_preview{source:"cartus", month:"YYYY-MM", exclude:[...]}`.  
   Compare the resulting `tally` with the original query tally. Confirm that `excludedMatched` matches what you intended to remove and that the `byEntity` breakdown still looks balanced after the include/hold overrides.

5. **Export only when ready** with `relo_export{source:"cartus", month:"YYYY-MM", ...}`.  
   This is the trustworthy official invoice package. Capture the `manifestPath`, `outputDir`, and invoice counts. Do not treat `relo_query` or `relo_preview` output as the final deliverable.

6. **Generate email drafts** with `relo_drafts{source:"cartus", month:"YYYY-MM", out:"..."}`.  
   The tool writes `.eml` files plus a `draft_manifest.csv` to `out`. Capture `draftCount` and `manifestPath`. These drafts are for human review and sending only.

> This sequence is the **default** monthly pattern. The user can change the order or skip steps.

## Cartus Settings

Use `relo_settings_get{source:"cartus"}` to read the current Cartus native configuration and `relo_settings_set{source:"cartus", values:{...}}` to update known keys. Unknown keys are ignored and returned in the `ignored` array.

- **Read**: returns `{"ok": true, "config": {"<key>": "<value>", ...}}`.
- **Write**: accepts `{"values": {"<key>": "<value>", ...}}` and returns `{"ok": true, "updated": ["<key>", ...], "ignored": ["<key>", ...]}`.

Change settings before running a workflow step when defaults need adjustment; otherwise leave them untouched.

## Glossary

| Term | Meaning |
| --- | --- |
| **id** | The stable per-row identifier returned by `relo_query`. It equals the Cartus review-store primary key and is required for `relo_overrides`. |
| **Fee classification** | The category assigned to a billing row (e.g., transportation, storage, service). |
| **Milestone-overdue** | A move whose expected milestone date is past the allowed grace window. |
| **Reassigned moves** | Moves whose owning entity, assignee, or billing party changed during the period. |
| **Late charges** | Fees posted after the primary invoice window; often require separate approval. |
| **Holdback** | Retained fees that are tracked but intentionally excluded from the current invoice. |
| **Included rows** | Rows that count toward the current invoice. |
| **Excluded rows** | Rows filtered out by status, company, supplier, or threshold arguments. |
| **Billing entity** | The company or legal entity responsible for the invoice line. |
| **No-credits** | Flag (`no_credits:true`) that excludes credit rows from query/preview/export results. |
| **Company 257 / 265** | Common Cartus company-code filters used in `company` substring queries. |
| **Email draft** | An `.eml` file produced by `relo_drafts`. It is a draft for human review and sending; the tool never sends email. |

## Investigative Playbooks

Use these as short, repeatable verb sequences. Vary only the arguments called out; everything else stays fixed.

### Which moves were reassigned or late this month?

1. `relo_query{source:"cartus", month:"YYYY-MM", status:"...", no_credits:true}` — start broad.  
2. Scan `rows` for reassignment indicators or late-charge classification.  
3. If a specific company dominates, re-run with `company:"257"` or `company:"265"` to isolate it.  
4. Use `relo_preview{source:"cartus", exclude:[...]}` if you want to see the month without that company.

### What is the remaining domestic gap?

1. `relo_query{source:"cartus", month:"YYYY-MM"}`.  
2. Filter the returned rows to domestic billing entities and sum the relevant classifications.  
3. Cross-check with `relo_preview` excluding non-domestic entities.  
4. Export only via `relo_export` once the gap is reconciled.

### What if we drop a company?

1. Note the baseline tally from `relo_query`.  
2. `relo_preview{source:"cartus", exclude:["Company A","Company B"]}`.  
3. Compare `tally.excludedMatched`, `byEntity`, and total counts.  
4. If the what-if looks correct, promote it to `relo_export` with the same exclusion list.

### How do I hold a specific row from this month's invoice?

1. `relo_query{source:"cartus", month:"YYYY-MM"}` and locate the row's `id`.  
2. `relo_overrides{source:"cartus", month:"YYYY-MM", overrides:[{"id": "<id>", "include": false}]}` (use `true` to re-include).  
3. `relo_preview` to verify the row no longer contributes to the invoice totals.  
4. `relo_export` when the rest of the month is ready.

## Guardrails

- **Parameterized only.** These tools accept only the documented typed flags. Do not pass free-form SQL, arbitrary paths beyond the report/invoice arguments, or unsupported flags.
- **Month format.** `month` must be `YYYY-MM`.
- **Row caps.** Returned rows are capped (default `200`, hard maximum `1000`). If you need the full population, iterate with status or company filters, not by asking for an unlimited result.
- **Read vs. write.** `relo_query`, `relo_preview`, and `relo_settings_get` are exploration reads. `relo_overrides` updates the review store only. The trustworthy artifact is the output of `relo_export`.
- **Email drafts are drafts only.** `relo_drafts` creates `.eml` files and a manifest. A human must review and send them; the tool never auto-sends email.
- **Use real ids.** `relo_overrides` requires the exact `id` returned by `relo_query`. Do not invent, hash, or guess ids.
- **Never invent fields.** Return only the fields the underlying CLI emits. If a field is missing, report it as missing rather than fabricating a value.
