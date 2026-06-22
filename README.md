# CAB Codex Skills

Codex skills for cleaning and refining Fleet Manager CAB exports.

## Skills

- `FM_cab_raw_refine`: refines Fleet Manager CAB raw Excel exports where each CR record is split across two rows.

## Install Locally

Copy the skill folders into your Codex skills directory:

```bash
cp -R skills/FM_cab_raw_refine /Users/komarrajusreeharsha/.codex/skills/
```

## Use With Codex

For raw Fleet Manager Excel sheets, attach or mention the raw `.xlsx` file and ask:

```text
run skill FM_cab_raw_refine with this raw sheet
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
