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

    const timeColumns = applyCrDateTimeColumns(outputValues);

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
      }
      if (rowCount > 1) {
        if (timeColumns.startTimeIndex !== -1) {
          const column = columnLetter(timeColumns.startTimeIndex + 1);
          outputSheet.getRange(`${column}2:${column}${rowCount}`).format.numberFormat = "mm/dd/yyyy: hh:mm";
        }
        if (timeColumns.endTimeIndex !== -1) {
          const column = columnLetter(timeColumns.endTimeIndex + 1);
          outputSheet.getRange(`${column}2:${column}${rowCount}`).format.numberFormat = "mm/dd/yyyy: hh:mm";
        }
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
      dateTimeColumnsApplied: timeColumns.appliedRows,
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

function applyCrDateTimeColumns(rows) {
  const header = rows[0] ?? [];
  const crDateIndex = findColumnIndex(header, "CR Date");
  const startTimeIndex = findColumnIndex(header, "Start Time");
  const endTimeIndex = findColumnIndex(header, "End Time");
  let appliedRows = 0;

  if (crDateIndex === -1 || startTimeIndex === -1) {
    return { startTimeIndex, endTimeIndex, appliedRows };
  }

  for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    const crDate = parseCrDate(row[crDateIndex]);
    const startTime = parseTimeOfDay(row[startTimeIndex]);

    if (!crDate || !startTime) continue;

    const startDateTime = dateToExcelSerial(crDate) + timeToExcelFraction(startTime);
    row[startTimeIndex] = startDateTime;

    if (endTimeIndex !== -1) {
      const endTime = parseTimeOfDay(row[endTimeIndex]);
      if (endTime) {
        let endDateTime = dateToExcelSerial(crDate) + timeToExcelFraction(endTime);
        if (endDateTime < startDateTime) {
          endDateTime += 1;
        }
        row[endTimeIndex] = endDateTime;
      }
    }

    appliedRows += 1;
  }

  return { startTimeIndex, endTimeIndex, appliedRows };
}

function findColumnIndex(header, columnName) {
  const normalizedName = normalizeHeader(columnName);
  return header.findIndex((cell) => normalizeHeader(cell) === normalizedName);
}

function normalizeHeader(value) {
  return String(value ?? "").trim().toLowerCase();
}

function parseCrDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return excelSerialDateToDate(value);
  }

  const text = String(value ?? "").trim();
  if (!text) return null;

  const monthNameMatch = text.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4}|\d{2})$/);
  if (monthNameMatch) {
    const [, dayText, monthText, yearText] = monthNameMatch;
    const monthIndex = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(monthText.toLowerCase());
    if (monthIndex === -1) return null;
    const year = normalizeYear(Number(yearText));
    return new Date(year, monthIndex, Number(dayText));
  }

  const slashMatch = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?:\s|$)/);
  if (slashMatch) {
    const [, monthText, dayText, yearText] = slashMatch;
    return new Date(normalizeYear(Number(yearText)), Number(monthText) - 1, Number(dayText));
  }

  return null;
}

function parseTimeOfDay(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return { hours: value.getHours(), minutes: value.getMinutes() };
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    const totalMinutes = Math.round((value % 1) * 24 * 60);
    return { hours: Math.floor(totalMinutes / 60) % 24, minutes: totalMinutes % 60 };
  }

  const text = String(value ?? "").trim();
  const match = text.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!match) return null;

  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3]?.toUpperCase();
  if (meridiem === "PM" && hours < 12) hours += 12;
  if (meridiem === "AM" && hours === 12) hours = 0;
  if (hours > 23 || minutes > 59) return null;
  return { hours, minutes };
}

function normalizeYear(year) {
  return year < 100 ? 2000 + year : year;
}

function excelSerialDateToDate(serial) {
  const epoch = Date.UTC(1899, 11, 30);
  const millis = epoch + Math.floor(serial) * 24 * 60 * 60 * 1000;
  const date = new Date(millis);
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function dateToExcelSerial(date) {
  const epoch = Date.UTC(1899, 11, 30);
  const millis = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.floor((millis - epoch) / (24 * 60 * 60 * 1000));
}

function timeToExcelFraction(time) {
  return (time.hours * 60 + time.minutes) / (24 * 60);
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
