# System architecture

Express serves the dashboard and the API. SQLite stores admitted transactions, budget allocations, and duplicate-review decisions. The browser renders the server's summaries, budget comparisons, and review notices with the existing design system.

| Component | Responsibility |
| --- | --- |
| src/server.js | HTTP configuration, static assets, API error responses, health check, and budget-threshold configuration |
| src/db.js | SQLite connection, foreign keys, write-ahead logging, and versioned migrations |
| src/transaction-routes.js, src/transactions.js | Transaction routing, validation, CRUD, filtering, and duplicate matching |
| src/categorization.js | Deterministic category rules |
| src/csv-import.js | CSV parsing, validation, preview, and atomic import |
| src/budget.js | Monthly aggregation, budget persistence and analysis, and deterministic observations |
| src/budget-routes.js | Budget routes and allocation ID validation |
| public/budget.js, public/transactions.js, public/csv-import.js | Overview, budget editing, transaction editing, and import review |
| src/ai.js, src/ai-routes.js | Server-only Gemini adapter, configuration validation, and assistant endpoints |
| src/ai-evidence.js, src/ai-output.js | Calculation snapshot, structured output validation, and verified figure references |
| public/ai.js, public/ai-category.js, public/http.js | Assistant conversation, category review, and shared HTTP requests |
| src/reports.js, src/report-routes.js, src/report-pdf.js | Verified monthly snapshot, optional validated Gemini observations, and local PDF generation |
| public/reports.js | Monthly report controls, preview, and download |

## SQLite schema and migration

Database version 1 created the STRICT transactions table. Version 2 adds budgets and duplicate_reviews in a write transaction without rewriting transaction rows. A fresh database applies both versions. The migration is tracked with SQLite user_version.

| Table | Columns and constraints |
| --- | --- |
| transactions | Integer id, calendar transaction_date, description and internal description_key, positive integer amount_paise, transaction_type, category, optional notes, source, created_at and updated_at. Expense categories may be unresolved. Income uses Other, and outgoing savings transfers use Savings. Indexes cover date, filters, and duplicate matching. |
| budgets | Integer id, budget_month in YYYY-MM, category restricted to Food, Travel, Education, Shopping, Entertainment, or Other, and positive integer allocated_amount_paise. UTC timestamps record creation and editing. The UNIQUE constraint on (budget_month, category) both prevents duplicate allocations and indexes month lookups. |
| duplicate_reviews | first_id and second_id form the primary key, with first_id lower than second_id. Both reference transaction IDs with cascading deletion. An index on second_id supports review lookups and deletion. A row records an explicit decision to keep a potential duplicate pair. |

## Monthly calculations

The selected calendar month includes dates from its first day through its final day. Monetary totals and threshold comparisons use exact integer paise. Percentages are derived after summing. The dashboard formats currency to two decimals and percentages to up to two decimals.

| Metric | Formula |
| --- | --- |
| Income | Sum of saved income for the selected month |
| Consumption expenses | Sum of saved expenses, including uncategorised expenses |
| Savings transfers | Sum of saved outgoing savings transfers |
| Spendable balance | Income − consumption expenses − savings transfers |
| Expense ratio and savings transfer rate | Respective amount divided by income × 100 |
| Category share | Category consumption expenses divided by total consumption expenses × 100 |
| Total planned | Sum of the month's allocations |
| Category remaining | Allocation − category actual consumption expenses |
| Category utilisation | Category actual consumption expenses divided by allocation × 100 |
| Unbudgeted spending | Actual expenses in categories without an allocation, plus uncategorised expenses |

A zero denominator yields null. The budget analysis includes all six budgetable categories, and expense breakdown includes a separate uncategorised bucket. A missing allocation has status unbudgeted and null remaining and utilisation. The dashboard uses empty states for absent records and measures. It displays zero for known zero spending when records are present.

The environment variable BUDGET_APPROACHING_PERCENT accepts integers from 1 to 99 and defaults to 80. A category reaches approaching status when its utilisation is at least the configured threshold and lower than 100%. Exact equality between actual and planned gives at-limit status. Over-budget status uses excess actual paise. The calculated observations include the highest named spending category or ties, overruns, unbudgeted and uncategorised spending, savings transfer rate, and spendable balance for the selected month.

## Transaction inclusion and review

