import { createHash } from 'node:crypto';
import { inWriteTransaction } from './db.js';
import {
  acknowledgeDuplicateMatches, duplicateIdsFor, insertTransaction, isRecord, RequestError, transactionFingerprint,
  validateTransaction, warningsFor,
} from './transactions.js';

const headers = ['transaction_date', 'description', 'amount', 'transaction_type', 'category', 'notes'];
const maximumRows = 500;
const maximumBytes = 512 * 1024;

function parseCSV(csv) {
  if (typeof csv !== 'string' || !csv.trim()) throw new RequestError(400, 'Choose a non-empty CSV file.');
  if (Buffer.byteLength(csv) > maximumBytes) throw new RequestError(413, 'CSV files can be at most 512 KB.');
  const text = csv.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');
  const records = [];
  // Each field begins at the current offset. A closing quote must precede a delimiter or EOF.
  const fieldPattern = /(?:"((?:[^"]|"")*)"|([^",\n]*))([,\n]|$)/uy;
  let offset = 0;
  let line = 1;
  let recordLine = line;
  let values = [];
  while (offset < text.length) {
    fieldPattern.lastIndex = offset;
    const field = fieldPattern.exec(text);
    if (!field) throw new RequestError(400, 'Malformed CSV quoting near line ' + line + '.');
    const [, quoted, unquoted, delimiter] = field;
    values.push(quoted === undefined ? unquoted : quoted.replaceAll('""', '"'));
    line += field[0].split('\n').length - 1;
    offset = fieldPattern.lastIndex;
    if (delimiter === ',' && offset < text.length) continue;
    if (delimiter === ',') values.push('');
    if (values.length !== 1 || values[0].trim()) {
      records.push({ line: recordLine, values });
      if (records.length > maximumRows + 1) throw new RequestError(413, 'Import up to 500 rows at a time.');
    }
    values = [];
    recordLine = line;
  }

  const header = records.shift();
  if (!header || header.values.length !== headers.length ||
      headers.some((name, index) => header.values[index].trim() !== name)) {
    throw new RequestError(400, 'The CSV header must be ' + headers.join(',') + '.');
  }
  if (!records.length) throw new RequestError(400, 'The CSV contains a header but no transaction rows.');

  return records.map(({ line: rowLine, values: columns }) => ({
    line: rowLine,
    included: true,
    columnMismatch: columns.length !== headers.length,
    extraColumns: columns.slice(headers.length),
    values: Object.fromEntries(headers.map((name, index) => [name, columns[index] ?? ''])),
  }));
}

function validateDrafts(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > maximumRows) {
    throw new RequestError(400, 'Provide between 1 and 500 preview rows.');
  }

  const lines = new Set();
  return rows.map((row) => {
    if (!isRecord(row) || !isRecord(row.values) || typeof row.included !== 'boolean' ||
        typeof row.columnMismatch !== 'boolean' || !Number.isSafeInteger(row.line) ||
        row.line < 1 || lines.has(row.line)) {
      throw new RequestError(400, 'Invalid CSV preview row. Open the CSV again.');
    }
    lines.add(row.line);
    const extraColumns = row.extraColumns ?? [];
    if (!Array.isArray(extraColumns) || extraColumns.some((value) => typeof value !== 'string') ||
        (!row.columnMismatch && extraColumns.length)) {
      throw new RequestError(400, 'Invalid CSV preview columns. Open the CSV again.');
    }

    const values = Object.fromEntries(headers.map((name) => {
      const value = row.values[name];
      if (typeof value !== 'string' && !(name === 'category' && value === null)) {
        throw new RequestError(400, 'CSV preview values must be text.');
      }
      return [name, value];
    }));
    return { line: row.line, included: row.included, columnMismatch: row.columnMismatch, extraColumns, values };
  });
}

function analyzeRows(database, drafts) {
  const rows = drafts.map((row) => {
    const { errors, transaction } = validateTransaction(row.values);
    if (row.columnMismatch) errors.columns = 'Expected six fields. Review and apply corrections or exclude this row.';
    return { ...row, errors, transaction: row.columnMismatch ? null : transaction };
  });

  const groups = new Map();
  for (const row of rows) {
    if (!row.included || !row.transaction) continue;
    const key = transactionFingerprint(row.transaction);
    const group = groups.get(key) ?? [];
    group.push(row.line);
    groups.set(key, group);
  }

  const summary = { ready: 0, invalid: 0, excluded: 0, flagged: 0 };
  const analyzed = rows.map(({ transaction, ...row }) => {
    const warnings = transaction ? warningsFor(
      transaction,
      duplicateIdsFor(database, transaction),
      (groups.get(transactionFingerprint(transaction)) ?? []).filter((line) => line !== row.line),
    ) : [];

    if (!row.included) {
      summary.excluded += 1;
    } else if (!transaction) {
      summary.invalid += 1;
    } else {
      summary.ready += 1;
      if (warnings.length) summary.flagged += 1;
    }

    return { ...row, resolved_category: transaction?.category ?? null, warnings };
  });
  const reviewToken = createHash('sha256').update(JSON.stringify(analyzed)).digest('hex');

  return { rows: analyzed, summary, reviewToken };
}

export function previewImport(database, input) {
  if (!isRecord(input) || Object.hasOwn(input, 'csv') === Object.hasOwn(input, 'rows')) {
    throw new RequestError(400, 'Provide either a CSV file or edited preview rows.');
  }
  return analyzeRows(database, Object.hasOwn(input, 'csv') ? parseCSV(input.csv) : validateDrafts(input.rows));
}

export function commitImport(database, input) {
  if (!isRecord(input) || typeof input.reviewToken !== 'string') {
    throw new RequestError(400, 'Review and confirm the CSV preview before importing.');
  }

  return inWriteTransaction(database, () => {
    const preview = analyzeRows(database, validateDrafts(input.rows));
    if (input.reviewToken !== preview.reviewToken) {
      throw new RequestError(409, 'The import preview changed. Review the current rows and confirm again.', { preview });
    }
    if (preview.summary.invalid || !preview.summary.ready) {
      throw new RequestError(422, 'Correct or exclude invalid rows and select at least one valid row.', { preview });
    }

    const skipped = [];
    const transactionIds = [];
    let rejected = 0;
    for (const row of preview.rows) {
      if (row.included) {
        const { transaction } = validateTransaction(row.values);
        const inserted = insertTransaction(database, transaction, 'csv');
        acknowledgeDuplicateMatches(database, inserted.id, duplicateIdsFor(database, transaction, inserted.id));
        transactionIds.push(inserted.id);
      } else {
        const invalid = Object.keys(row.errors).length > 0;
        if (invalid) rejected += 1;
        skipped.push({ line: row.line, values: row.values, extraColumns: row.extraColumns, errors: row.errors });
      }
    }
    return {
      summary: {
        successful: transactionIds.length, rejected, flagged: preview.summary.flagged,
        skipped: skipped.length - rejected,
      },
      transactionIds,
      skipped,
    };
  });
}
