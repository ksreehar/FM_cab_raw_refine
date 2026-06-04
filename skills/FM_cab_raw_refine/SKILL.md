---
name: FM_cab_raw_refine
description: Standardize raw CR Excel exports where each record is split across a marker row containing a backtick (`) and the following CR_ID row. Use when Codex is given a raw CR .xlsx sheet and must merge each backtick row with the row below, preserve every column including CR ID, remove marker rows/backticks, verify the result, and provide a refined workbook.
---

# CAB_FM_raw_fix

## Workflow

Use this skill for raw CR workbooks where each logical CR record is split into two worksheet rows:

- The first row contains a backtick marker in one or more cells and the descriptive CR columns.
- The immediately following row contains the associated `CR ID`, usually in column A.
- The refined output must contain one complete row per CR, with all columns retained.

Also use the spreadsheets skill for workbook runtime setup and final verification.

## Standard Merge Rule

For every worksheet in the workbook:

1. Read the used range.
2. Keep the header row as-is.
3. When a row contains the backtick character `` ` ``:
   - Merge it with the next row.
   - For each column, keep the current row value unless it is blank or contains `` ` ``.
   - Fill blank/backtick cells from the following row.
   - Skip the following row after merging.
4. Keep rows that do not contain `` ` `` unchanged.
5. Preserve the full used column span, including trailing columns such as `ZDT Phase`.
6. Export a refined `.xlsx` into `outputs/refined_sheet/`.

Do not simply delete backtick rows. That loses the CR ID values from the following rows.

## Script

Use `scripts/refine_cr_raw_sheet.mjs` for deterministic processing.

Run it from a writable workspace or temp directory with bundled spreadsheet dependencies available. A typical command is:

```bash
ln -sfn <workspace-dependency-node-modules> ./node_modules
<workspace-dependency-node> /path/to/refine_cr_raw_sheet.mjs /path/to/raw.xlsx /path/to/output.xlsx
```

The script resolves `@oai/artifact-tool` from the current working directory, so create the `node_modules` symlink in the directory where the command runs.

## Verification

Before responding to the user:

- Confirm the script summary shows `backtickMatches: 0`.
- Confirm `mergedPairs` matches the expected number of split CR records.
- Inspect the first rows and verify column A contains CR IDs after the header.
- Confirm the output range includes the same columns as the raw sheet.
- Return only the final `.xlsx` artifact link and a concise summary.
