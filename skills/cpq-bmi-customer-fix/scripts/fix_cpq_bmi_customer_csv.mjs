import fs from "node:fs/promises";
import path from "node:path";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const value = argv[i + 1];
    if (!value || value.startsWith("--")) {
      args[key] = true;
    } else {
      args[key] = value;
      i += 1;
    }
  }
  return args;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (char === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell !== ""));
}

function escapeCsvValue(value) {
  const text = value == null ? "" : String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function toCsv(rows) {
  return `${rows.map((row) => row.map(escapeCsvValue).join(",")).join("\n")}\n`;
}

function requireColumn(headers, name) {
  const index = headers.indexOf(name);
  if (index === -1) {
    throw new Error(`Expected column not found: ${name}`);
  }
  return index;
}

async function loadBugFixMap(scriptDir, explicitMapPath) {
  const fixes = new Map();
  const paths = [
    path.join(scriptDir, "..", "data", "bug_sr_cx_fixes.csv"),
    explicitMapPath ? path.resolve(explicitMapPath) : null,
  ].filter(Boolean);

  for (const fixPath of paths) {
    let text;
    try {
      text = await fs.readFile(fixPath, "utf8");
    } catch (error) {
      if (fixPath === path.resolve(explicitMapPath || "")) {
        throw error;
      }
      continue;
    }

    const fixRows = parseCsv(text);
    if (fixRows.length === 0) continue;

    const fixHeaders = fixRows[0];
    const fixCrIdIndex = requireColumn(fixHeaders, "CR ID");
    const fixBugIndex = requireColumn(fixHeaders, "Bug/SR/CX No");

    for (const row of fixRows.slice(1)) {
      const crId = (row[fixCrIdIndex] ?? "").trim();
      const bug = (row[fixBugIndex] ?? "").trim();
      if (crId && bug) {
        fixes.set(crId, bug);
      }
    }
  }

  return fixes;
}

const args = parseArgs(process.argv.slice(2));
if (!args.input || !args["output-dir"]) {
  console.error("Usage: node fix_cpq_bmi_customer_csv.mjs --input source.csv --output-dir out [--basename name] [--bug-fix-map fixes.csv]");
  process.exit(2);
}

const inputPath = path.resolve(args.input);
const outputDir = path.resolve(args["output-dir"]);
const basename = args.basename || `${path.basename(inputPath, path.extname(inputPath))}_cleaned`;
const outputPath = path.join(outputDir, `${basename}.csv`);
const scriptDir = path.dirname(new URL(import.meta.url).pathname);

await fs.mkdir(outputDir, { recursive: true });
const bugFixes = await loadBugFixMap(scriptDir, args["bug-fix-map"]);

const sourceText = await fs.readFile(inputPath, "utf8");
const rows = parseCsv(sourceText);
if (rows.length === 0) {
  throw new Error("Source CSV is empty.");
}

const headers = rows[0];
const crIdIndex = requireColumn(headers, "CR ID");
const customerIndex = requireColumn(headers, "Customer");
const podIndex = requireColumn(headers, "Pod Name");
const bugSrCxIndex = headers.indexOf("Bug/SR/CX No");
const outputHeaders = headers.filter((_, index) => index !== podIndex);
const grouped = new Map();
const scientificNotationBugSrCx = new Map();
const correctedBugSrCx = new Map();
const unresolvedScientificNotationBugSrCx = new Map();

function looksLikeScientificNotation(value) {
  return /^[+-]?\d+(?:\.\d+)?e[+-]?\d+$/i.test(value.trim());
}

for (const row of rows.slice(1)) {
  const normalized = headers.map((_, index) => row[index] ?? "");
  const crId = normalized[crIdIndex];
  const customer = normalized[customerIndex].trim();
  const bugSrCx = bugSrCxIndex === -1 ? "" : normalized[bugSrCxIndex].trim();

  if (bugSrCxIndex !== -1 && bugFixes.has(crId) && normalized[bugSrCxIndex] !== bugFixes.get(crId)) {
    const corrected = bugFixes.get(crId);
    correctedBugSrCx.set(`${crId}\u0000${normalized[bugSrCxIndex]}\u0000${corrected}`, {
      crId,
      from: normalized[bugSrCxIndex],
      to: corrected,
    });
    normalized[bugSrCxIndex] = corrected;
  }

  const outputBugSrCx = bugSrCxIndex === -1 ? "" : normalized[bugSrCxIndex].trim();

  if (bugSrCx && looksLikeScientificNotation(bugSrCx)) {
    if (!scientificNotationBugSrCx.has(crId)) {
      scientificNotationBugSrCx.set(crId, new Set());
    }
    scientificNotationBugSrCx.get(crId).add(bugSrCx);
  }

  if (outputBugSrCx && looksLikeScientificNotation(outputBugSrCx)) {
    if (!unresolvedScientificNotationBugSrCx.has(crId)) {
      unresolvedScientificNotationBugSrCx.set(crId, new Set());
    }
    unresolvedScientificNotationBugSrCx.get(crId).add(outputBugSrCx);
  }

  if (!grouped.has(crId)) {
    grouped.set(crId, {
      row: normalized,
      customers: [],
      customerKeys: new Set(),
    });
  }

  const record = grouped.get(crId);
  if (customer && !record.customerKeys.has(customer)) {
    record.customers.push(customer);
    record.customerKeys.add(customer);
  }
}

const outputRows = [outputHeaders];
const customerLengths = [];

for (const record of grouped.values()) {
  const out = record.row.slice();
  out[customerIndex] = record.customers.join(" | ");
  customerLengths.push(out[customerIndex].length);
  outputRows.push(out.filter((_, index) => index !== podIndex));
}

await fs.writeFile(outputPath, toCsv(outputRows), "utf8");

console.log(JSON.stringify({
  inputPath,
  outputPath,
  sourceRows: rows.length - 1,
  outputRows: outputRows.length - 1,
  distinctCrIds: grouped.size,
  duplicateRowsCollapsed: rows.length - outputRows.length,
  removedColumn: "Pod Name",
  maxCustomerLength: customerLengths.length ? Math.max(...customerLengths) : 0,
  correctedBugSrCx: Array.from(correctedBugSrCx.values()),
  scientificNotationBugSrCx: Array.from(scientificNotationBugSrCx.entries()).map(([crId, values]) => ({
    crId,
    values: Array.from(values),
  })),
  unresolvedScientificNotationBugSrCx: Array.from(unresolvedScientificNotationBugSrCx.entries()).map(([crId, values]) => ({
    crId,
    values: Array.from(values),
  })),
}));
