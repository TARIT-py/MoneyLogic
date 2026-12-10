import { suggestCategory } from './categorization.js';
import { inWriteTransaction } from './db.js';

export const expenseCategories = ['Food', 'Travel', 'Education', 'Shopping', 'Entertainment', 'Other'];
export const transactionTypes = ['income', 'expense', 'savings_transfer'];
const allCategories = [...expenseCategories, 'Savings'];
export const unusualExpensePaise = 5_000_000;
const maxPaise = 99_999_999_999;

export class RequestError extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function descriptionKey(text) {
  return text.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

export function validCalendarDate(value) {
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parsePaise(amount) {
  if (typeof amount !== 'number' && typeof amount !== 'string') return null;
  const text = String(amount).trim();
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(text)) return null;
  const [rupees, fraction = ''] = text.split('.');
  const paise = Number(rupees) * 100 + Number(fraction.padEnd(2, '0'));
  return paise > 0 && paise <= maxPaise ? paise : null;
}

export function validateTransaction(input) {
  const errors = {};
  const date = typeof input.transaction_date === 'string' ? input.transaction_date.trim() : input.transaction_date;
  const description = typeof input.description === 'string' ? input.description.trim() : '';
  const amount = parsePaise(input.amount);
  const type = typeof input.transaction_type === 'string' ? input.transaction_type.trim() : input.transaction_type;
  const notes = typeof input.notes === 'string' ? input.notes.trim() : input.notes;
  let category = typeof input.category === 'string' ? input.category.trim() : input.category;

  if (!validCalendarDate(date)) errors.transaction_date = 'Enter a valid date in YYYY-MM-DD format.';
  if (!description || description.length > 160 || description.includes('\0')) {
    errors.description = 'Enter a description of 1 to 160 characters.';
  }
  if (amount === null) errors.amount = 'Enter a positive amount up to 999999999.99 with at most two decimal places.';
  if (!transactionTypes.includes(type)) errors.transaction_type = 'Choose income, expense or savings transfer.';
  if (notes != null && (typeof notes !== 'string' || notes.length > 500 || notes.includes('\0'))) {
    errors.notes = 'Notes must contain at most 500 characters.';
  }

  if (type === 'expense') {
    if (category === '' || category === undefined) category = suggestCategory(description);
    if (category !== null && !expenseCategories.includes(category)) errors.category = 'Choose an expense category or leave it unresolved.';
  } else if (type === 'income' || type === 'savings_transfer') {
    const required = type === 'income' ? 'Other' : 'Savings';
    if (category == null || category === '') category = required;
    if (category !== required) errors.category = 'Choose ' + required + ' for this transaction type.';
  } else if (category != null && category !== '' && !allCategories.includes(category)) {
    errors.category = 'Choose a supported category.';
  }
  if (Object.keys(errors).length) return { errors, transaction: null };

  return {
    errors,
    transaction: {
      transaction_date: date, description, description_key: descriptionKey(description),
      amount_paise: amount, transaction_type: type, category, notes: notes || null,
    },
  };
}

export function warningsFor(transaction, duplicateIds = [], duplicateLines = []) {
  const warnings = [];
  if (duplicateIds.length || duplicateLines.length) {
    warnings.push({ code: 'potential_duplicate', transactionIds: duplicateIds, lines: duplicateLines });
  }
  if (transaction.transaction_type === 'expense') {
    if (transaction.category === null) warnings.push({ code: 'unresolved_category' });
    if (transaction.amount_paise >= unusualExpensePaise) warnings.push({ code: 'large_expense' });
  }
  return warnings;
}

function duplicateKey(transaction) {
  return [transaction.transaction_date, transaction.description_key, transaction.amount_paise, transaction.transaction_type];
}

export function transactionFingerprint(transaction) {
  return JSON.stringify(duplicateKey(transaction));
}

const matchDuplicate = 'transaction_date = ? AND description_key = ? AND amount_paise = ? AND transaction_type = ?';

export function duplicateIdsFor(database, transaction, exclude = 0) {
  return database.prepare('SELECT id FROM transactions WHERE ' + matchDuplicate + ' AND id <> ? ORDER BY id')
    .all(...duplicateKey(transaction), exclude).map(({ id }) => id);
}

const pairKey = (first, second) => first < second ? [first, second] : [second, first];

export function acknowledgeDuplicateMatches(database, id, matches) {
  if (!matches.length) return;
  const insert = database.prepare('INSERT OR IGNORE INTO duplicate_reviews (first_id, second_id) VALUES (?, ?)');
  for (const match of matches) insert.run(...pairKey(id, match));
}

function pendingMatches(database, id, matches) {
  if (!matches.length) return [];
  const review = database.prepare('SELECT 1 FROM duplicate_reviews WHERE first_id = ? AND second_id = ?');
  return matches.filter((match) => !review.get(...pairKey(id, match)));
}

function asPublic(database, transaction, duplicateIds) {
  const { description_key: _key, ...row } = transaction;
  const warnings = warningsFor(transaction, duplicateIds);
  const duplicate = warnings.find(({ code }) => code === 'potential_duplicate');
  if (duplicate) duplicate.reviewed = !pendingMatches(database, transaction.id, duplicateIds).length;
  return { ...row, warnings };
}

export function insertTransaction(database, transaction, source) {
  const { transaction_date, description, description_key, amount_paise, transaction_type, category, notes } = transaction;
  return database.prepare(
    'INSERT INTO transactions (transaction_date, description, description_key, amount_paise, transaction_type, category, notes, source) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *',
  ).get(transaction_date, description, description_key, amount_paise, transaction_type, category, notes, source);
}

export function saveManualTransaction(database, input, id) {
  if (!isRecord(input)) throw new RequestError(400, 'Provide a transaction object.');
  return inWriteTransaction(database, () => {
    const existing = id ? database.prepare('SELECT * FROM transactions WHERE id = ?').get(id) : null;
    if (id && !existing) throw new RequestError(404, 'Transaction not found.');
    if (existing && input.category === undefined && input.transaction_type === existing.transaction_type) {
      input = { ...input, category: existing.category };
    }

    const { errors, transaction } = validateTransaction(input);
    if (!transaction) throw new RequestError(422, 'Check the transaction fields.', { fields: errors });

    const matches = duplicateIdsFor(database, transaction, id);
    const keyChanged = existing && transactionFingerprint(existing) !== transactionFingerprint(transaction);
    if (matches.length && input.confirm_duplicate !== true &&
        (!existing || keyChanged || pendingMatches(database, id, matches).length)) {
      throw new RequestError(409, 'Potential duplicate. Review matching transactions before saving.', {
        warnings: warningsFor(transaction, matches),
      });
    }

    if (!id) {
      const inserted = insertTransaction(database, transaction, 'manual');
      acknowledgeDuplicateMatches(database, inserted.id, matches);
      return asPublic(database, inserted, matches);
    }

    if (keyChanged) database.prepare('DELETE FROM duplicate_reviews WHERE first_id = ? OR second_id = ?').run(id, id);
    const { transaction_date, description, description_key, amount_paise, transaction_type, category, notes } = transaction;
    const updated = database.prepare(
      "UPDATE transactions SET transaction_date = ?, description = ?, description_key = ?, amount_paise = ?, " +
      "transaction_type = ?, category = ?, notes = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? RETURNING *",
    ).get(transaction_date, description, description_key, amount_paise, transaction_type, category, notes, id);
    acknowledgeDuplicateMatches(database, id, matches);
    return asPublic(database, updated, matches);
  });
}

export function deleteTransaction(database, id) {
  if (!database.prepare('DELETE FROM transactions WHERE id = ?').run(id).changes) {
    throw new RequestError(404, 'Transaction not found.');
  }
}

const orderBy = new Map([
  ['date_desc', 'transaction_date DESC, id DESC'], ['date_asc', 'transaction_date ASC, id ASC'],
  ['amount_desc', 'amount_paise DESC, transaction_date DESC, id DESC'],
  ['amount_asc', 'amount_paise ASC, transaction_date DESC, id DESC'],
]);

export function listTransactions(database, query) {
  const { month, type, category, search, sort = 'date_desc', limit } = query;
  const where = [];
  const values = [];
  if (month !== undefined) {
    if (typeof month !== 'string' || !validCalendarDate(month + '-01')) throw new RequestError(400, 'Use YYYY-MM for the month filter.');
    where.push('transaction_date BETWEEN ? AND ?');
    values.push(month + '-01', month + '-31');
  }
  if (type !== undefined) {
    if (!transactionTypes.includes(type)) throw new RequestError(400, 'Invalid transaction type filter.');
    where.push('transaction_type = ?');
    values.push(type);
  }
  if (category !== undefined) {
    if (category === 'unresolved') {
      where.push('category IS NULL');
    } else {
      if (!allCategories.includes(category)) throw new RequestError(400, 'Invalid category filter.');
      where.push('category = ?');
      values.push(category);
    }
  }
  if (search !== undefined) {
    if (typeof search !== 'string' || search.length > 160) throw new RequestError(400, 'Invalid description search.');
    where.push('instr(description_key, ?) > 0');
    values.push(descriptionKey(search));
  }
  if (!orderBy.has(sort)) throw new RequestError(400, 'Invalid sort option.');
  if (limit !== undefined && (typeof limit !== 'string' || !/^[1-9]\d?$/.test(limit))) {
    throw new RequestError(400, 'Limit must be between 1 and 99.');
  }

  const filter = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const sql = 'SELECT * FROM transactions' + filter + ' ORDER BY ' + orderBy.get(sort) + (limit ? ' LIMIT ?' : '');
  if (limit) values.push(Number(limit));
  return database.prepare(sql).all(...values).map((row) => asPublic(database, row, duplicateIdsFor(database, row, row.id)));
}
