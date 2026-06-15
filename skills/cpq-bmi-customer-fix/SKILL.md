---
name: cpq-bmi-customer-fix
description: Clean CPQ/BMI CAB CSV exports where duplicate CR ID rows come from multiple pods/customers. Use when Codex needs to remove the Pod Name column, group duplicate CR ID records into one row, pipe-join distinct Customer names, preserve the first row's remaining columns, and return an APEX-loadable CSV/XLSX.
---

# CPQ/BMI Customer Fix

Use this skill for CPQ or BMI CAB/Fleet Manager CSV exports where the same `CR ID` appears on multiple rows because each pod/customer is listed separately.

## Workflow

1. Read the source CSV headers and confirm these columns exist:
   - `CR ID`
   - `Customer`
   - `Pod Name`
2. Run `scripts/fix_cpq_bmi_customer_csv.mjs` against the CSV.
3. The script must:
   - remove the `Pod Name` column completely
   - group rows by exact `CR ID`
   - preserve the first encountered row for every non-customer column
   - combine distinct trimmed `Customer` values in encounter order using ` | `
   - preserve `Bug/SR/CX No` as text and never coerce it to a number
   - correct known `Bug/SR/CX No` scientific-notation values by exact `CR ID` using `data/bug_sr_cx_fixes.csv`
   - support an additional correction map with `--bug-fix-map /path/to/fixes.csv`; the CSV must contain `CR ID` and `Bug/SR/CX No`
   - report any `Bug/SR/CX No` values still present in scientific notation, such as `3.93E+15`, with the affected `CR ID`
   - preserve CSV quoting correctly
4. Create an `.xlsx` version from the cleaned CSV when the user asks for a sheet/workbook. Use the Spreadsheets skill and bundled workspace dependencies for the workbook export.
5. Verify:
   - no `Pod Name` header remains
   - row count is reduced to the number of distinct `CR ID` values
   - no duplicate customer names appear inside a grouped customer list
   - no output `Bug/SR/CX No` values remain in scientific notation when a known correction exists
   - any unresolved scientific-notation `Bug/SR/CX No` values are called out because the full original identifier may already be lost in the source export
   - maximum `Customer` length fits the user's APEX column size when they mention one

## Script Usage

From any writable work directory:

```bash
node /path/to/cpq-bmi-customer-fix/scripts/fix_cpq_bmi_customer_csv.mjs \
  --input /path/to/source.csv \
  --output-dir /path/to/output-dir
```

Optional output basename:

```bash
node /path/to/cpq-bmi-customer-fix/scripts/fix_cpq_bmi_customer_csv.mjs \
  --input /path/to/source.csv \
  --output-dir /path/to/output-dir \
  --basename cleaned_cpq
```

The script writes `<basename>.csv` and prints JSON stats, including source rows, output rows, duplicate rows collapsed, max customer length, and scientific-notation `Bug/SR/CX No` warnings.

## Known Bug/SR/CX Fixes

Keep repeatable fixes in `data/bug_sr_cx_fixes.csv`, not in one-off output files. Add a row when the true bug number is confirmed from another reliable CAB/Fleet Manager export.

Current known fixes:

- `18590560` -> `39310671`
- `18591484` -> `39196442`

Do not invent a bug number by expanding scientific notation such as `3.93E+15` to `3930000000000000`; that creates a displayable number but not the true identifier.

## APEX Report Display Tip

If the user wants readable display in APEX after loading pipe-separated customer values, suggest splitting into rows in the report query instead of relying on HTML/CSS cell wrapping:

```sql
select
    m.cr_id,
    x.lvl as customer_seq,
    trim(regexp_substr(m.customer, '[^|]+', 1, x.lvl)) as customer_name
from master_cab_history m
cross join lateral (
    select level as lvl
    from dual
    connect by level <= regexp_count(m.customer, '\|') + 1
) x
where m.service in ('CPQ', 'BMI')
```

Do not include `order by` in an APEX report source if APEX rejects it; tell the user to sort by `CR_ID` and hidden `CUSTOMER_SEQ` in report settings.
