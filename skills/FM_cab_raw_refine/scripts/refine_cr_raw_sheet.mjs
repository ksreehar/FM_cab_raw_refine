#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";

const [inputPathArg, outputPathArg] = process.argv.slice(2);

if (!inputPathArg || !outputPathArg) {
  console.error("Usage: refine_cr_raw_sheet.mjs <input.xlsx> <output.xlsx>");
  process.exit(2);
}

const inputPath = path.resolve(inputPathArg);
const outputPath = path.resolve(outputPathArg);
const requireFromCwd = createRequire(path.join(process.cwd(), "package.json"));
const artifactToolPath = requireFromCwd.resolve("@oai/artifact-tool");
const { FileBlob, SpreadsheetFile, Workbook } = await import(artifactToolPath);

try {
  await main();
} catch (error) {
  console.error("REFINE_CR_RAW_SHEET_ERROR");
  console.error(error?.message ?? error);
  console.error(error?.stack?.split("\n").slice(0, 8).join("\n") ?? "");
  process.exit(1);
}

async function main() {
  const input = await FileBlob.load(inputPath);
  const sourceWorkbook = await SpreadsheetFile.importXlsx(input);
  const outputWorkbook = Workbook.create();
  const summary = [];

  for (const sourceSheet of sourceWorkbook.worksheets.items) {
    const used = sourceSheet.getUsedRange();
    const values = normalizeRows(used.values, used.columnCount);
    const outputValues = [];
    let mergedPairs = 0;
    let orphanBacktickRows = 0;

    for (let rowIndex = 0; rowIndex < values.length; rowIndex += 1) {
      const row = values[rowIndex];
      if (!rowContainsBacktick(row)) {
        outputValues.push(row);
        continue;
      }

      const nextRow = values[rowIndex + 1];
      if (!nextRow) {
        orphanBacktickRows += 1;
        outputValues.push(row.map(cleanBacktickCell));
        continue;
      }

      outputValues.push(mergeBacktickPair(row, nextRow));
      mergedPairs += 1;
      rowIndex += 1;
    }

    const outputSheet = outputWorkbook.worksheets.add(sourceSheet.name);
    const rowCount = Math.max(outputValues.length, 1);
    const columnCount = Math.max(maxColumnCount(outputValues), used.columnCount, 1);
    const rangeAddress = `A1:${columnLetter(columnCount)}${rowCount}`;
    outputSheet.getRange(rangeAddress).values = normalizeRows(outputValues, columnCount);

    if (outputValues.length > 0) {
      const header = outputSheet.getRange(`A1:${columnLetter(columnCount)}1`);
      header.format.fill = "#1F4E78";
      header.format.font = { bold: true, color: "#FFFFFF" };

      if (rowCount > 1 && columnCount >= 3) {
        outputSheet.getRange(`B2:B${rowCount}`).format.numberFormat = "mm/dd/yyyy";
        outputSheet.getRange(`C2:C${rowCount}`).format.numberFormat = "h:mm AM/PM";
      }
      if (rowCount > 1 && columnCount >= 17) {
        outputSheet.getRange(`Q2:Q${rowCount}`).format.numberFormat = "mm/dd/yyyy hh:mm";
      }

      header.format.autofitColumns();
      outputSheet.getRange(rangeAddress).format.autofitRows();
      outputSheet.freezePanes.freezeRows(1);
    }

    summary.push({
      sheet: sourceSheet.name,
      sourceRange: used.address,
      originalRows: values.length,
      originalColumns: used.columnCount,
      mergedPairs,
      orphanBacktickRows,
      refinedRows: outputValues.length,
      refinedColumns: columnCount,
      refinedRange: rangeAddress,
      firstDataCrId: outputValues[1]?.[0] ?? null,
    });
  }

  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  const exported = await SpreadsheetFile.exportXlsx(outputWorkbook);
  await exported.save(outputPath);

  const refinedInput = await FileBlob.load(outputPath);
  const refinedWorkbook = await SpreadsheetFile.importXlsx(refinedInput);
  const backtickMatches = await refinedWorkbook.inspect({
    kind: "match",
    searchTerm: "`",
    options: { maxResults: 100 },
    summary: "verify no backticks remain",
  });
  const backtickMatchCount = countMatchRows(backtickMatches.ndjson);

  console.log(JSON.stringify({
    inputPath,
    outputPath,
    summary,
    backtickMatches: backtickMatchCount,
  }, null, 2));
}

function mergeBacktickPair(row, nextRow) {
  const width = Math.max(row.length, nextRow.length);
  const merged = [];
  for (let colIndex = 0; colIndex < width; colIndex += 1) {
    const currentValue = cleanBacktickCell(row[colIndex]);
    const nextValue = nextRow[colIndex] ?? null;
    merged.push(currentValue ?? nextValue ?? null);
  }
  return merged;
}

function cleanBacktickCell(cell) {
  return String(cell ?? "").includes("`") ? null : cell ?? null;
}

function rowContainsBacktick(row) {
  return row.some((cell) => String(cell ?? "").includes("`"));
}

function normalizeRows(rows, columnCount) {
  return rows.map((row) => {
    const normalized = [...row];
    while (normalized.length < columnCount) normalized.push(null);
    return normalized;
  });
}

function maxColumnCount(rows) {
  return rows.reduce((max, row) => Math.max(max, row.length), 0);
}

function countMatchRows(ndjson) {
  return ndjson
    .split("\n")
    .filter((line) => line.trim().startsWith('{"kind":"match"'))
    .length;
}

function columnLetter(columnNumber) {
  let n = columnNumber;
  let s = "";
  while (n > 0) {
    const mod = (n - 1) % 26;
    s = String.fromCharCode(65 + mod) + s;
    n = Math.floor((n - mod) / 26);
  }
  return s;
}
