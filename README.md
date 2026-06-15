# CAB Codex Skills

Codex skills for cleaning and refining Fleet Manager CAB exports.

## Skills

- `FM_cab_raw_refine`: refines Fleet Manager CAB raw Excel exports where each CR record is split across two rows.
- `cpq-bmi-customer-fix`: cleans CPQ/BMI CAB CSV exports where duplicate CR ID rows come from multiple pods/customers.

## Install Locally

Copy the skill folders into your Codex skills directory:

```bash
cp -R skills/FM_cab_raw_refine /Users/komarrajusreeharsha/.codex/skills/
cp -R skills/cpq-bmi-customer-fix /Users/komarrajusreeharsha/.codex/skills/
```

## Use With Codex

For raw Fleet Manager Excel sheets, attach or mention the raw `.xlsx` file and ask:

```text
run skill FM_cab_raw_refine with this raw sheet
```

For CPQ/BMI CAB CSV exports, attach or mention the CSV file and ask:

```text
run skill cpq-bmi-customer-fix
```

## FM CAB Raw Refine

Attach or mention the raw `.xlsx` file and ask:

```text
run skill FM_cab_raw_refine with this raw sheet
```

## What It Does

- reads every worksheet in the raw workbook
- merges each row containing a backtick marker with the following CR ID row
- preserves all columns
- removes backtick markers
- writes a refined `.xlsx`
- verifies `backtickMatches: 0`

## Output

Refined workbooks are usually written to:

```text
outputs/refined_sheet/
```

## CPQ/BMI Customer Fix

This skill:

- removes the `Pod Name` column
- groups duplicate rows by exact `CR ID`
- combines distinct customer names with ` | `
- preserves the first row's remaining columns
- preserves `Bug/SR/CX No` as text
- corrects confirmed scientific-notation bug values from `data/bug_sr_cx_fixes.csv`
- reports unresolved scientific-notation bug values instead of guessing

Cleaned CSV files are usually written to:

```text
outputs/cleaned-cab/
```
