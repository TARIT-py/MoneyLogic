import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function inWriteTransaction(database, write) {
  database.exec('BEGIN IMMEDIATE');
  try {
    const result = write();
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function migrate(database) {
  inWriteTransaction(database, () => {
    const { user_version: version } = database.prepare('PRAGMA user_version').get();
    if (version < 0 || version > 2) throw new Error('Unsupported database schema version: ' + version);

    if (version === 0) database.exec(`
      CREATE TABLE transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        transaction_date TEXT NOT NULL CHECK (
          transaction_date >= '0001-01-01'
          AND date(transaction_date, '+0 days') IS transaction_date
        ),
        description TEXT NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 160),
        description_key TEXT NOT NULL CHECK (length(description_key) > 0),
        amount_paise INTEGER NOT NULL CHECK (amount_paise BETWEEN 1 AND 99999999999),
        transaction_type TEXT NOT NULL CHECK (transaction_type IN ('income', 'expense', 'savings_transfer')),
        category TEXT CHECK (
          (transaction_type = 'expense' AND (category IS NULL OR category IN
            ('Food', 'Travel', 'Education', 'Shopping', 'Entertainment', 'Other')))
          OR (transaction_type = 'income' AND category IS 'Other')
          OR (transaction_type = 'savings_transfer' AND category IS 'Savings')
        ),
        notes TEXT CHECK (length(notes) <= 500),
        source TEXT NOT NULL CHECK (source IN ('manual', 'csv')),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      ) STRICT;
      CREATE INDEX transactions_date_idx ON transactions (transaction_date DESC, id DESC);
      CREATE INDEX transactions_filter_idx ON transactions (transaction_type, category, transaction_date);
      CREATE INDEX transactions_duplicate_idx ON transactions
        (transaction_date, description_key, amount_paise, transaction_type);
      PRAGMA user_version = 1;
    `);
    if (version < 2) database.exec(`
      CREATE TABLE budgets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        budget_month TEXT NOT NULL CHECK (
          length(budget_month) = 7 AND budget_month >= '0001-01'
          AND date(budget_month || '-01', '+0 days') IS (budget_month || '-01')
        ),
        category TEXT NOT NULL CHECK (category IN ('Food', 'Travel', 'Education', 'Shopping', 'Entertainment', 'Other')),
        allocated_amount_paise INTEGER NOT NULL CHECK (allocated_amount_paise BETWEEN 1 AND 99999999999),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        UNIQUE (budget_month, category)
      ) STRICT;
      CREATE TABLE duplicate_reviews (
        first_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
        second_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
        CHECK (first_id < second_id),
        PRIMARY KEY (first_id, second_id)
      ) STRICT;
      CREATE INDEX duplicate_reviews_second_idx ON duplicate_reviews (second_id);
      PRAGMA user_version = 2;
    `);
  });
}

export function openDatabase(databasePath) {
  mkdirSync(dirname(databasePath), { recursive: true });
  const database = new DatabaseSync(databasePath, { enableForeignKeyConstraints: true });

  try {
    database.exec('PRAGMA busy_timeout = 5000');
    database.exec('PRAGMA journal_mode = WAL');
    migrate(database);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}
