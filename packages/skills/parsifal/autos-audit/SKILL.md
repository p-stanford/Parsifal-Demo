---
name: autos-audit
description: "Audit autos (vehicle transport) carrier invoices through the aiaudit MCP tools (look_up_bill, get_bill_line_items, get_approved_auto_rate, read_invoice, audit_autos_bill). Use to check whether a carrier overcharged for vehicle transport versus the approved tariff, look up approved auto rates, read invoice PDFs, and explain a bill's adjustments."
version: 1.0.0
author: Stanford
license: MIT
platforms: [windows]
metadata:
  parsifal:
    source: relocation-ops/skills
    tags: [relocation, autos, audit, invoice, tariff, mcp]
prerequisites:
  mcp_servers: [aiaudit]
---

# Autos Audit

Use this skill when the user asks Parsifal to audit **autos (vehicle transport)** carrier billing: whether a specific bill was overcharged, what the approved rate for a move should be, what a carrier's invoice actually says, or why a bill was adjusted.

This skill calls the **`aiaudit` MCP server** (register it first — see its integration note). The tools are read-only against the audit data warehouse and the DMMS source system; `read_invoice` and `audit_autos_bill` additionally read the carrier's invoice PDF with Claude. Every figure the tools return is fetched live or read off the invoice — **never invent a rate, amount, or count; if you don't have it, call a tool.**

## When to Use

| User goal | Reach for |
| --- | --- |
| "Was bill X overcharged?" / audit a bill end-to-end | `audit_autos_bill` |
| Bill header facts (carrier, amounts, #autos, was it adjusted?) | `look_up_bill` |
| What the carrier's invoice actually says (vehicle, class, distance, billed rate) | `read_invoice` |
| The approved tariff rate for a carrier + vehicle class + distance | `get_approved_auto_rate` |
| The recorded audit adjustments on a bill (billed vs corrected, per line) | `get_bill_line_items` |

## Tools You Have (MCP server `aiaudit`)

| Tool | Action |
| --- | --- |
| `look_up_bill{bill_id}` | Bill header from DMMS: carrier SCAC + name, client, date, number of autos, billed amount, audited amount, recorded adjustment, and whether an invoice PDF is on file. |
| `get_bill_line_items{bill_id}` | Recorded audit adjustment lines: charge type/category, what the carrier billed (rate + amount), and what the auditor corrected it to. |
| `get_approved_auto_rate{scac, client_id, on_date, vehicle_class, distance_miles}` | The approved AutoRate(s) for that carrier/client on that date, for a vehicle class (`SS1`/`OS2`/`OS3`/`OS4`/`INOP`) and distance. Empty if no tariff is loaded. |
| `read_invoice{bill_id}` | Fetch the invoice PDF and read it: carrier, and per vehicle the class, distance, and billed rate. |
| `audit_autos_bill{bill_id}` | Full audit: read the invoice, verify each vehicle's billed rate against the approved tariff, and report overcharges with evidence, plus the carrier's own recorded adjustment for comparison. |

## Autos Audit Workflow

1. **Start with the bill.** Call `look_up_bill{bill_id}`. Note the carrier (`carrier_scac`), `client_id`, `bill_date`, `nbr_autos`, the billed vs audited amounts, `recorded_adjustment`, and `invoice_pdf_on_file`.

2. **If the question is "was it overcharged?"** and a PDF is on file, call `audit_autos_bill{bill_id}`. It reads the invoice, classifies each vehicle, looks up the approved tariff, and returns per-vehicle `billed_rate` vs `approved_rate` with an `overcharge` and a `predicted_total_overcharge`, alongside `recorded_adjustment`.
   - Report the predicted overcharge **and** how it compares to the human auditor's recorded adjustment.
   - If they disagree, the usual cause is the vehicle class: the invoice's true class (from `read_invoice`) can differ from what was booked. Say so rather than forcing a match.

3. **To inspect the invoice itself**, call `read_invoice{bill_id}` — useful when the user wants the actual vehicle/year/make/model or to confirm the class.

4. **To check a specific rate**, call `get_approved_auto_rate{...}` with the carrier, client, date, vehicle class, and distance. Use the result's `lowest_approved_rate` as the benchmark and cite its `band` and `mode`.

5. **To explain an adjustment already made**, call `get_bill_line_items{bill_id}` and walk the billed-vs-audited lines.

## Reporting Rules

- **Lead with the answer** (overcharged or not, and by how much), then the evidence.
- **Cite**: bill ID, contract ID, the approved rate with its band/mode, and the recorded adjustment.
- **Vehicle classes** are `SS1` (standard/compact), `OS2`/`OS3`/`OS4` (increasingly oversized), `INOP` (non-operational).
- **When data is missing, say so plainly** — it's a real finding, not a failure:
  - *No invoice PDF on file* → you can still report the recorded adjustment from `look_up_bill`/`get_bill_line_items`, but cannot independently verify the rate.
  - *No rate contract loaded for the carrier/client* (`get_approved_auto_rate` returns empty / `contract_id: null`) → say the tariff isn't available to verify against.
- **Never state a figure you did not get from a tool.** No estimating, no rounding from memory.

## Notes

- These tools read a production warehouse with PII. They are read-only; do not attempt writes. The `aiaudit` MCP server must be running on an internal host behind SSO (not a public tunnel).
- `read_invoice`/`audit_autos_bill` require an Anthropic key on the MCP host; if it's absent those tools return an `error` field — fall back to `look_up_bill` + `get_bill_line_items` and tell the user invoice-level verification is unavailable.
