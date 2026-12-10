# AI-Based Financial Literacy & Budget Planning Assistant

A B.Tech CSE project for Case Study 46 of AI Tools & Prompt Engineering. The application uses fictional data to help students and young professionals understand expenses, savings, and monthly budgets.

## MoneyLogic Live Demonstration

**[Open the local MoneyLogic dashboard](http://127.0.0.1:3000/)**

Use the full application to enter or import transactions and view Gemini analysis. The link opens the dashboard on your computer while its local server is running. See [local setup instructions](#run-the-complete-application-locally).

## Milestone 5

The financial overview reads monthly income, consumption expenses, savings transfers, and remaining spendable balance from SQLite. The expense chart shows category totals and their share of consumption. Use the month picker or its arrow buttons to change the dashboard and recent activity. The full transaction table retains its own filters.

Under **Budget Planning**, select **Set limit** beside a category to create an allocation for the selected month. **Edit** changes the allocation, and **Delete** removes it after confirmation. The table shows planned and actual spending, remaining funds, utilisation, and any warnings.

The transaction workspace supports adding, editing, deleting, filtering, searching, sorting, and reviewing transactions from a CSV. The Gemini assistant answers fictional monthly questions using verified evidence and profile-specific educational guidance. The transaction editor can request a reviewable category suggestion when the existing rules cannot decide. The reports workspace generates a downloadable monthly PDF from verified figures, with optional Gemini observations when available.

## Stack and prerequisites

- Node.js 24.x and npm
- Express 5 for the local HTTP server
- HTML, CSS, and vanilla JavaScript for the dashboard
- PDFKit for local PDF generation
- SQLite through Node's built-in node:sqlite
- Google Gen AI SDK for optional server-side Gemini requests
- A modern browser

## Run the complete application locally

From the project folder, run:

    npm ci
    npm start

Open [the local dashboard](http://127.0.0.1:3000) and choose **Transactions**. Stop the server with Ctrl+C. The core dashboard works without a Gemini key. It creates the SQLite file and applies any pending schema migration on startup.

The optional .env file is loaded on startup. Run cp .env.example .env and edit the file to override the defaults.

| Variable | Default | Purpose |
| --- | --- | --- |
| HOST | 127.0.0.1 | Local bind address |
| PORT | 3000 | HTTP port. Use 0 to have the operating system assign a port. |
| DB_PATH | data/finance.sqlite | SQLite file. Relative paths resolve from the project root. |
| BUDGET_APPROACHING_PERCENT | 80 | Whole-number utilisation threshold from 1 to 99 for the approaching-limit warning. |
| GEMINI_API_KEY | Unset | Server-only Gemini credential |
| GEMINI_MODEL | Unset | Explicit Gemini text model. The example uses gemini-3.5-flash-lite. |
| GEMINI_TIMEOUT_MS | 20000 | Provider timeout in milliseconds |

GET /api/health returns HTTP 200 when the SQLite query succeeds and HTTP 503 if it fails.

## Import a CSV

1. In Google Sheets, export the active tab as a CSV. Use the six columns below, in this order. Use plain-text date and amount cells if Sheets would otherwise format them.
2. In the transaction panel, choose **Import CSV**, select the file, and click **Preview CSV**.
3. Select **Edit row** to correct invalid entries. To save the complete rows immediately, uncheck the invalid rows or select **Exclude invalid rows**.
4. Review potential duplicates. Keep the rows selected to import both, or deselect the copy you have confirmed is a duplicate. A duplicate already in the database can be removed from the transaction list using **Delete**.
5. Select **Confirm import**. The summary shows imported, rejected, flagged, and skipped rows. Rejected rows are invalid rows you excluded. Skipped rows are valid rows you excluded. Flagged rows are included rows that were saved with one or more warnings.

    transaction_date,description,amount,transaction_type,category,notes
    2026-12-01,Grocery shopping,800.50,expense,,Weekly groceries
    2026-12-02,College allowance,15000,income,Other,
    2026-12-03,Savings transfer,2000,savings_transfer,Savings,Monthly savings

- Use UTF-8 CSV with up to 500 data rows and 512 KB per file. Quote fields containing commas, quotes, or line breaks. Double a quote inside a quoted field.
- Dates must be real calendar dates in YYYY-MM-DD format. Amounts are positive INR values from 0.01 to 999999999.99 with up to two decimal places. Use a decimal point and omit the currency symbol and grouping separators.
- Descriptions are required and limited to 160 characters. Notes are optional and limited to 500 characters. All six columns are required, even when a value is blank.
- An empty expense category invites rules-based categorisation. If a single category cannot be inferred, the category remains unresolved. Income uses Other. Savings transfers use Savings.

[Five fictional datasets and their expected behaviour](data/fixtures/README.md)

## Review rules and current limits

- Potential duplicates have the same date, normalised description, integer amount, and transaction type. Case and repeated spaces are ignored. Valid saved matches count in the totals and remain flagged. Confirmed matches are marked as kept after review. For a pre-existing match awaiting review, open the record, save, and confirm keeping it, or delete the record you have verified is redundant.
- A month is marked provisional while duplicate matches await review or an expense has an unresolved category. Uncategorised expenses still contribute to total and unbudgeted spending. Invalid or excluded CSV rows are absent from SQLite transaction totals.
- Expense categorisation uses keyword matches for Food, Travel, Education, Shopping, and Entertainment. A chosen category takes precedence. Expenses of ₹50,000 or more receive a review warning.
- Preview edits and excluded rows remain available while reviewing. Only confirmed valid transactions persist in SQLite. Closing the preview clears the draft. Malformed CSV quoting and incorrect headers must be corrected in the input file.
- The workbook is exchanged as a CSV file. The prototype runs locally as a single-user workspace.

## Calculation conventions

- Remaining spendable balance is income less consumption expenses and savings transfers. The balance is the net result of the month’s recorded activity.
- Expense ratio and savings transfer rate use recorded income as the denominator. Category percentages use total consumption expenses. A missing denominator yields an unavailable percentage.
- Category budget remaining is allocation minus category actual spending. Utilisation is actual spending divided by allocation, multiplied by 100. Unbudgeted categories have no remaining allocation or utilisation. An allocation must be positive. Delete an allocation to return a category to unbudgeted.
- Amounts are stored and calculated as integer paise and shown in INR with two decimals. Budget status comparisons use unrounded paise values. The default approaching-limit threshold is 80%, an exact match is at the limit, and spending above the allocation is over budget.

## Gemini assistant

Configure GEMINI_API_KEY and GEMINI_MODEL in the local .env file using a free-tier Google AI Studio project, then restart the server. Keep the key out of chat, code, and version control. Use only fictional data in the workspace. The assistant shows a configuration message when the key or model is missing.

Select a month and profile in **AI Financial Assistant**, then ask a question or choose **Fresh monthly analysis**. In the transaction editor, **Suggest category** checks local rules first and can request a Gemini suggestion for an unresolved expense. Accepting the suggestion fills the form. Saving the transaction is a separate step.

## Monthly reports

Open **Monthly Reports**, choose a month and select **Generate PDF**. Review the file in the preview and select **Download PDF**. Reports include the date and period, verified totals and ratios, category shares, budget utilisation, review warnings, assumptions, and the educational disclaimer. **Include Gemini observations** is an explicit option for a configured workspace. A missing key or failed Gemini request leaves the PDF available.

[PDF preview](docs/screenshots/final/pdf-preview.png) · [Example first page](docs/screenshots/final/monthly-pdf-page-1.png)

## Final validation and submission

Run npm test for the automated suite. The final run passed all 42 tests. The five fixtures matched independent calculations, and Chrome checks verified the report preview and downloads on desktop and narrow layouts. No live Gemini requests were sent.

Use npm run test:live and npm run evaluate:prompts for the pending smoke test and three-version comparison after configuring free-tier credentials. [Integration details](docs/ai-integration.md) · [Prompt library](prompts/README.md) · [Evaluation](docs/prompt-engineering-evaluation.md)

- [Academic project report](docs/project-report.md)
- [Demonstration guide](docs/demonstration-guide.md)
- [Viva preparation](docs/viva-preparation.md)
- [Official deliverable checklist](docs/final-submission-checklist.md)
- [Final validation and screenshots](docs/final-validation.md)
- [Calculation verification](docs/calculation-verification.md)
- [Security and responsible AI audit](docs/security-and-responsible-ai-audit.md)
- [Architecture and API](docs/architecture.md)