- Financial totals use saved, valid transactions. Import previews perform no writes. Incomplete, rejected, and excluded rows do not enter the transaction table or monthly totals. Deletion removes a saved record from subsequent calculations.
- Potential duplicates match date, normalised description, amount, and transaction type. All saved matching transactions count. A user can confirm a match from the manual entry flow or keep selected rows at CSV commit. The application records kept pairs in duplicate_reviews. Matches that predate this migration remain pending until reviewed.
- Duplicate warnings remain visible after confirmation. Changing a matching field clears affected pair decisions, and deleting a transaction removes its decisions. The month is provisional for pending duplicate matches or unresolved expense categories. The large-expense marker at ₹50,000 or higher is advisory and does not create a provisional state by itself.
- A blank expense category uses the existing keyword rules. A single matching category is applied. Multiple matches and no matches leave it unresolved. An explicit category takes precedence.

## HTTP API

| Method and path | Contract |
| --- | --- |
| GET /api/health | Checks SQLite availability. |
| GET /api/summary?month=YYYY-MM | Returns summary totals, category shares, counts, and review indicators. |
| GET /api/budgets?month=YYYY-MM | Lists saved allocations for the month. |
| GET /api/budgets/analysis?month=YYYY-MM | Returns the summary and monthly budget analysis from one SQLite read transaction. |
| POST /api/budgets | Creates an allocation. Supply budget_month, category and allocated_amount in rupees. |
| PUT /api/budgets/:id | Updates an allocation with the same request fields. |
| DELETE /api/budgets/:id | Removes an allocation. |
| GET /api/transactions | Lists transactions. Supports filters month, type, category, search, sort and limit. |
| POST /api/transactions | Creates a validated transaction. |
| PUT, DELETE /api/transactions/:id | Updates or deletes a transaction. |
| POST /api/transactions/import/preview | Validates CSV text or edited review rows. |
| POST /api/transactions/import/commit | Saves reviewed rows atomically using the submitted review token. |
| GET /api/ai/status | Reports local Gemini configuration state. |
| POST /api/ai/assistant | Validates a Gemini interpretation against the selected month's evidence. |
| POST /api/ai/category | Suggests a category without mutating a transaction. |
| GET /api/reports/monthly?month=YYYY-MM | Returns a verified report snapshot and AI configuration status. |
| POST /api/reports/monthly/pdf | Takes month, optional include_ai and profile. Returns a PDF attachment and X-Report-AI status. |

Summary and analysis values ending in _paise are decimal strings so even aggregate totals above JavaScript's safe-integer range are exact. Individual SQLite allocation and transaction responses use integer JSON paise within the per-record safe range. Unknown records return HTTP 404, duplicate allocations return 409, and invalid budget fields return 422. A missing or malformed month query returns 400. Database internals are excluded from user-facing errors.

## Verification and limits

Milestone 3 calculations are covered by automated tests using isolated SQLite files. Tests cover preserved version 1 rows, duplicate-decision lifecycle, exact paise, month boundaries, income-free and expense-free months, budget persistence, the five fixtures, and existing import and transaction features. Chrome checks covered 320, 390, 768, 1024, and 1440 px. [Calculation verification](calculation-verification.md)

The app models recorded activity for a calendar month without an opening balance. Savings transfers are outgoing. The dashboard cannot determine whether fictional records for that month are complete. The import draft lives in the open dialog. Live Sheets sync is outside the prototype.

## Gemini boundary

The assistant calls Gemini only on request. The server reads monthly evidence from the existing calculation engine and validates the model's typed selections before attaching verified amounts. Category requests use the deterministic rules first and can send a fictional expense description only when those rules leave it unresolved. Neither endpoint changes SQLite. Prompt and chat state are kept outside the financial database.

[AI integration, API and failure behaviour](ai-integration.md) · [Prompt evaluation](prompt-engineering-evaluation.md)


## Monthly PDF reporting

The report reads the existing summary and budget analysis in a single SQLite snapshot. The same snapshot supplies any requested Gemini evidence and the PDF. PDFKit renders A4 pages, measure-based tables and horizontal bars for category shares and budget utilisation. The PDF uses INR with Indian digit grouping and includes the month, generation timestamp, review warnings and educational scope. Report generation neither changes database schema nor mutates financial records. The browser preview and download use the same returned bytes.

[Reporting evidence and checklist](final-validation.md) · [Security review](security-and-responsible-ai-audit.md)
