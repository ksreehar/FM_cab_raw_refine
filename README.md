# FM CAB Raw Refine

Codex skill for refining Fleet Manager CAB raw Excel exports where each CR record is split across two rows.

## Skill Name

```text
FM_cab_raw_refine
```

## Install Locally

Copy the skill folder into your Codex skills directory:

```bash
cp -R skills/FM_cab_raw_refine /Users/komarrajusreeharsha/.codex/skills/
```

## Use With Codex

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
